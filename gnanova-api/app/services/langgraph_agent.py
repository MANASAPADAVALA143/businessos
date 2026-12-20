"""
Real LangGraph ReAct Agent Engine for GNANOVA Agentic Business OS.

Architecture:
  - Uses LangGraph StateGraph (agent node <-> governed_tools node loop).
  - ZERO keyword/rule-based routing: the configured LLM decides which typed tools to invoke
    and synthesizes grounded answers strictly from tool outputs.
  - Supports Gemini (GEMINI_API_KEY / GOOGLE_API_KEY), OpenAI (OPENAI_API_KEY), or any
    OpenAI-compatible endpoint (LLM_BASE_URL, e.g., Ollama / OpenRouter / Groq / LiteLLM).
  - Strict tenant governance:
      * Enforces kill_switch_enabled, disabled_tools, and max_autonomy_level (L0/L1/L2).
      * All read tools execute under the authenticated user's RLS JWT via execute_tool().
      * L2 proposal tools NEVER write to core business tables — they append draft proposals
        for human Maker-Checker review in `agent_approvals`.
      * Zero execute_sql, zero shell, zero arbitrary HTTP tools.
"""
from __future__ import annotations

import json
import time
from typing import Annotated, Any, AsyncIterator, TypedDict

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_core.tools import StructuredTool
from langgraph.graph import END, StateGraph
from langgraph.graph.message import add_messages
from pydantic import BaseModel, Field

from app.core.config import Settings, get_settings
from app.core.errors import DomainError
from app.core.security import AuthContext
from app.services.agent_tools import TOOL_CATALOG, execute_tool


# ---------------------------------------------------------------------------
# L2 Proposal Tool Schemas (queue human-reviewed drafts — NEVER direct writes)
# ---------------------------------------------------------------------------
class EmptyArgs(BaseModel):
    pass


class ProposalArgs(BaseModel):
    summary: str = Field(description="Concise description of the proposed draft action.")
    rationale: str = Field(description="Grounded reason based on live data inspected during this run.")


PROPOSAL_SPECS: tuple[dict[str, str], ...] = (
    {
        "canonical": "sales.prepare_quotation_draft",
        "domain": "sales",
        "impact": "Draft quotation queued for human review before creation or sending.",
        "description": "Queue a draft customer quotation proposal for human approval (does NOT create or send a quote).",
    },
    {
        "canonical": "sales.prepare_followup_draft",
        "domain": "sales",
        "impact": "Suggested customer follow-up message queued for approval (no external message sent).",
        "description": "Queue a follow-up email/message draft for human approval (does NOT send any message).",
    },
    {
        "canonical": "finance.prepare_payroll_journal_draft",
        "domain": "hr",
        "impact": "Payroll journal draft proposal queued for Finance Manager review (no posting or payment).",
        "description": "Queue a balanced payroll journal draft proposal for Finance review (does NOT post or disburse).",
    },
    {
        "canonical": "procurement.prepare_requisition_draft",
        "domain": "orchestrator",
        "impact": "Replenishment purchase requisition draft queued for approval.",
        "description": "Queue a purchase requisition draft for low-stock replenishment (does NOT create a PO).",
    },
)


def _to_llm_tool_name(canonical: str) -> str:
    """OpenAI & Gemini require tool names matching ^[a-zA-Z0-9_-]+$ (no dots)."""
    return canonical.replace(".", "_")


def is_tool_allowed_by_policy(
    tool_name: str,
    kill_switch_enabled: bool,
    disabled_tools: list[str] | None,
) -> tuple[bool, str | None]:
    if kill_switch_enabled:
        return False, "Agent kill switch is enabled for this workspace."
    if disabled_tools and tool_name in disabled_tools:
        return False, f"Tool '{tool_name}' is disabled by tenant agent policy."
    return True, None


def get_runtime_status(settings: Settings | None = None) -> dict[str, Any]:
    s = settings or get_settings()
    provider = s.effective_llm_provider
    model = s.effective_llm_model
    return {
        "engine": "langgraph",
        "mode": "langgraph_react",
        "configured": bool(provider),
        "provider": provider,
        "model": model,
        "base_url_configured": bool(s.llm_base_url.strip()),
        "rule_based_fallback": False,
        "required_env": ["ANTHROPIC_API_KEY", "GEMINI_API_KEY (or GOOGLE_API_KEY)", "OPENAI_API_KEY", "or LLM_BASE_URL (OpenAI-compatible)"],
    }


