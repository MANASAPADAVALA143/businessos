from __future__ import annotations

from contextlib import asynccontextmanager
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from app.api import (
    agents,
    auth_tenant,
    backoffice_ai,
    core_domains,
    health,
    hr_extensions,
    hr_payroll,
    imports,
    intelligence_integrations,
    master_crud,
    operations,
    order_to_cash,
    procure_to_pay,
    team,
    workspace,
)
from app.core.config import get_settings
from app.core.errors import correlation_id_ctx, error_envelope, register_exception_handlers
from app.core.logging_config import configure_logging
from app.core.rate_limit import rate_limiter
from app.core.supabase_client import supabase_client
from app.services.automation_engine import start_automation_worker, stop_automation_worker

settings = get_settings()
logger = configure_logging()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    start_automation_worker()
    try:
        yield
    finally:
        await stop_automation_worker()
        await supabase_client.aclose()


_docs_enabled = settings.app_env.lower() not in {"production", "prod"}
app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Production-grade multi-tenant FastAPI backend for GNANOVA Agentic Business OS (Supabase PostgreSQL + RLS).",
    openapi_url=f"{settings.api_v1_prefix}/openapi.json" if _docs_enabled else None,
    docs_url="/docs" if _docs_enabled else None,
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _client_ip(request: Request) -> str:
    xff = request.headers.get("X-Forwarded-For", "").strip()
    if xff:
        return xff.split(",")[0].strip()
    x_real = request.headers.get("X-Real-IP", "").strip()
    if x_real:
        return x_real
    return request.client.host if request.client else "unknown"


@app.middleware("http")
async def security_observability_middleware(request: Request, call_next):
    corr_id = request.headers.get("X-Correlation-ID") or str(uuid.uuid4())
    token = correlation_id_ctx.set(corr_id)
    started = time.perf_counter()
    path = request.url.path

    # Rate limit API routes (skip liveness/readiness probes)
    if path.startswith(settings.api_v1_prefix) and not path.startswith(f"{settings.api_v1_prefix}/health"):
        client_ip = _client_ip(request)
        is_sensitive = "/auth/onboarding" in path or "/team/invitations" in path
        limit = settings.auth_rate_limit_per_minute if is_sensitive else settings.rate_limit_per_minute
        bucket = f"{client_ip}:{'auth' if is_sensitive else 'api'}"
        allowed, retry_after = rate_limiter.allow(bucket, limit=limit, window_seconds=60)
        if not allowed:
            correlation_id_ctx.reset(token)
            return JSONResponse(
                status_code=429,
                content=error_envelope("RATE_LIMITED", f"Too many requests. Retry after {retry_after}s."),
                headers={"Retry-After": str(retry_after), "X-Correlation-ID": corr_id},
            )

    try:
        response = await call_next(request)
    finally:
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        correlation_id_ctx.reset(token)

    # Hardened HTTP security headers
    response.headers["X-Correlation-ID"] = corr_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if not _docs_enabled:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if path.startswith(settings.api_v1_prefix):
        response.headers["Cache-Control"] = "no-store"

    logger.info(
        "http_request",
        extra={
            "structured": {
                "correlation_id": corr_id,
                "method": request.method,
                "path": path,
                "status": response.status_code,
                "duration_ms": duration_ms,
            }
        },
    )
    return response


register_exception_handlers(app)

prefix = settings.api_v1_prefix
app.include_router(health.router, prefix=prefix)
app.include_router(auth_tenant.router, prefix=prefix)
app.include_router(team.router, prefix=prefix)
app.include_router(agents.router, prefix=prefix)
app.include_router(workspace.router, prefix=prefix)
app.include_router(core_domains.router, prefix=prefix)
app.include_router(master_crud.router, prefix=prefix)
app.include_router(order_to_cash.router, prefix=prefix)
app.include_router(operations.router, prefix=prefix)
app.include_router(procure_to_pay.router, prefix=prefix)
app.include_router(hr_payroll.router, prefix=prefix)
app.include_router(hr_extensions.router, prefix=prefix)
app.include_router(intelligence_integrations.router, prefix=prefix)
app.include_router(imports.router, prefix=prefix)
app.include_router(backoffice_ai.router, prefix=prefix)


@app.get("/")
async def root() -> dict:
    return {
        "name": settings.app_name,
        "version": "1.0.0",
        "docs": "/docs" if _docs_enabled else None,
        "health": f"{prefix}/health",
    }
