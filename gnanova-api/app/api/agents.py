from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.errors import DomainError, correlation_id_ctx
from app.core.invariants import enforce_maker_checker
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client
from app.services.agent_tools import TOOL_CATALOG
from app.services.automation_engine import get_automation_status, process_pending_outbox_events
from app.services.proposal_executor import execute_approved_proposal
from app.services.langgraph_agent import (
    get_runtime_status,
    is_tool_allowed_by_policy,
    run_langgraph_agent,
    stream_langgraph_agent,
)

router = APIRouter(prefix="/agents", tags=["AI Agents & Governance (LangGraph)"])


class UpdateAgentPolicyPayload(BaseModel):
    max_autonomy_level: Literal["L0", "L1", "L2"] | None = None
    kill_switch_enabled: bool | None = None
    disabled_tools: list[str] | None = None
    allowed_tools: list[str] | None = None
    policy_config: dict[str, Any] | None = None


class EmergencyStopPayload(BaseModel):
    enabled: bool = True


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class AgentQueryPayload(BaseModel):
    agent_domain: Literal["sales", "hr", "orchestrator", "finance", "procurement", "inventory", "collections", "documents"] = "orchestrator"
    prompt: str = Field(min_length=2, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)


class TriggerEventPayload(BaseModel):
    event_type: Literal[
        "stock.below_reorder_point",
        "invoice.overdue",
        "po.delayed",
        "documents.exceptions",
        "scheduled.daily_briefing",
    ]
    trigger_type: Literal["domain_event", "scheduled"] = "domain_event"
    custom_prompt: str | None = Field(default=None, max_length=600)


class AgentApprovalDecisionPayload(BaseModel):
    decision: Literal["approved", "rejected"]
    comment: str = Field(default="", max_length=500)


def _domain_for_agent_row(agent: dict[str, Any]) -> str:
    key = str(agent.get("agent_key") or "")
    if key == "collections_agent":
        return "collections"
    if key == "cfo_agent":
        return "finance"
    return str(agent.get("agent_domain") or "orchestrator")


def _is_agent_domain_allowed(ctx: AuthContext, domain: str) -> bool:
    if ctx.is_owner or ctx.has_permission("agents.manage"):
        return True
    if domain == "orchestrator":
        return ctx.has_permission("tenant.settings.manage")
    if domain == "sales":
        return ctx.has_permission("sales.read")
    if domain == "finance":
        # Chat access is for roles that own finance work, not review-only roles
        # (e.g. Approver holds finance.*.read + journals.post but must use the review queue).
        return (
            ctx.has_permission("finance.journals.write")
            or ctx.has_permission("finance.ar.write")
            or ctx.has_permission("finance.ap.write")
            or ctx.has_permission("finance.expenses.write")
        )
    if domain == "collections":
        return ctx.has_permission("finance.ar.write")
    if domain == "procurement":
        return ctx.has_permission("procurement.manage") or ctx.has_permission("procurement.request")
    if domain == "inventory":
        return (
            ctx.has_permission("inventory.adjust")
            or ctx.has_permission("inventory.transfer")
            or ctx.has_permission("inventory.count")
            or ctx.has_permission("fulfilment.manage")
        )
    if domain == "hr":
        return (
            ctx.has_permission("hr.payroll.review")
            or ctx.has_permission("hr.leave.manage")
            or ctx.has_permission("hr.employees.manage")
        )
    if domain == "documents":
        return ctx.has_permission("documents.write")
    return False


def _require_agent_access(ctx: AuthContext, domain: str) -> None:
    if not _is_agent_domain_allowed(ctx, domain):
        raise DomainError(
            "AGENT_ACCESS_DENIED",
            f"Your role does not have permission to access the '{domain}' AI agent.",
            status_code=403,
        )


