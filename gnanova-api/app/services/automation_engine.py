"""
In-Process Automation Engine (Outbox Event Consumer + Asyncio Scheduler).

Replaces external n8n dependency for core Blueprint automation:
  - Consumes `public.outbox_events` (`status = 'pending'`) inside FastAPI.
  - Dispatches direct webhooks (`integrations` table) via `httpx` with correlation IDs.
  - Triggers governed LangGraph agent runs on domain events & tenant schedules
    (respecting kill_switch, max_autonomy_level, and L2 human-approval queues).
  - Never auto-posts accounting journals, executes payments, or sends external emails without approval.
"""
from __future__ import annotations

import asyncio
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from app.core.config import get_settings
from app.core.security import AuthContext
from app.core.supabase_client import supabase_client
from app.services.email_service import dispatch_webhook_event
from app.services.langgraph_agent import run_langgraph_agent

logger = logging.getLogger("gnanova.automation")

_scheduler_task: asyncio.Task[None] | None = None
_state: dict[str, Any] = {
    "running": False,
    "last_tick_at": None,
    "outbox_processed": 0,
    "outbox_failed": 0,
    "scheduled_runs": 0,
    "last_error": None,
}

# Maps transactional outbox event types to governed agent domains + prompts
_OUTBOX_AGENT_PLAYBOOKS: dict[str, tuple[str, str]] = {
    "delivery.dispatch.completed": (
        "inventory",
        "A sales dispatch just completed. Check low-stock replenishment needs factoring in open purchase orders, 30-day demand, and vendor lead times. If any SKU is below reorder point without sufficient on-order stock, prepare a replenishment requisition draft for human approval.",
    ),
    "stock.below_reorder_point": (
        "inventory",
        "Stock dropped below reorder point. Inspect low-stock SKUs, open POs, 30-day demand, and vendor lead times, and queue a replenishment requisition draft for human approval.",
    ),
    "invoice.overdue": (
        "collections",
        "An invoice is overdue. Inspect the overdue collections worklist and prepare a payment-reminder follow-up draft for human review.",
    ),
    "po.delayed": (
        "procurement",
        "Check delayed purchase orders and three-way match exceptions, and summarize priority vendor follow-ups.",
    ),
    "documents.exceptions": (
        "documents",
        "Check documents missing files and extraction queue validation exceptions, and queue an exception report draft for review.",
    ),
}


def get_automation_status() -> dict[str, Any]:
    settings = get_settings()
    return {
        "engine": "in_process_asyncio",
        "n8n_required": False,
        "scheduler_active": bool(_scheduler_task and not _scheduler_task.done()),
        "llm_configured": settings.llm_configured,
        "service_role_configured": settings.has_service_role,
        "email_configured": settings.email_configured,
        **_state,
    }


async def _build_system_ctx(tenant_id: str) -> AuthContext | None:
    """Builds a tenant-scoped AuthContext owned by an active tenant owner for background automation."""
    members = await supabase_client.select(
        "memberships",
        params={"tenant_id": f"eq.{tenant_id}", "status": "eq.active", "order": "is_owner.desc", "select": "user_id,is_owner", "limit": "1"},
        use_service_role=True,
    )
    if not members:
        return None
    owner = members[0]
    return AuthContext(
        user_id=owner["user_id"],
        email="automation@gnanova.system",
        access_token="",
        tenant_id=tenant_id,
        is_owner=bool(owner.get("is_owner", True)),
        all_branches=True,
        permissions={"agents.read", "inventory.read", "procurement.read", "finance.ar.read", "documents.read", "sales.read", "vendors.read"},
        system_service_role=True,
    )


async def _dispatch_tenant_webhooks(tenant_id: str, event_type: str, payload: dict[str, Any], correlation_id: str | None) -> int:
    integrations = await supabase_client.select(
        "integrations",
        params={"tenant_id": f"eq.{tenant_id}", "status": "eq.active", "mode": "eq.live", "select": "id,provider,config_reference"},
        use_service_role=True,
    )
    sent = 0
    for integ in integrations:
        url = str(integ.get("config_reference") or "").strip()
        if not url.startswith(("https://", "http://")):
            continue
        now = datetime.now(timezone.utc).isoformat()
        res = await dispatch_webhook_event(webhook_url=url, event_type=event_type, payload=payload, correlation_id=correlation_id)
        try:
            await supabase_client.insert(
                "integration_events",
                {
                    "tenant_id": tenant_id,
                    "integration_id": integ["id"],
                    "direction": "outbound",
                    "event_type": event_type,
                    "payload_summary": {"status_code": res.get("status_code"), "delivered": res.get("delivered")},
                    "status": "succeeded" if res.get("delivered") else "failed",
                    "attempts": 1,
                    "error_message": res.get("error"),
                    "started_at": now,
                    "finished_at": datetime.now(timezone.utc).isoformat(),
                },
                use_service_role=True,
            )
        except Exception:
            pass
        if res.get("delivered"):
            sent += 1
    return sent