def build_chat_model(settings: Settings | None = None) -> tuple[BaseChatModel, str, str]:
    s = settings or get_settings()
    provider = s.effective_llm_provider
    model_name = s.effective_llm_model
    if not provider or not model_name:
        raise DomainError(
            "LLM_NOT_CONFIGURED",
            "LangGraph agent requires an LLM API key. Set ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, or LLM_BASE_URL in gnanova-api/.env and restart the backend.",
            status_code=503,
        )

    if provider == "anthropic":
        from langchain_anthropic import ChatAnthropic

        llm = ChatAnthropic(
            model=model_name,
            anthropic_api_key=s.effective_anthropic_key,
            base_url=s.llm_base_url.strip() or "https://api.anthropic.com",
            # Sonnet 5 uses adaptive thinking by default, and thinking tokens count
            # toward max_tokens. 1024 was too small and often left no visible answer.
            max_tokens=8192,
            streaming=True,
            output_config={"effort": "low"},
        )
        return llm, provider, model_name

    if provider == "google":
        from langchain_google_genai import ChatGoogleGenerativeAI

        llm = ChatGoogleGenerativeAI(
            model=model_name,
            google_api_key=s.effective_gemini_key,
            temperature=0.1,
            streaming=True,
        )
        return llm, provider, model_name

    from langchain_openai import ChatOpenAI

    kwargs: dict[str, Any] = {
        "model": model_name,
        "api_key": s.effective_openai_key or "local-no-key",
        "temperature": 0.1,
        "streaming": True,
    }
    if s.llm_base_url.strip():
        kwargs["base_url"] = s.llm_base_url.strip()
    return ChatOpenAI(**kwargs), provider, model_name


def _domain_allowed_tools(agent_domain: str, max_autonomy: str) -> tuple[list[Any], list[dict[str, str]]]:
    if max_autonomy == "L0":
        return [], []
    read_specs = [
        t for t in TOOL_CATALOG
        if t.autonomy in {"L0", "L1"}
        and (agent_domain == "orchestrator" or t.domain == agent_domain or t.domain in {"inventory", "finance"})
    ]
    proposal_specs: list[dict[str, str]] = []
    if max_autonomy == "L2":
        proposal_specs = [
            p for p in PROPOSAL_SPECS
            if agent_domain == "orchestrator" or p["domain"] == agent_domain
        ]
    return read_specs, proposal_specs


def _build_bound_tools(read_specs: list[Any], proposal_specs: list[dict[str, str]]) -> tuple[list[StructuredTool], dict[str, str], dict[str, dict[str, str]]]:
    tools: list[StructuredTool] = []
    canonical_by_llm_name: dict[str, str] = {}
    proposal_by_canonical: dict[str, dict[str, str]] = {}

    def _noop(**_: Any) -> str:
        return ""

    for spec in read_specs:
        llm_name = _to_llm_tool_name(spec.name)
        canonical_by_llm_name[llm_name] = spec.name
        tools.append(
            StructuredTool.from_function(
                func=_noop,
                name=llm_name,
                description=f"{spec.description} (Permission: {spec.required_permission})",
                args_schema=EmptyArgs,
            )
        )

    for prop in proposal_specs:
        llm_name = _to_llm_tool_name(prop["canonical"])
        canonical_by_llm_name[llm_name] = prop["canonical"]
        proposal_by_canonical[prop["canonical"]] = prop
        tools.append(
            StructuredTool.from_function(
                func=_noop,
                name=llm_name,
                description=prop["description"],
                args_schema=ProposalArgs,
            )
        )

    return tools, canonical_by_llm_name, proposal_by_canonical


class AgentGraphState(TypedDict):
    messages: Annotated[list[BaseMessage], add_messages]


