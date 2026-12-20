from __future__ import annotations

from typing import Any

from app.core.errors import correlation_id_ctx
from app.core.security import AuthContext
from app.core.supabase_client import supabase_client

_REDACTED_KEYS = {"password", "secret", "token", "api_key", "authorization", "encrypted_ref_key", "bank_account_no"}


def _redact(data: Any) -> Any:
    if isinstance(data, dict):
        return {
            k: "[REDACTED]" if k.lower() in _REDACTED_KEYS else _redact(v)
            for k, v in data.items()
        }
    if isinstance(data, list):
        return [_redact(x) for x in data]
    return data


async def write_audit_log(
    ctx: AuthContext,
    *,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    before_state: dict[str, Any] | None = None,
    after_state: dict[str, Any] | None = None,
    metadata: dict[str, Any] | None = None,
    actor_type: str = "user",
) -> bool:
    """
    Appends an immutable audit trail entry to public.audit_logs.
    Requires SUPABASE_SERVICE_ROLE_KEY because audit_logs is write-locked from clients.
    Returns True when persisted, False when service role is not yet configured.
    """
    if not supabase_client.settings.has_service_role or not ctx.tenant_id:
        return False
    try:
        await supabase_client.insert(
            "audit_logs",
            {
                "tenant_id": ctx.tenant_id,
                "actor_id": ctx.user_id,
                "actor_type": actor_type,
                "action": action,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "before_state": _redact(before_state) if before_state is not None else None,
                "after_state": _redact(after_state) if after_state is not None else None,
                "metadata": _redact(metadata or {}),
                "correlation_id": correlation_id_ctx.get() or None,
            },
            use_service_role=True,
        )
        return True
    except Exception:
        return False


async def emit_outbox_event(
    ctx: AuthContext,
    *,
    event_type: str,
    aggregate_type: str,
    aggregate_id: str,
    payload: dict[str, Any] | None = None,
    event_version: str = "v1",
) -> bool:
    """
    Writes a versioned domain event to public.outbox_events for async workers / optional n8n.
    Core business transactions remain authoritative inside FastAPI + PostgreSQL.
    """
    if not supabase_client.settings.has_service_role or not ctx.tenant_id:
        return False
    try:
        await supabase_client.insert(
            "outbox_events",
            {
                "tenant_id": ctx.tenant_id,
                "event_type": event_type,
                "event_version": event_version,
                "aggregate_type": aggregate_type,
                "aggregate_id": aggregate_id,
                "payload": _redact(payload or {}),
                "correlation_id": correlation_id_ctx.get() or None,
                "status": "pending",
            },
            use_service_role=True,
        )
        return True
    except Exception:
        return False
