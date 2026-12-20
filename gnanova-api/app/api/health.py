from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.core.supabase_client import supabase_client

router = APIRouter(prefix="/health", tags=["Health & Readiness"])


@router.get("/live")
async def liveness_probe() -> dict:
    """Fast container liveness check (no external dependency call)."""
    return {"status": "alive"}


@router.get("/ready")
async def readiness_probe() -> JSONResponse:
    """Readiness probe verifying Supabase Auth and schema reachability."""
    auth_health = await supabase_client.health()
    schema_status = await supabase_client.schema_ready()
    ready = bool(auth_health.get("reachable") and schema_status.get("ready"))
    return JSONResponse(
        status_code=200 if ready else 503,
        content={
            "status": "ready" if ready else "not_ready",
            "supabase_auth_reachable": bool(auth_health.get("reachable")),
            "schema_ready": bool(schema_status.get("ready")),
        },
    )


@router.get("")
async def health_check() -> dict:
    settings = get_settings()
    auth_health = await supabase_client.health()
    schema_status = await supabase_client.schema_ready()
    return {
        "status": "ok",
        "service": settings.app_name,
        "environment": settings.app_env,
        "supabase": {
            "url": settings.supabase_url,
            "configured": bool(settings.supabase_url and settings.supabase_anon_key),
            "service_role_configured": settings.has_service_role,
            "auth": auth_health,
            "schema": schema_status,
        },
    }