async def _find_agent(ctx: AuthContext, agent_domain: str) -> dict[str, Any] | None:
    """
    Resolve the ai_agents row for a chat domain.

    Collections runs under the finance DB domain (the ai_agents.agent_domain
    CHECK has no 'collections' value), so it resolves by its stable agent_key.
    CFO likewise resolves by agent_key so a domain lookup never returns the
    Collections row by mistake.
    """
    preferred_keys = {"collections": "collections_agent", "finance": "cfo_agent"}
    preferred_key = preferred_keys.get(agent_domain)
    if preferred_key:
        rows = await supabase_client.select(
            "ai_agents",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_key": f"eq.{preferred_key}", "select": "*", "limit": "1"},
            access_token=ctx.access_token,
        )
        if rows:
            return rows[0]
    rows = await supabase_client.select(
        "ai_agents",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_domain": f"eq.{agent_domain}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    return rows[0] if rows else None


@router.get("/runtime")
async def agent_runtime_status(ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    """Honest status of the LangGraph/LangChain LLM runtime (no rule-based fallback)."""
    return get_runtime_status()


@router.get("")
async def list_agents(ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    agents = await supabase_client.select(
        "ai_agents",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "agent_domain.asc"},
        access_token=ctx.access_token,
    )
    policies = await supabase_client.select(
        "agent_policies",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "is_active": "eq.true", "select": "*"},
        access_token=ctx.access_token,
    )
    runs = await supabase_client.select(
        "agent_runs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,agent_id,status"},
        access_token=ctx.access_token,
    )
    approvals = await supabase_client.select(
        "agent_approvals",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "status": "eq.pending", "select": "id,agent_run_id"},
        access_token=ctx.access_token,
    )

    pol_by_agent = {p["agent_id"]: p for p in policies}
    runs_by_agent: dict[str, int] = {}
    agent_by_run: dict[str, str] = {}
    for r in runs:
        aid = r.get("agent_id")
        if aid:
            runs_by_agent[aid] = runs_by_agent.get(aid, 0) + 1
            agent_by_run[r["id"]] = aid

    pending_by_agent: dict[str, int] = {}
    for apr in approvals:
        aid = agent_by_run.get(apr.get("agent_run_id") or "")
        if aid:
            pending_by_agent[aid] = pending_by_agent.get(aid, 0) + 1

    items = []
    allowed_domains: list[str] = []
    for a in agents:
        effective_domain = _domain_for_agent_row(a)
        if not _is_agent_domain_allowed(ctx, effective_domain):
            continue
        allowed_domains.append(effective_domain)
        pol = pol_by_agent.get(a["id"])
        max_lvl = pol.get("max_autonomy_level", "L2") if pol else "L2"
        disabled = pol.get("disabled_tools") or [] if pol else []
        allowed = pol.get("allowed_tools") or [] if pol else []
        items.append(
            {
                "id": a["id"],
                "agent_key": a["agent_key"],
                "name": a["name"],
                "agent_domain": a["agent_domain"],
                "effective_domain": effective_domain,
                "description": a.get("description") or "",
                "is_enabled": bool(a.get("is_enabled", True)),
                "status": a.get("status", "active"),
                "policy": {
                    "id": pol["id"] if pol else None,
                    "max_autonomy_level": max_lvl,
                    "kill_switch_enabled": bool(pol.get("kill_switch_enabled", False)) if pol else False,
                    "disabled_tools": disabled,
                    "allowed_tools": allowed,
                    "policy_config": pol.get("policy_config") or {} if pol else {},
                },
                "runs_count": runs_by_agent.get(a["id"], 0),
                "pending_approvals_count": pending_by_agent.get(a["id"], 0),
            }
        )
    return {
        "items": items,
        "count": len(items),
        "allowed_domains": allowed_domains,
        "total_pending_approvals": len(approvals),
        "runtime": get_runtime_status(),
    }