async def _run_background_agent(
    *,
    ctx: AuthContext,
    agent_domain: str,
    prompt: str,
    trigger_type: str,
) -> str | None:
    from app.api.agents import _find_agent, _persist_agent_run

    agent = await _find_agent(ctx, agent_domain)
    if not agent or not agent.get("is_enabled", True):
        return None
    pols = await supabase_client.select(
        "agent_policies",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_id": f"eq.{agent['id']}", "is_active": "eq.true", "select": "*", "limit": "1"},
        use_service_role=True,
    )
    policy = pols[0] if pols else None
    kill_switch = bool(policy.get("kill_switch_enabled", False)) if policy else False
    if kill_switch:
        return None

    max_autonomy = str(policy.get("max_autonomy_level", "L2")) if policy else "L2"
    disabled_tools = list(policy.get("disabled_tools") or []) if policy else []
    allowed_tools = list(policy.get("allowed_tools") or []) if policy else []
    policy_config = dict(policy.get("policy_config") or {}) if policy else {}

    graph_result = await run_langgraph_agent(
        prompt=prompt,
        agent_domain=agent_domain,
        ctx=ctx,
        kill_switch=kill_switch,
        max_autonomy=max_autonomy,
        disabled_tools=disabled_tools,
        allowed_tools=allowed_tools,
        policy_config=policy_config,
    )
    run_id, _ = await _persist_agent_run(
        ctx=ctx,
        agent=agent,
        policy=policy,
        prompt=prompt,
        trigger_type=trigger_type,
        agent_domain=agent_domain,
        graph_result=graph_result,
    )
    return run_id


async def process_pending_outbox_events(*, tenant_id: str | None = None, limit: int = 10) -> dict[str, Any]:
    """Sweeps pending outbox_events: delivers direct webhooks & runs governed domain-event agents."""
    settings = get_settings()
    if not settings.has_service_role:
        return {"processed": 0, "skipped": True, "reason": "SUPABASE_SERVICE_ROLE_KEY not configured"}

    params: dict[str, str] = {"status": "eq.pending", "order": "created_at.asc", "limit": str(limit), "select": "*"}
    if tenant_id:
        params["tenant_id"] = f"eq.{tenant_id}"
    events = await supabase_client.select("outbox_events", params=params, use_service_role=True)

    processed = 0
    failed = 0
    agent_runs_created: list[str] = []

    for ev in events:
        ev_id = ev["id"]
        ev_tenant = ev["tenant_id"]
        ev_type = str(ev.get("event_type") or "")
        attempts = int(ev.get("attempts") or 0) + 1
        max_attempts = int(ev.get("max_attempts") or 5)

        try:
            claimed = await supabase_client.update(
                "outbox_events",
                {"id": f"eq.{ev_id}", "tenant_id": f"eq.{ev_tenant}", "status": "eq.pending"},
                {"status": "processing", "attempts": attempts, "locked_by": f"fastapi-{os.getpid()}", "locked_at": datetime.now(timezone.utc).isoformat()},
                use_service_role=True,
            )
            if not claimed:
                continue

            await _dispatch_tenant_webhooks(ev_tenant, ev_type, ev.get("payload") or {}, ev.get("correlation_id"))

            playbook = _OUTBOX_AGENT_PLAYBOOKS.get(ev_type)
            if playbook and settings.llm_configured:
                ctx = await _build_system_ctx(ev_tenant)
                if ctx:
                    domain, prompt = playbook
                    run_id = await _run_background_agent(ctx=ctx, agent_domain=domain, prompt=prompt, trigger_type="domain_event")
                    if run_id:
                        agent_runs_created.append(run_id)

            await supabase_client.update(
                "outbox_events",
                {"id": f"eq.{ev_id}", "tenant_id": f"eq.{ev_tenant}"},
                {"status": "published", "published_at": datetime.now(timezone.utc).isoformat(), "last_error": None},
                use_service_role=True,
            )
            processed += 1
            _state["outbox_processed"] += 1
        except Exception as exc:
            failed += 1
            _state["outbox_failed"] += 1
            _state["last_error"] = str(exc)
            next_status = "dead_letter" if attempts >= max_attempts else "pending"
            retry_at = (datetime.now(timezone.utc) + timedelta(minutes=min(30, 2 ** attempts))).isoformat()
            try:
                await supabase_client.update(
                    "outbox_events",
                    {"id": f"eq.{ev_id}", "tenant_id": f"eq.{ev_tenant}"},
                    {"status": next_status, "last_error": str(exc)[:500], "next_retry_at": retry_at},
                    use_service_role=True,
                )
            except Exception:
                pass

    return {"processed": processed, "failed": failed, "agent_runs_created": agent_runs_created}


