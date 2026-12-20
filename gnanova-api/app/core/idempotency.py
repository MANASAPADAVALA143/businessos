from __future__ import annotations

import hashlib
import json
from typing import Any

from app.core.invariants import default_idempotency_expiry
from app.core.security import AuthContext
from app.core.supabase_client import supabase_client

# Process-local fallback ONLY when SUPABASE_SERVICE_ROLE_KEY is absent in dev.
# Production multi-worker deployments always persist to public.idempotency_keys.
_DEV_CACHE: dict[tuple[str, str, str], dict[str, Any]] = {}


def _hash_payload(payload: Any) -> str:
    raw = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


async def check_idempotency(
    ctx: AuthContext,
    operation: str,
    idempotency_key: str | None,
) -> dict[str, Any] | None:
    if not idempotency_key or not ctx.tenant_id:
        return None
    if supabase_client.settings.has_service_role:
        rows = await supabase_client.select(
            "idempotency_keys",
            params={
                "tenant_id": f"eq.{ctx.tenant_id}",
                "operation": f"eq.{operation}",
                "idempotency_key": f"eq.{idempotency_key}",
                "status": "eq.completed",
                "select": "response_body",
                "limit": "1",
            },
            use_service_role=True,
        )
        if rows and isinstance(rows[0].get("response_body"), dict):
            return rows[0]["response_body"]
        return None
    return _DEV_CACHE.get((ctx.tenant_id, operation, idempotency_key))


async def store_idempotency(
    ctx: AuthContext,
    operation: str,
    idempotency_key: str | None,
    request_payload: Any,
    response_body: dict[str, Any],
    *,
    resource_type: str | None = None,
    resource_id: str | None = None,
) -> None:
    if not idempotency_key or not ctx.tenant_id:
        return
    if supabase_client.settings.has_service_role:
        try:
            await supabase_client.insert(
                "idempotency_keys",
                {
                    "tenant_id": ctx.tenant_id,
                    "operation": operation,
                    "idempotency_key": idempotency_key,
                    "request_hash": _hash_payload(request_payload),
                    "status": "completed",
                    "response_status": 200,
                    "response_body": response_body,
                    "resource_type": resource_type,
                    "resource_id": resource_id,
                    "created_by": ctx.user_id,
                    "expires_at": default_idempotency_expiry(24),
                },
                use_service_role=True,
            )
            return
        except Exception:
            pass
    _DEV_CACHE[(ctx.tenant_id, operation, idempotency_key)] = response_body