@router.post("/emergency-stop")
async def emergency_stop_all_agents(
    payload: EmergencyStopPayload,
    ctx: AuthContext = Depends(require_permission("agents.manage")),
) -> dict:
    """Global workspace emergency stop / resume for all active agent policies."""
    updated = await supabase_client.update(
        "agent_policies",
        {"tenant_id": f"eq.{ctx.tenant_id}", "is_active": "eq.true"},
        {"kill_switch_enabled": payload.enabled, "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(
        ctx,
        action="AGENT_EMERGENCY_STOP" if payload.enabled else "AGENT_EMERGENCY_RESUME",
        entity_type="agent_policies",
        entity_id=ctx.tenant_id,
        after_state={"kill_switch_enabled": payload.enabled, "policies_updated": len(updated)},
    )
    return {"kill_switch_enabled": payload.enabled, "policies_updated": len(updated)}


@router.patch("/{agent_id}/policy")
async def update_agent_policy(
    agent_id: str,
    payload: UpdateAgentPolicyPayload,
    ctx: AuthContext = Depends(require_permission("agents.manage")),
) -> dict:
    policies = await supabase_client.select(
        "agent_policies",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_id": f"eq.{agent_id}", "is_active": "eq.true", "select": "*"},
        access_token=ctx.access_token,
    )
    if not policies:
        raise DomainError("NOT_FOUND", "Active policy for agent not found.", status_code=404)
    pol = policies[0]
    patch: dict[str, Any] = {"updated_by": ctx.user_id}
    if payload.max_autonomy_level is not None:
        patch["max_autonomy_level"] = payload.max_autonomy_level
    if payload.kill_switch_enabled is not None:
        patch["kill_switch_enabled"] = payload.kill_switch_enabled
    if payload.disabled_tools is not None:
        patch["disabled_tools"] = payload.disabled_tools
    if payload.allowed_tools is not None:
        patch["allowed_tools"] = payload.allowed_tools
    if payload.policy_config is not None:
        patch["policy_config"] = payload.policy_config

    updated = await supabase_client.update(
        "agent_policies",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{pol['id']}"},
        patch,
        access_token=ctx.access_token,
    )
    await write_audit_log(
        ctx,
        action="AGENT_POLICY_UPDATED",
        entity_type="agent_policies",
        entity_id=pol["id"],
        before_state={"kill_switch_enabled": pol.get("kill_switch_enabled"), "max_autonomy_level": pol.get("max_autonomy_level")},
        after_state=patch,
    )
    return updated[0]


@router.get("/tools")
async def list_agent_tools(ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    return {
        "tools": [
            {
                "name": t.name,
                "domain": t.domain,
                "autonomy": t.autonomy,
                "required_permission": t.required_permission,
                "allowed_for_user": ctx.has_permission(t.required_permission) and _is_agent_domain_allowed(ctx, t.domain),
                "description": t.description,
            }
            for t in TOOL_CATALOG
            if _is_agent_domain_allowed(ctx, t.domain) or ctx.is_owner or ctx.has_permission("agents.manage")
        ]
    }


async def _load_agent_and_policy(ctx: AuthContext, agent_domain: str) -> tuple[dict[str, Any] | None, dict[str, Any] | None, bool, str, list[str], list[str], dict[str, Any]]:
    agent = await _find_agent(ctx, agent_domain)
    policy: dict[str, Any] | None = None
    if agent:
        pols = await supabase_client.select(
            "agent_policies",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_id": f"eq.{agent['id']}", "is_active": "eq.true", "select": "*", "limit": "1"},
            access_token=ctx.access_token,
        )
        policy = pols[0] if pols else None

    kill_switch = bool(policy.get("kill_switch_enabled", False)) if policy else False
    max_autonomy = str(policy.get("max_autonomy_level", "L2")) if policy else "L2"
    disabled_tools: list[str] = list(policy.get("disabled_tools") or []) if policy else []
    allowed_tools: list[str] = list(policy.get("allowed_tools") or []) if policy else []
    policy_config: dict[str, Any] = dict(policy.get("policy_config") or {}) if policy else {}
    return agent, policy, kill_switch, max_autonomy, disabled_tools, allowed_tools, policy_config


async def _persist_agent_run(
    *,
    ctx: AuthContext,
    agent: dict[str, Any] | None,
    policy: dict[str, Any] | None,
    prompt: str,
    trigger_type: str,
    agent_domain: str,
    graph_result: dict[str, Any] | None = None,
    error_message: str | None = None,
) -> tuple[str | None, list[str]]:
    """Persists agent_runs, agent_tool_executions, immutable agent_execution_logs, and all L2 proposals."""
    if not agent or not supabase_client.settings.has_service_role:
        return None, []

    run_id: str | None = None
    approval_ids: list[str] = []
    try:
        if error_message is not None or graph_result is None:
            run_row = await supabase_client.insert(
                "agent_runs",
                {
                    "tenant_id": ctx.tenant_id,
                    "agent_id": agent["id"],
                    "policy_id": policy["id"] if policy else None,
                    "invoked_by_user_id": ctx.user_id,
                    "trigger_type": trigger_type,
                    "user_request": prompt,
                    "correlation_id": correlation_id_ctx.get() or None,
                    "status": "failed",
                    "error_message": (error_message or "Agent execution failed")[:1000],
                    "finished_at": datetime.now(timezone.utc).isoformat(),
                },
                use_service_role=True,
            )
            run_id = run_row["id"]
            await supabase_client.insert(
                "agent_execution_logs",
                {
                    "tenant_id": ctx.tenant_id,
                    "agent_run_id": run_id,
                    "log_level": "error",
                    "event_name": "langgraph_run_failed",
                    "payload": {"domain": agent_domain, "trigger_type": trigger_type, "error": error_message},
                },
                use_service_role=True,
            )
            return run_id, []

        proposals = list(graph_result.get("proposals") or ([] if not graph_result.get("proposal") else [graph_result["proposal"]]))
        tool_outputs = graph_result.get("tool_outputs") or []
        denied_tools = graph_result.get("denied_tools") or []
        tool_traces = graph_result.get("tool_traces") or []

        run_row = await supabase_client.insert(
            "agent_runs",
            {
                "tenant_id": ctx.tenant_id,
                "agent_id": agent["id"],
                "policy_id": policy["id"] if policy else None,
                "invoked_by_user_id": ctx.user_id,
                "trigger_type": trigger_type,
                "user_request": prompt,
                "final_response": graph_result.get("answer"),
                "source_references": [t["tool"] for t in tool_outputs],
                "correlation_id": correlation_id_ctx.get() or None,
                "token_usage": int(graph_result.get("token_usage") or 0),
                "status": "awaiting_approval" if proposals else "completed",
                "finished_at": datetime.now(timezone.utc).isoformat(),
            },
            use_service_role=True,
        )
        run_id = run_row["id"]

        for trace in tool_traces:
            await supabase_client.insert(
                "agent_tool_executions",
                {
                    "tenant_id": ctx.tenant_id,
                    "agent_run_id": run_id,
                    "tool_name": trace["tool_name"],
                    "input_summary": trace.get("input_summary", {}),
                    "output_summary": trace.get("output_summary", {}),
                    "duration_ms": trace.get("duration_ms", 0),
                    "status": trace["status"],
                    "error_message": trace.get("error_message"),
                },
                use_service_role=True,
            )

        await supabase_client.insert(
            "agent_execution_logs",
            {
                "tenant_id": ctx.tenant_id,
                "agent_run_id": run_id,
                "log_level": "info",
                "event_name": "langgraph_run_completed",
                "payload": {
                    "engine": "langgraph",
                    "provider": graph_result.get("provider"),
                    "model": graph_result.get("model"),
                    "trigger_type": trigger_type,
                    "token_usage": int(graph_result.get("token_usage") or 0),
                    "tools_invoked": [t["tool"] for t in tool_outputs],
                    "denied": len(denied_tools),
                    "proposal_count": len(proposals),
                },
            },
            use_service_role=True,
        )

        for prop in proposals:
            apr = await supabase_client.insert(
                "agent_approvals",
                {
                    "tenant_id": ctx.tenant_id,
                    "agent_run_id": run_id,
                    "proposed_action": prop["proposed_action"],
                    "action_payload": prop["action_payload"],
                    "impact_summary": prop["impact_summary"],
                    "requested_by_user_id": ctx.user_id,
                    "status": "pending",
                },
                use_service_role=True,
            )
            approval_ids.append(apr["id"])
    except Exception:
        pass
    return run_id, approval_ids


async def _execute_governed_query(
    *,
    ctx: AuthContext,
    agent_domain: str,
    prompt: str,
    trigger_type: str = "user_chat",
    history: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    _require_agent_access(ctx, agent_domain)
    agent, policy, kill_switch, max_autonomy, disabled_tools, allowed_tools, policy_config = await _load_agent_and_policy(ctx, agent_domain)

    if kill_switch or (agent and not agent.get("is_enabled", True)):
        raise DomainError("AGENT_PAUSED", f"The {agent_domain} agent is currently paused by workspace kill switch.", status_code=403)

    try:
        graph_result = await run_langgraph_agent(
            prompt=prompt,
            agent_domain=agent_domain,
            ctx=ctx,
            kill_switch=kill_switch,
            max_autonomy=max_autonomy,
            disabled_tools=disabled_tools,
            allowed_tools=allowed_tools,
            policy_config=policy_config,
            history=history,
        )
    except Exception as exc:
        run_id, _ = await _persist_agent_run(
            ctx=ctx,
            agent=agent,
            policy=policy,
            prompt=prompt,
            trigger_type=trigger_type,
            agent_domain=agent_domain,
            error_message=getattr(exc, "message", None) or str(exc),
        )
        await write_audit_log(
            ctx,
            action="AGENT_QUERY_FAILED",
            entity_type="agent_runs",
            entity_id=run_id,
            metadata={"domain": agent_domain, "trigger_type": trigger_type, "error": str(exc)},
            actor_type="agent",
        )
        raise

    run_id, approval_ids = await _persist_agent_run(
        ctx=ctx,
        agent=agent,
        policy=policy,
        prompt=prompt,
        trigger_type=trigger_type,
        agent_domain=agent_domain,
        graph_result=graph_result,
    )
    tool_outputs = graph_result["tool_outputs"]
    denied_tools = graph_result["denied_tools"]
    provider = graph_result["provider"]
    model_name = graph_result["model"]
    approval_id = approval_ids[0] if approval_ids else None

    await write_audit_log(
        ctx,
        action="AGENT_QUERY_EXECUTED",
        entity_type="agent_runs",
        entity_id=run_id,
        metadata={
            "engine": "langgraph",
            "provider": provider,
            "model": model_name,
            "domain": agent_domain,
            "trigger_type": trigger_type,
            "tools_invoked": [t["tool"] for t in tool_outputs],
            "proposal_ids": approval_ids,
        },
        actor_type="agent",
    )

    return {
        "run_id": run_id,
        "engine": "langgraph",
        "provider": provider,
        "model": model_name,
        "agent_domain": agent_domain,
        "autonomy_level": "L2" if approval_ids else ("L1" if tool_outputs else "L0"),
        "mode": "langgraph_react",
        "tenant_id": ctx.tenant_id,
        "answer": graph_result["answer"],
        "token_usage": graph_result.get("token_usage", 0),
        "tools_invoked": [t["tool"] for t in tool_outputs],
        "tools_denied": denied_tools,
        "observed_facts": tool_outputs,
        "pending_approval_id": approval_id,
        "pending_approval_ids": approval_ids,
        "recommended_next_step": (
            f"Review and approve/reject {len(approval_ids)} queued proposal(s) in AI Assistants → Activity."
            if approval_ids
            else f"Generated by LangGraph ({provider}/{model_name}) using live RLS-protected Supabase records; no write was executed."
        ),
        "write_executed": False,
    }


@router.post("/query")
async def agent_query(
    payload: AgentQueryPayload,
    ctx: AuthContext = Depends(require_permission("agents.read")),
) -> dict:
    """
    Executes a REAL LangGraph ReAct agent (agent <-> governed_tools StateGraph):
    policy check -> kill switch check -> LLM-selected typed RLS tools -> optional L2 approval proposal -> audit trail.
    Raises HTTP 503 (LLM_NOT_CONFIGURED) when no LLM API key is set — NO rule-based fallback.
    """
    return await _execute_governed_query(
        ctx=ctx,
        agent_domain=payload.agent_domain,
        prompt=payload.prompt,
        trigger_type="user_chat",
        history=[h.model_dump() for h in payload.history],
    )


def _sse_pack(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.post("/query/stream")
async def agent_query_stream(
    payload: AgentQueryPayload,
    ctx: AuthContext = Depends(require_permission("agents.read")),
) -> StreamingResponse:
    """
    Real-time Server-Sent Events (SSE) stream for LangGraph ReAct agents.
    Answers immediately chunk-by-chunk with live tool execution badges and persists run audit on completion.
    """
    _require_agent_access(ctx, payload.agent_domain)
    agent, policy, kill_switch, max_autonomy, disabled_tools, allowed_tools, policy_config = await _load_agent_and_policy(ctx, payload.agent_domain)

    if kill_switch or (agent and not agent.get("is_enabled", True)):
        raise DomainError("AGENT_PAUSED", f"The {payload.agent_domain} agent is currently paused by workspace kill switch.", status_code=403)

    history = [h.model_dump() for h in payload.history]

    async def event_generator():
        final_result: dict[str, Any] | None = None
        try:
            async for item in stream_langgraph_agent(
                prompt=payload.prompt,
                agent_domain=payload.agent_domain,
                ctx=ctx,
                kill_switch=kill_switch,
                max_autonomy=max_autonomy,
                disabled_tools=disabled_tools,
                allowed_tools=allowed_tools,
                policy_config=policy_config,
                history=history,
            ):
                if item["event"] == "result":
                    final_result = item["data"]
                else:
                    yield _sse_pack(item["event"], item["data"])
        except DomainError as exc:
            await _persist_agent_run(
                ctx=ctx,
                agent=agent,
                policy=policy,
                prompt=payload.prompt,
                trigger_type="user_chat",
                agent_domain=payload.agent_domain,
                error_message=exc.message,
            )
            yield _sse_pack("error", {"code": exc.code, "message": exc.message})
            return
        except Exception as exc:
            await _persist_agent_run(
                ctx=ctx,
                agent=agent,
                policy=policy,
                prompt=payload.prompt,
                trigger_type="user_chat",
                agent_domain=payload.agent_domain,
                error_message=str(exc),
            )
            yield _sse_pack("error", {"code": "STREAM_ERROR", "message": str(exc)})
            return

        if not final_result:
            await _persist_agent_run(
                ctx=ctx,
                agent=agent,
                policy=policy,
                prompt=payload.prompt,
                trigger_type="user_chat",
                agent_domain=payload.agent_domain,
                error_message="Agent ended without a result.",
            )
            yield _sse_pack("error", {"code": "EMPTY_RESULT", "message": "Agent ended without a result."})
            return

        run_id, approval_ids = await _persist_agent_run(
            ctx=ctx,
            agent=agent,
            policy=policy,
            prompt=payload.prompt,
            trigger_type="user_chat",
            agent_domain=payload.agent_domain,
            graph_result=final_result,
        )
        tool_outputs = final_result["tool_outputs"]
        denied_tools = final_result["denied_tools"]
        provider = final_result["provider"]
        model_name = final_result["model"]
        approval_id = approval_ids[0] if approval_ids else None

        await write_audit_log(
            ctx,
            action="AGENT_QUERY_EXECUTED",
            entity_type="agent_runs",
            entity_id=run_id,
            metadata={"engine": "langgraph_stream", "provider": provider, "model": model_name, "domain": payload.agent_domain, "tools_invoked": [t["tool"] for t in tool_outputs], "proposal_ids": approval_ids},
            actor_type="agent",
        )

        yield _sse_pack(
            "done",
            {
                "run_id": run_id,
                "engine": "langgraph",
                "provider": provider,
                "model": model_name,
                "autonomy_level": "L2" if approval_ids else ("L1" if tool_outputs else "L0"),
                "token_usage": final_result.get("token_usage", 0),
                "tools_invoked": [t["tool"] for t in tool_outputs],
                "tools_denied": denied_tools,
                "pending_approval_id": approval_id,
                "pending_approval_ids": approval_ids,
                "write_executed": False,
            },
        )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/runs")
async def list_agent_runs(ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    runs = await supabase_client.select(
        "agent_runs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "started_at.desc", "limit": "50"},
        access_token=ctx.access_token,
    )
    if not (ctx.is_owner or ctx.has_permission("agents.manage") or ctx.has_permission("agents.audit.read") or ctx.has_permission("agents.approve")):
        agents = await supabase_client.select(
            "ai_agents",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,agent_key,agent_domain"},
            access_token=ctx.access_token,
        )
        allowed_ids = {a["id"] for a in agents if _is_agent_domain_allowed(ctx, _domain_for_agent_row(a))}
        runs = [r for r in runs if r.get("agent_id") in allowed_ids or r.get("invoked_by_user_id") == ctx.user_id]
    return {"items": runs, "count": len(runs)}


@router.get("/runs/{run_id}")
async def get_agent_run_detail(run_id: str, ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    """Full run observability: run record, tool call traces, immutable execution logs, and linked approvals."""
    runs = await supabase_client.select(
        "agent_runs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{run_id}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not runs:
        raise DomainError("NOT_FOUND", "Agent run not found.", status_code=404)
    run = runs[0]
    agents = await supabase_client.select(
        "ai_agents",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{run['agent_id']}", "select": "id,agent_key,name,agent_domain", "limit": "1"},
        access_token=ctx.access_token,
    )
    tool_executions = await supabase_client.select(
        "agent_tool_executions",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_run_id": f"eq.{run_id}", "select": "*", "order": "executed_at.asc"},
        access_token=ctx.access_token,
    )
    logs = await supabase_client.select(
        "agent_execution_logs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_run_id": f"eq.{run_id}", "select": "*", "order": "created_at.asc"},
        access_token=ctx.access_token,
    )
    approvals = await supabase_client.select(
        "agent_approvals",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_run_id": f"eq.{run_id}", "select": "*", "order": "created_at.asc"},
        access_token=ctx.access_token,
    )
    return {
        "run": run,
        "agent": agents[0] if agents else None,
        "tool_executions": tool_executions,
        "execution_logs": logs,
        "approvals": approvals,
    }


@router.post("/runs/{run_id}/retry")
async def retry_agent_run(run_id: str, ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    """Retries a failed or incomplete run safely under manual_retry trigger_type."""
    runs = await supabase_client.select(
        "agent_runs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{run_id}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not runs:
        raise DomainError("NOT_FOUND", "Agent run not found.", status_code=404)
    orig = runs[0]
    if orig.get("status") not in {"failed", "incomplete"}:
        raise DomainError("INVALID_STATE", f"Only failed or incomplete runs can be retried (status={orig.get('status')}).", status_code=409)
    agents = await supabase_client.select(
        "ai_agents",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{orig['agent_id']}", "select": "agent_key,agent_domain", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not agents:
        raise DomainError("NOT_FOUND", "Originating agent no longer exists.", status_code=404)
    ag = agents[0]
    domain = "collections" if ag.get("agent_key") == "collections_agent" else str(ag.get("agent_domain") or "orchestrator")
    return await _execute_governed_query(
        ctx=ctx,
        agent_domain=domain,
        prompt=orig["user_request"],
        trigger_type="manual_retry",
    )


_EVENT_PLAYBOOKS: dict[str, tuple[str, str]] = {
    "stock.below_reorder_point": (
        "inventory",
        "Check low-stock replenishment needs factoring in open purchase orders, 30-day demand, and vendor lead times. Prepare a replenishment requisition draft for the top critical SKU(s) for human approval.",
    ),
    "invoice.overdue": (
        "collections",
        "Inspect the overdue receivables worklist, prioritise by amount and ageing bucket, and prepare a payment-reminder draft for the highest-priority overdue invoice.",
    ),
    "po.delayed": (
        "procurement",
        "Inspect open purchase orders for delayed deliveries and three-way match exceptions, and summarize vendor follow-up priorities.",
    ),
    "documents.exceptions": (
        "documents",
        "Inspect documents missing uploaded files and any extraction queue validation exceptions, and queue an exception report draft for review.",
    ),
    "scheduled.daily_briefing": (
        "orchestrator",
        "Run a cross-department executive briefing covering sales pipeline, cash/AP/AR, low-stock items, open POs, and pending HR/approvals. Rank the top 3 actions.",
    ),
}


@router.post("/trigger-event")
async def trigger_agent_event(
    payload: TriggerEventPayload,
    ctx: AuthContext = Depends(require_permission("agents.manage")),
) -> dict:
    """Runs an event-driven or scheduled check using the governed LangGraph agent pipeline."""
    domain, default_prompt = _EVENT_PLAYBOOKS[payload.event_type]
    return await _execute_governed_query(
        ctx=ctx,
        agent_domain=domain,
        prompt=payload.custom_prompt or default_prompt,
        trigger_type=payload.trigger_type,
    )


@router.post("/runs/{run_id}/cancel")
async def cancel_agent_run(run_id: str, ctx: AuthContext = Depends(require_permission("agents.manage"))) -> dict:
    """Cancels a queued, running, or awaiting_approval agent run and expires pending approvals."""
    runs = await supabase_client.select(
        "agent_runs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{run_id}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not runs:
        raise DomainError("NOT_FOUND", "Agent run not found.", status_code=404)
    run = runs[0]
    if run.get("status") not in {"queued", "running", "awaiting_approval"}:
        raise DomainError("INVALID_STATE", f"Cannot cancel run in status '{run.get('status')}'.", status_code=409)

    updated = await supabase_client.update(
        "agent_runs",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{run_id}"},
        {"status": "cancelled", "finished_at": datetime.now(timezone.utc).isoformat()},
        use_service_role=supabase_client.settings.has_service_role,
        access_token=None if supabase_client.settings.has_service_role else ctx.access_token,
    )
    await supabase_client.update(
        "agent_approvals",
        {"tenant_id": f"eq.{ctx.tenant_id}", "agent_run_id": f"eq.{run_id}", "status": "eq.pending"},
        {"status": "expired", "reviewer_comment": "Cancelled via run cancel endpoint"},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="AGENT_RUN_CANCELLED", entity_type="agent_runs", entity_id=run_id)
    return updated[0]


@router.get("/automation/status")
async def automation_worker_status(ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    """Returns status of the built-in FastAPI outbox + scheduler worker (no n8n required)."""
    return get_automation_status()


@router.post("/automation/run-outbox")
async def sweep_outbox_now(ctx: AuthContext = Depends(require_permission("agents.manage"))) -> dict:
    """Immediately processes pending outbox_events for the active tenant."""
    return await process_pending_outbox_events(tenant_id=ctx.tenant_id, limit=20)


@router.get("/approvals")
async def list_agent_approvals(ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    rows = await supabase_client.select(
        "agent_approvals",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "50"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/approvals/{approval_id}/decide")
async def decide_agent_approval(
    approval_id: str,
    payload: AgentApprovalDecisionPayload,
    ctx: AuthContext = Depends(require_permission("agents.approve")),
) -> dict:
    rows = await supabase_client.select(
        "agent_approvals",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{approval_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Agent approval proposal not found.", status_code=404)
    apr = rows[0]
    if apr.get("status") != "pending":
        raise DomainError("INVALID_STATE", f"Proposal already {apr.get('status')}.", status_code=409)
    try:
        enforce_maker_checker(apr.get("requested_by_user_id") or "", ctx.user_id, True)
    except ValueError as exc:
        raise DomainError("MAKER_CHECKER_BLOCKED", str(exc), status_code=403)

    execution = None
    next_status = payload.decision
    if payload.decision == "approved":
        execution = await execute_approved_proposal(ctx, apr)
        if execution.get("executed"):
            next_status = "executed"
    updated = await supabase_client.update(
        "agent_approvals",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{approval_id}"},
        {
            "status": next_status,
            "reviewer_user_id": ctx.user_id,
            "reviewer_comment": payload.comment,
            "decided_at": datetime.now(timezone.utc).isoformat(),
            "executed_at": datetime.now(timezone.utc).isoformat() if next_status == "executed" else None,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(
        ctx,
        action=f"AGENT_APPROVAL_{payload.decision.upper()}",
        entity_type="agent_approvals",
        entity_id=approval_id,
        after_state={"decision": payload.decision, "comment": payload.comment, "execution": execution},
    )
    result = updated[0]
    result["execution"] = execution
    return result


@router.get("/recommendations")
async def get_live_recommendations(ctx: AuthContext = Depends(require_permission("agents.read"))) -> dict:
    """Computes live cross-department insights directly from Supabase tenant tables."""
    tf = {"tenant_id": f"eq.{ctx.tenant_id}"}
    tok = ctx.access_token
    recs: list[dict[str, Any]] = []

    try:
        if _is_agent_domain_allowed(ctx, "inventory"):
            products = await supabase_client.select("products", params={**tf, "select": "sku,name,reorder_level"}, access_token=tok)
            balances = await supabase_client.select("stock_balances", params={**tf, "select": "product_id,available_qty"}, access_token=tok)
            if products and balances:
                low_count = sum(1 for p in products if float(p.get("reorder_level") or 0) > 0)
                if low_count > 0:
                    recs.append({
                        "id": "rec-inventory",
                        "severity": "WARNING",
                        "title": f"Monitor {low_count} reorder-tracked SKUs",
                        "detail": "Inspect warehouse available quantities vs reorder levels before confirming orders.",
                        "target": "/inventory/products",
                    })
    except Exception:
        pass

    try:
        if ctx.has_permission("finance.ar.read") or ctx.has_permission("invoices.read"):
            invoices = await supabase_client.select("invoices", params={**tf, "status": "eq.overdue", "select": "id,total_amount,paid_amount"}, access_token=tok)
            if invoices:
                bal = sum((Decimal(str(i.get("total_amount") or 0)) - Decimal(str(i.get("paid_amount") or 0)) for i in invoices), Decimal("0"))
                recs.append({
                    "id": "rec-ar-overdue",
                    "severity": "OVERDUE",
                    "title": f"Follow up on {len(invoices)} overdue invoice(s)",
                    "detail": f"Total overdue balance: ₹{bal:,.0f}. Review in Invoices before sending reminders.",
                    "target": "/sales/invoices",
                })
    except Exception:
        pass

    try:
        if _is_agent_domain_allowed(ctx, "hr"):
            pending_leaves = await supabase_client.select("leave_requests", params={**tf, "status": "eq.submitted", "select": "id"}, access_token=tok)
            if pending_leaves:
                recs.append({
                    "id": "rec-hr-leave",
                    "severity": "INFO",
                    "title": f"{len(pending_leaves)} leave request(s) awaiting HR review",
                    "detail": "Review pending leave approvals to keep attendance and leave balances accurate.",
                    "target": "/people/leave",
                })
    except Exception:
        pass

    try:
        if ctx.is_owner or ctx.has_permission("agents.approve") or ctx.has_permission("agents.manage"):
            pending_agent = await supabase_client.select("agent_approvals", params={**tf, "status": "eq.pending", "select": "id"}, access_token=tok)
            if pending_agent:
                recs.append({
                    "id": "rec-agent-queue",
                    "severity": "WARNING",
                    "title": f"{len(pending_agent)} AI draft proposal(s) awaiting human approval",
                    "detail": "Open Agent Activity to review, approve, or reject proposed L2 drafts.",
                    "target": "/ai/activity",
                })
    except Exception:
        pass

    try:
        if ctx.has_permission("finance.ap.read"):
            payables = await supabase_client.select("accounts_payable", params={**tf, "status": "eq.overdue", "select": "id,outstanding_amount"}, access_token=tok)
            if payables:
                bal = sum((Decimal(str(p.get("outstanding_amount") or 0)) for p in payables), Decimal("0"))
                recs.append({
                    "id": "rec-ap-overdue",
                    "severity": "OVERDUE",
                    "title": f"{len(payables)} overdue payable(s) need a payment plan",
                    "detail": f"Total overdue payables: ₹{bal:,.0f}. Ask the CFO Agent for the vendor-wise list before scheduling payments.",
                    "target": "/finance/ap",
                })
    except Exception:
        pass

    try:
        if _is_agent_domain_allowed(ctx, "documents"):
            docs = await supabase_client.select("documents", params={**tf, "select": "id,current_version_id", "limit": "200"}, access_token=tok)
            missing_files = [d for d in docs if not d.get("current_version_id")]
            if missing_files:
                recs.append({
                    "id": "rec-documents-missing-file",
                    "severity": "WARNING",
                    "title": f"{len(missing_files)} document(s) have no uploaded file",
                    "detail": "Ask the Document Agent for the exception list, then attach files or archive the records.",
                    "target": "/workspace/documents",
                })
    except Exception:
        pass

    return {"items": recs, "count": len(recs)}
