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


class AgentQueryPayload(BaseModel):
    agent_domain: Literal["sales", "hr", "orchestrator"] = "orchestrator"
    prompt: str = Field(min_length=2, max_length=1000)


class AgentApprovalDecisionPayload(BaseModel):
    decision: Literal["approved", "rejected"]
    comment: str = Field(default="", max_length=500)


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
    for r in runs:
        aid = r.get("agent_id")
        if aid:
            runs_by_agent[aid] = runs_by_agent.get(aid, 0) + 1

    items = []
    for a in agents:
        pol = pol_by_agent.get(a["id"])
        items.append(
            {
                "id": a["id"],
                "agent_key": a["agent_key"],
                "name": a["name"],
                "agent_domain": a["agent_domain"],
                "description": a.get("description") or "",
                "is_enabled": bool(a.get("is_enabled", True)),
                "status": a.get("status", "active"),
                "policy": {
                    "id": pol["id"] if pol else None,
                    "max_autonomy_level": pol.get("max_autonomy_level", "L2") if pol else "L2",
                    "kill_switch_enabled": bool(pol.get("kill_switch_enabled", False)) if pol else False,
                    "disabled_tools": pol.get("disabled_tools") or [] if pol else [],
                },
                "runs_count": runs_by_agent.get(a["id"], 0),
                "pending_approvals_count": len(approvals),
            }
        )
    return {"items": items, "count": len(items), "runtime": get_runtime_status()}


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
                "allowed_for_user": ctx.has_permission(t.required_permission),
                "description": t.description,
            }
            for t in TOOL_CATALOG
        ]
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
    agents = await supabase_client.select(
        "ai_agents",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_domain": f"eq.{payload.agent_domain}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    agent = agents[0] if agents else None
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

    if kill_switch or (agent and not agent.get("is_enabled", True)):
        raise DomainError("AGENT_PAUSED", f"The {payload.agent_domain} agent is currently paused by workspace kill switch.", status_code=403)

    graph_result = await run_langgraph_agent(
        prompt=payload.prompt,
        agent_domain=payload.agent_domain,
        ctx=ctx,
        kill_switch=kill_switch,
        max_autonomy=max_autonomy,
        disabled_tools=disabled_tools,
    )

    answer = graph_result["answer"]
    tool_outputs = graph_result["tool_outputs"]
    denied_tools = graph_result["denied_tools"]
    tool_traces = graph_result["tool_traces"]
    l2_proposal = graph_result["proposal"]
    provider = graph_result["provider"]
    model_name = graph_result["model"]

    run_id: str | None = None
    approval_id: str | None = None

    # Persist run, tool calls, immutable log, and optional L2 approval proposal
    if agent and supabase_client.settings.has_service_role:
        try:
            run_row = await supabase_client.insert(
                "agent_runs",
                {
                    "tenant_id": ctx.tenant_id,
                    "agent_id": agent["id"],
                    "policy_id": policy["id"] if policy else None,
                    "invoked_by_user_id": ctx.user_id,
                    "trigger_type": "user_chat",
                    "user_request": payload.prompt,
                    "final_response": answer,
                    "source_references": [t["tool"] for t in tool_outputs],
                    "correlation_id": correlation_id_ctx.get() or None,
                    "status": "awaiting_approval" if l2_proposal else "completed",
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
                        "provider": provider,
                        "model": model_name,
                        "tools_invoked": [t["tool"] for t in tool_outputs],
                        "denied": len(denied_tools),
                        "has_proposal": bool(l2_proposal),
                    },
                },
                use_service_role=True,
            )

            if l2_proposal:
                apr = await supabase_client.insert(
                    "agent_approvals",
                    {
                        "tenant_id": ctx.tenant_id,
                        "agent_run_id": run_id,
                        "proposed_action": l2_proposal["proposed_action"],
                        "action_payload": l2_proposal["action_payload"],
                        "impact_summary": l2_proposal["impact_summary"],
                        "requested_by_user_id": ctx.user_id,
                        "status": "pending",
                    },
                    use_service_role=True,
                )
                approval_id = apr["id"]
        except Exception:
            pass

    await write_audit_log(
        ctx,
        action="AGENT_QUERY_EXECUTED",
        entity_type="agent_runs",
        entity_id=run_id,
        metadata={
            "engine": "langgraph",
            "provider": provider,
            "model": model_name,
            "domain": payload.agent_domain,
            "tools_invoked": [t["tool"] for t in tool_outputs],
            "proposal_id": approval_id,
        },
        actor_type="agent",
    )

    return {
        "run_id": run_id,
        "engine": "langgraph",
        "provider": provider,
        "model": model_name,
        "agent_domain": payload.agent_domain,
        "autonomy_level": "L2" if l2_proposal else ("L1" if tool_outputs else "L0"),
        "mode": "langgraph_react",
        "tenant_id": ctx.tenant_id,
        "answer": answer,
        "tools_invoked": [t["tool"] for t in tool_outputs],
        "tools_denied": denied_tools,
        "observed_facts": tool_outputs,
        "pending_approval_id": approval_id,
        "recommended_next_step": (
            "Review and approve/reject the queued proposal in AI Assistants → Activity."
            if approval_id
            else f"Generated by LangGraph ({provider}/{model_name}) using live RLS-protected Supabase records; no write was executed."
        ),
        "write_executed": False,
    }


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
    agents = await supabase_client.select(
        "ai_agents",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "agent_domain": f"eq.{payload.agent_domain}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    agent = agents[0] if agents else None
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

    if kill_switch or (agent and not agent.get("is_enabled", True)):
        raise DomainError("AGENT_PAUSED", f"The {payload.agent_domain} agent is currently paused by workspace kill switch.", status_code=403)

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
            ):
                if item["event"] == "result":
                    final_result = item["data"]
                else:
                    yield _sse_pack(item["event"], item["data"])
        except DomainError as exc:
            yield _sse_pack("error", {"code": exc.code, "message": exc.message})
            return
        except Exception as exc:
            yield _sse_pack("error", {"code": "STREAM_ERROR", "message": str(exc)})
            return

        if not final_result:
            yield _sse_pack("error", {"code": "EMPTY_RESULT", "message": "Agent ended without a result."})
            return

        tool_outputs = final_result["tool_outputs"]
        denied_tools = final_result["denied_tools"]
        tool_traces = final_result["tool_traces"]
        l2_proposal = final_result["proposal"]
        provider = final_result["provider"]
        model_name = final_result["model"]
        answer = final_result["answer"]

        run_id: str | None = None
        approval_id: str | None = None

        if agent and supabase_client.settings.has_service_role:
            try:
                run_row = await supabase_client.insert(
                    "agent_runs",
                    {
                        "tenant_id": ctx.tenant_id,
                        "agent_id": agent["id"],
                        "policy_id": policy["id"] if policy else None,
                        "invoked_by_user_id": ctx.user_id,
                        "trigger_type": "user_chat",
                        "user_request": payload.prompt,
                        "final_response": answer,
                        "source_references": [t["tool"] for t in tool_outputs],
                        "correlation_id": correlation_id_ctx.get() or None,
                        "status": "awaiting_approval" if l2_proposal else "completed",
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
                            "output_summary": trace.get("output_summary", {}),
                            "duration_ms": trace.get("duration_ms", 0),
                            "status": trace["status"],
                            "error_message": trace.get("error_message"),
                        },
                        use_service_role=True,
                    )
                if l2_proposal:
                    apr = await supabase_client.insert(
                        "agent_approvals",
                        {
                            "tenant_id": ctx.tenant_id,
                            "agent_run_id": run_id,
                            "proposed_action": l2_proposal["proposed_action"],
                            "action_payload": l2_proposal["action_payload"],
                            "impact_summary": l2_proposal["impact_summary"],
                            "requested_by_user_id": ctx.user_id,
                            "status": "pending",
                        },
                        use_service_role=True,
                    )
                    approval_id = apr["id"]
            except Exception:
                pass

        await write_audit_log(
            ctx,
            action="AGENT_QUERY_EXECUTED",
            entity_type="agent_runs",
            entity_id=run_id,
            metadata={"engine": "langgraph_stream", "provider": provider, "model": model_name, "domain": payload.agent_domain, "tools_invoked": [t["tool"] for t in tool_outputs]},
            actor_type="agent",
        )

        yield _sse_pack(
            "done",
            {
                "run_id": run_id,
                "engine": "langgraph",
                "provider": provider,
                "model": model_name,
                "autonomy_level": "L2" if l2_proposal else ("L1" if tool_outputs else "L0"),
                "tools_invoked": [t["tool"] for t in tool_outputs],
                "tools_denied": denied_tools,
                "pending_approval_id": approval_id,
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
    return {"items": runs, "count": len(runs)}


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

    return {"items": recs, "count": len(recs)}