def _system_prompt(agent_domain: str, max_autonomy: str) -> str:
    domain_role = {
        "sales": "Sales & CRM Specialist Agent",
        "hr": "HR & Payroll Intelligence Agent",
        "orchestrator": "Enterprise Business Orchestrator Agent",
    }.get(agent_domain, "Business OS Agent")

    return (
        f"You are the GNANOVA {domain_role} operating inside a multi-tenant Trading & Distribution SaaS.\n"
        f"Current tenant autonomy cap: {max_autonomy}.\n"
        "Strict rules:\n"
        "1. Always call relevant read tools to inspect live tenant data BEFORE quoting counts, amounts, or statuses.\n"
        "2. NEVER invent, estimate, or hallucinate business numbers, customer names, or invoice amounts.\n"
        "3. If a tool returns permission denied or disabled, state that clearly and transparently.\n"
        "4. You cannot execute direct database writes, payments, emails, or SQL. "
        "When the user asks to draft/create/propose/send something and L2 proposal tools are available, "
        "call the matching prepare_* tool to queue a draft for human Maker-Checker approval.\n"
        "5. Structure answers cleanly for executives:\n"
        "   - Lead with a 1-line summary heading.\n"
        "   - Present key totals as compact bold bullets.\n"
        "   - Use a clean Markdown table (`| Col | Col |`) whenever comparing stages, customers, invoices, SKUs, or departments.\n"
        "   - End with concise **Key Takeaways** and a **Recommended Next Step**.\n"
        "   - Use INR ₹ formatting for Indian currency."
    )


def _block_visible_text(block: Any) -> str:
    """Returns user-visible text from a content block, skipping thinking/tool blocks."""
    if isinstance(block, str):
        return block
    if isinstance(block, dict):
        block_type = block.get("type")
        if block_type in {None, "text"} and block.get("text"):
            return str(block["text"])
        return ""
    block_type = getattr(block, "type", None)
    text = getattr(block, "text", None)
    if text and block_type in {None, "text"}:
        return str(text)
    return ""


def _extract_text_content(content: Any) -> str:
    """Extracts clean text from LangChain/Anthropic message content (skips thinking/signature blocks)."""
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts = [_block_visible_text(block) for block in content]
        return "\n".join(part for part in parts if part).strip()
    visible = _block_visible_text(content)
    if visible:
        return visible.strip()
    return str(content or "").strip()


def _is_blank_answer(text: str) -> bool:
    cleaned = (text or "").strip()
    return not cleaned or cleaned == "No response generated by the model."


async def _recover_visible_answer(llm: BaseChatModel, messages: list[BaseMessage]) -> str:
    """Asks the model once more for a visible answer after tools already ran."""
    recovery = await llm.ainvoke(
        [
            *messages,
            HumanMessage(
                content=(
                    "Write the final executive answer now using only the live tool results "
                    "already in this conversation. Do not call tools."
                )
            ),
        ]
    )
    return _extract_text_content(getattr(recovery, "content", recovery))