async def run_scheduled_checks_tick() -> int:
    """Runs scheduled executive/exception briefings for policies configured with `schedule_interval_minutes`."""
    settings = get_settings()
    if not settings.has_service_role or not settings.llm_configured:
        return 0
    policies = await supabase_client.select(
        "agent_policies",
        params={"is_active": "eq.true", "kill_switch_enabled": "eq.false", "select": "id,tenant_id,agent_id,policy_config"},
        use_service_role=True,
    )
    now = datetime.now(timezone.utc)
    ran = 0
    for pol in policies:
        cfg = pol.get("policy_config") or {}
        interval = cfg.get("schedule_interval_minutes")
        if not interval:
            continue
        try:
            interval_mins = max(15, int(interval))
        except (TypeError, ValueError):
            continue
        last_raw = cfg.get("last_scheduled_run_at")
        if last_raw:
            try:
                last_dt = datetime.fromisoformat(str(last_raw).replace("Z", "+00:00"))
                if (now - last_dt) < timedelta(minutes=interval_mins):
                    continue
            except ValueError:
                pass

        agents = await supabase_client.select(
            "ai_agents",
            params={"id": f"eq.{pol['agent_id']}", "tenant_id": f"eq.{pol['tenant_id']}", "select": "agent_key,agent_domain,is_enabled", "limit": "1"},
            use_service_role=True,
        )
        if not agents or not agents[0].get("is_enabled", True):
            continue
        ag = agents[0]
        domain = "collections" if ag.get("agent_key") == "collections_agent" else str(ag.get("agent_domain") or "orchestrator")
        ctx = await _build_system_ctx(pol["tenant_id"])
        if not ctx:
            continue
        prompt = str(cfg.get("schedule_prompt") or f"Run scheduled check for {domain} domain: surface urgent exceptions and draft proposals if needed.")
        try:
            await _run_background_agent(ctx=ctx, agent_domain=domain, prompt=prompt, trigger_type="scheduled")
            new_cfg = {**cfg, "last_scheduled_run_at": now.isoformat()}
            await supabase_client.update(
                "agent_policies",
                {"id": f"eq.{pol['id']}", "tenant_id": f"eq.{pol['tenant_id']}"},
                {"policy_config": new_cfg},
                use_service_role=True,
            )
            ran += 1
            _state["scheduled_runs"] += 1
        except Exception as exc:
            _state["last_error"] = str(exc)
    return ran


async def _automation_loop() -> None:
    _state["running"] = True
    while _state["running"]:
        try:
            _state["last_tick_at"] = datetime.now(timezone.utc).isoformat()
            await process_pending_outbox_events(limit=10)
            await run_scheduled_checks_tick()
        except asyncio.CancelledError:
            break
        except Exception as exc:
            _state["last_error"] = str(exc)
            logger.warning("automation_tick_error: %s", exc)
        await asyncio.sleep(60)


def start_automation_worker() -> None:
    global _scheduler_task
    if os.getenv("PYTEST_CURRENT_TEST") or os.getenv("AUTO_SCHEDULER_ENABLED", "true").lower() == "false":
        return
    if _scheduler_task is None or _scheduler_task.done():
        _scheduler_task = asyncio.create_task(_automation_loop())


async def stop_automation_worker() -> None:
    global _scheduler_task
    _state["running"] = False
    if _scheduler_task and not _scheduler_task.done():
        _scheduler_task.cancel()
        try:
            await _scheduler_task
        except asyncio.CancelledError:
            pass
    _scheduler_task = None