async def run_langgraph_agent(
    *,
    prompt: str,
    agent_domain: str,
    ctx: AuthContext,
    kill_switch: bool,
    max_autonomy: str,
    disabled_tools: list[str],
    llm_override: BaseChatModel | None = None,
    provider_label: str | None = None,
    model_label: str | None = None,
) -> dict[str, Any]:
    """
    Compiles and runs a real LangGraph StateGraph (agent <-> governed_tools).
    Accepts `llm_override` solely for automated tests.
    """
    if llm_override is not None:
        llm = llm_override
        provider = provider_label or "test"
        model_name = model_label or "test-stub"
    else:
        llm, provider, model_name = build_chat_model()

    read_specs, proposal_specs = _domain_allowed_tools(agent_domain, max_autonomy)
    bound_tools, canonical_by_llm_name, proposal_by_canonical = _build_bound_tools(read_specs, proposal_specs)
    model_with_tools = llm.bind_tools(bound_tools) if bound_tools else llm

    tool_outputs: list[dict[str, Any]] = []
    denied_tools: list[dict[str, str]] = []
    tool_traces: list[dict[str, Any]] = []
    proposals: list[dict[str, Any]] = []

    async def agent_node(state: AgentGraphState) -> dict[str, Any]:
        response = await model_with_tools.ainvoke(state["messages"])
        return {"messages": [response]}

    async def governed_tools_node(state: AgentGraphState) -> dict[str, Any]:
        last = state["messages"][-1]
        tool_calls = getattr(last, "tool_calls", None) or []
        messages_out: list[ToolMessage] = []

        for tc in tool_calls:
            llm_name = tc.get("name", "")
            tc_id = tc.get("id") or llm_name
            args = tc.get("args") or {}
            canonical = canonical_by_llm_name.get(llm_name, llm_name)
            t0 = time.perf_counter()

            # Policy check (kill switch + disabled tools)
            allowed, reason = is_tool_allowed_by_policy(canonical, kill_switch, disabled_tools)
            if not allowed:
                denied_tools.append({"tool": canonical, "reason": reason or "Blocked by policy"})
                tool_traces.append({"tool_name": canonical, "status": "denied", "duration_ms": 0, "error_message": reason})
                messages_out.append(ToolMessage(content=json.dumps({"denied": True, "reason": reason}), tool_call_id=tc_id))
                continue

            # L2 Proposal queueing (never writes directly to business tables)
            if canonical in proposal_by_canonical:
                spec = proposal_by_canonical[canonical]
                summary = str(args.get("summary") or prompt)[:300]
                rationale = str(args.get("rationale") or "")[:500]
                proposal = {
                    "proposed_action": canonical,
                    "impact_summary": f"{spec['impact']} Summary: {summary}",
                    "action_payload": {"prompt": prompt, "domain": agent_domain, "summary": summary, "rationale": rationale},
                }
                proposals.append(proposal)
                tool_traces.append({
                    "tool_name": canonical,
                    "status": "succeeded",
                    "duration_ms": int((time.perf_counter() - t0) * 1000),
                    "output_summary": {"queued_for_approval": True},
                })
                messages_out.append(
                    ToolMessage(
                        content=json.dumps({"queued_for_human_approval": True, "action": canonical, "summary": summary}),
                        tool_call_id=tc_id,
                    )
                )
                continue

            # Unknown / unauthorized tool check
            if llm_name not in canonical_by_llm_name:
                msg = f"Tool '{llm_name}' is not in the authorized catalog for domain '{agent_domain}'."
                denied_tools.append({"tool": canonical, "reason": msg})
                tool_traces.append({"tool_name": canonical, "status": "denied", "duration_ms": 0, "error_message": msg})
                messages_out.append(ToolMessage(content=json.dumps({"denied": True, "reason": msg}), tool_call_id=tc_id))
                continue

            # Narrow RLS-scoped read execution
            try:
                out = await execute_tool(canonical, ctx)
                tool_outputs.append(out)
                tool_traces.append({
                    "tool_name": canonical,
                    "status": "succeeded",
                    "duration_ms": int((time.perf_counter() - t0) * 1000),
                    "output_summary": {"count": out.get("count", out.get("total_leads", 1))},
                })
                messages_out.append(ToolMessage(content=json.dumps(out, default=str), tool_call_id=tc_id))
            except DomainError as exc:
                denied_tools.append({"tool": canonical, "reason": exc.message})
                tool_traces.append({
                    "tool_name": canonical,
                    "status": "denied" if exc.status_code == 403 else "failed",
                    "duration_ms": int((time.perf_counter() - t0) * 1000),
                    "error_message": exc.message,
                })
                messages_out.append(ToolMessage(content=json.dumps({"error": exc.message}), tool_call_id=tc_id))

        return {"messages": messages_out}

    def should_continue(state: AgentGraphState) -> str:
        last = state["messages"][-1]
        if isinstance(last, AIMessage) and (getattr(last, "tool_calls", None) or []):
            return "tools"
        return END

    graph = StateGraph(AgentGraphState)
    graph.add_node("agent", agent_node)
    graph.add_node("tools", governed_tools_node)
    graph.set_entry_point("agent")
    graph.add_conditional_edges("agent", should_continue, {"tools": "tools", END: END})
    graph.add_edge("tools", "agent")
    compiled = graph.compile()

    initial_messages: list[BaseMessage] = [
        SystemMessage(content=_system_prompt(agent_domain, max_autonomy)),
        HumanMessage(content=prompt),
    ]

    result = await compiled.ainvoke(
        {"messages": initial_messages},
        config={"recursion_limit": 12},
    )

    final_answer = ""
    for msg in reversed(result["messages"]):
        if isinstance(msg, AIMessage):
            extracted = _extract_text_content(msg.content)
            if extracted:
                final_answer = extracted
                break

    if _is_blank_answer(final_answer):
        try:
            recovered = await _recover_visible_answer(llm, list(result["messages"]))
            if recovered:
                final_answer = recovered
        except Exception:
            pass

    return {
        "answer": final_answer or "No response generated by the model.",
        "provider": provider,
        "model": model_name,
        "tool_outputs": tool_outputs,
        "denied_tools": denied_tools,
        "tool_traces": tool_traces,
        "proposal": proposals[0] if proposals else None,
        "proposals": proposals,
    }


def _extract_stream_chunk_text(content: Any) -> str:
    """Extracts incremental text delta from streaming AIMessageChunk content blocks."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(_block_visible_text(block) for block in content)
    return _block_visible_text(content)


async def stream_langgraph_agent(
    *,
    prompt: str,
    agent_domain: str,
    ctx: AuthContext,
    kill_switch: bool,
    max_autonomy: str,
    disabled_tools: list[str],
    llm_override: BaseChatModel | None = None,
    provider_label: str | None = None,
    model_label: str | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """
    True token-by-token streaming governed ReAct loop (ChatGPT-style instant chunks):
      - Streams directly from `model_with_tools.astream()` so every token flushes
        over SSE the millisecond the LLM generates it (zero node buffering).
      - Strictly enforces kill_switch, disabled_tools, max_autonomy (L0-L2), and
        RLS-scoped typed tools on every tool round.
    """
    if llm_override is not None:
        llm = llm_override
        provider = provider_label or "test"
        model_name = model_label or "test-stub"
    else:
        llm, provider, model_name = build_chat_model()

    read_specs, proposal_specs = _domain_allowed_tools(agent_domain, max_autonomy)
    bound_tools, canonical_by_llm_name, proposal_by_canonical = _build_bound_tools(read_specs, proposal_specs)
    model_with_tools = llm.bind_tools(bound_tools) if bound_tools else llm

    tool_outputs: list[dict[str, Any]] = []
    denied_tools: list[dict[str, str]] = []
    tool_traces: list[dict[str, Any]] = []
    proposals: list[dict[str, Any]] = []

    messages: list[BaseMessage] = [
        SystemMessage(content=_system_prompt(agent_domain, max_autonomy)),
        HumanMessage(content=prompt),
    ]

    yield {"event": "status", "data": {"message": "Thinking...", "provider": provider, "model": model_name}}

    final_parts: list[str] = []
    max_rounds = 4

    for _round in range(max_rounds):
        accumulated_chunk: Any = None
        round_text_parts: list[str] = []

        async for chunk in model_with_tools.astream(messages):
            accumulated_chunk = chunk if accumulated_chunk is None else accumulated_chunk + chunk
            delta = _extract_stream_chunk_text(getattr(chunk, "content", None))
            if delta:
                round_text_parts.append(delta)
                final_parts.append(delta)
                yield {"event": "token", "data": {"text": delta}}

        if accumulated_chunk is None:
            break

        tool_calls = list(getattr(accumulated_chunk, "tool_calls", None) or [])
        if not tool_calls:
            break

        # Append assistant message containing tool_calls and execute governed tools live
        messages.append(
            AIMessage(
                content="".join(round_text_parts),
                tool_calls=tool_calls,
            )
        )

        # Separate pre-tool narration cleanly if the model spoke before calling tools
        if round_text_parts and not "".join(round_text_parts).endswith("\n"):
            sep = "\n\n"
            final_parts.append(sep)
            yield {"event": "token", "data": {"text": sep}}

        for tc in tool_calls:
            llm_name = tc.get("name", "")
            tc_id = tc.get("id") or llm_name
            args = tc.get("args") or {}
            canonical = canonical_by_llm_name.get(llm_name, llm_name)
            t0 = time.perf_counter()
            yield {"event": "tool_start", "data": {"tool": canonical}}

            allowed, reason = is_tool_allowed_by_policy(canonical, kill_switch, disabled_tools)
            if not allowed:
                denied_tools.append({"tool": canonical, "reason": reason or "Blocked by policy"})
                tool_traces.append({"tool_name": canonical, "status": "denied", "duration_ms": 0, "error_message": reason})
                yield {"event": "tool_end", "data": {"tool": canonical, "status": "denied", "duration_ms": 0}}
                messages.append(ToolMessage(content=json.dumps({"denied": True, "reason": reason}), tool_call_id=tc_id))
                continue

            if canonical in proposal_by_canonical:
                spec = proposal_by_canonical[canonical]
                summary = str(args.get("summary") or prompt)[:300]
                rationale = str(args.get("rationale") or "")[:500]
                proposal = {
                    "proposed_action": canonical,
                    "impact_summary": f"{spec['impact']} Summary: {summary}",
                    "action_payload": {"prompt": prompt, "domain": agent_domain, "summary": summary, "rationale": rationale},
                }
                proposals.append(proposal)
                dur = int((time.perf_counter() - t0) * 1000)
                tool_traces.append({"tool_name": canonical, "status": "succeeded", "duration_ms": dur, "output_summary": {"queued_for_approval": True}})
                yield {"event": "tool_end", "data": {"tool": canonical, "status": "queued", "duration_ms": dur}}
                messages.append(ToolMessage(content=json.dumps({"queued_for_human_approval": True, "action": canonical, "summary": summary}), tool_call_id=tc_id))
                continue

            if llm_name not in canonical_by_llm_name:
                msg = f"Tool '{llm_name}' is not in the authorized catalog for domain '{agent_domain}'."
                denied_tools.append({"tool": canonical, "reason": msg})
                tool_traces.append({"tool_name": canonical, "status": "denied", "duration_ms": 0, "error_message": msg})
                yield {"event": "tool_end", "data": {"tool": canonical, "status": "denied", "duration_ms": 0}}
                messages.append(ToolMessage(content=json.dumps({"denied": True, "reason": msg}), tool_call_id=tc_id))
                continue

            try:
                out = await execute_tool(canonical, ctx)
                dur = int((time.perf_counter() - t0) * 1000)
                tool_outputs.append(out)
                tool_traces.append({"tool_name": canonical, "status": "succeeded", "duration_ms": dur, "output_summary": {"count": out.get("count", out.get("total_leads", 1))}})
                yield {"event": "tool_end", "data": {"tool": canonical, "status": "succeeded", "duration_ms": dur}}
                messages.append(ToolMessage(content=json.dumps(out, default=str), tool_call_id=tc_id))
            except DomainError as exc:
                dur = int((time.perf_counter() - t0) * 1000)
                denied_tools.append({"tool": canonical, "reason": exc.message})
                tool_traces.append({"tool_name": canonical, "status": "denied" if exc.status_code == 403 else "failed", "duration_ms": dur, "error_message": exc.message})
                yield {"event": "tool_end", "data": {"tool": canonical, "status": "denied", "duration_ms": dur}}
                messages.append(ToolMessage(content=json.dumps({"error": exc.message}), tool_call_id=tc_id))

        # Immediately notify client that tool data is ready and LLM synthesis has started
        yield {"event": "status", "data": {"message": "Analyzing live data & drafting answer..."}}

    if _is_blank_answer("".join(final_parts)):
        try:
            recovered = await _recover_visible_answer(llm, messages)
        except Exception:
            recovered = ""
        if recovered:
            final_parts = [recovered]
            yield {"event": "token", "data": {"text": recovered}}

    final_answer = "".join(final_parts).strip() or "No response generated by the model."
    yield {
        "event": "result",
        "data": {
            "answer": final_answer,
            "provider": provider,
            "model": model_name,
            "tool_outputs": tool_outputs,
            "denied_tools": denied_tools,
            "tool_traces": tool_traces,
            "proposal": proposals[0] if proposals else None,
            "proposals": proposals,
        },
    }
