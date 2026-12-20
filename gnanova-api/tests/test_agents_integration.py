from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from app.core.config import Settings
from app.core.errors import DomainError
from app.core.security import AuthContext
from app.main import app
from app.services.langgraph_agent import (
    _domain_allowed_tools,
    _extract_text_content,
    _system_prompt,
    build_chat_model,
    get_runtime_status,
    is_tool_allowed_by_policy,
    run_langgraph_agent,
)

client = TestClient(app)


class _ScriptedToolModel(BaseChatModel):
    """Minimal LangChain ChatModel stub solely to exercise the real LangGraph StateGraph loop."""

    responses: list[AIMessage]
    idx: int = 0

    @property
    def _llm_type(self) -> str:
        return "scripted-test"

    def bind_tools(self, tools: Any, **kwargs: Any) -> Any:
        return self

    def _generate(self, messages: list[BaseMessage], stop: Any = None, run_manager: Any = None, **kwargs: Any) -> ChatResult:
        msg = self.responses[min(self.idx, len(self.responses) - 1)]
        self.idx += 1
        return ChatResult(generations=[ChatGeneration(message=msg)])

    async def _agenerate(self, messages: list[BaseMessage], stop: Any = None, run_manager: Any = None, **kwargs: Any) -> ChatResult:
        return self._generate(messages, stop=stop, run_manager=run_manager, **kwargs)


def _fake_ctx() -> AuthContext:
    return AuthContext(
        user_id="00000000-0000-0000-0000-000000000010",
        email="owner@test.local",
        access_token="fake-jwt",
        tenant_id="11111111-1111-4111-8111-111111111111",
        is_owner=True,
        all_branches=True,
        permissions=frozenset({"agents.read", "sales.read", "finance.ar.read"}),
    )


def test_agent_endpoints_require_auth():
    assert client.get("/api/v1/agents").status_code == 401
    assert client.get("/api/v1/agents/runtime").status_code == 401
    assert client.get("/api/v1/agents/tools").status_code == 401
    assert client.get("/api/v1/agents/runs").status_code == 401
    assert client.get("/api/v1/agents/approvals").status_code == 401
    assert client.get("/api/v1/agents/recommendations").status_code == 401
    assert client.post("/api/v1/agents/query", json={"agent_domain": "sales", "prompt": "pipeline"}).status_code == 401


def test_policy_kill_switch_and_disabled_tool():
    ok, reason = is_tool_allowed_by_policy("sales.get_pipeline_summary", True, [])
    assert ok is False
    assert "kill switch" in (reason or "").lower()

    ok2, reason2 = is_tool_allowed_by_policy("sales.get_pipeline_summary", False, ["sales.get_pipeline_summary"])
    assert ok2 is False
    assert "disabled" in (reason2 or "").lower()

    ok3, _ = is_tool_allowed_by_policy("sales.get_pipeline_summary", False, [])
    assert ok3 is True


def test_missing_llm_key_fails_honestly_without_rule_fallback():
    empty_settings = Settings(_env_file=None, anthropic_api_key="", gemini_api_key="", google_api_key="", openai_api_key="", llm_base_url="")
    status = get_runtime_status(empty_settings)
    assert status["engine"] == "langgraph"
    assert status["configured"] is False
    assert status["rule_based_fallback"] is False
    with pytest.raises(DomainError) as exc_info:
        build_chat_model(empty_settings)
    assert exc_info.value.code == "LLM_NOT_CONFIGURED"
    assert exc_info.value.status_code == 503


@pytest.mark.asyncio
async def test_langgraph_react_loop_executes_read_and_l2_proposal_tools():
    stub = _ScriptedToolModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {"id": "tc-1", "name": "sales_get_pipeline_summary", "args": {}},
                    {
                        "id": "tc-2",
                        "name": "sales_prepare_quotation_draft",
                        "args": {"summary": "Quote for top qualified leads", "rationale": "4 active deals found"},
                    },
                ],
            ),
            AIMessage(content="Pipeline has 4 leads worth ₹250,000. Draft quotation queued for approval."),
        ]
    )

    mock_exec = AsyncMock(return_value={"tool": "sales.get_pipeline_summary", "total_leads": 4, "estimated_pipeline_value": "250000"})
    with patch("app.services.langgraph_agent.execute_tool", mock_exec):
        result = await run_langgraph_agent(
            prompt="Summarize my sales pipeline and prepare a quotation draft",
            agent_domain="sales",
            ctx=_fake_ctx(),
            kill_switch=False,
            max_autonomy="L2",
            disabled_tools=[],
            llm_override=stub,
        )

    mock_exec.assert_awaited_once()
    assert result["tool_outputs"][0]["total_leads"] == 4
    assert result["proposal"] is not None
    assert result["proposal"]["proposed_action"] == "sales.prepare_quotation_draft"
    assert "₹250,000" in result["answer"]


@pytest.mark.asyncio
async def test_langgraph_blocks_disabled_tool_via_policy():
    stub = _ScriptedToolModel(
        responses=[
            AIMessage(content="", tool_calls=[{"id": "tc-1", "name": "sales_get_pipeline_summary", "args": {}}]),
            AIMessage(content="That tool is disabled by workspace policy."),
        ]
    )
    mock_exec = AsyncMock()
    with patch("app.services.langgraph_agent.execute_tool", mock_exec):
        result = await run_langgraph_agent(
            prompt="Show pipeline",
            agent_domain="sales",
            ctx=_fake_ctx(),
            kill_switch=False,
            max_autonomy="L1",
            disabled_tools=["sales.get_pipeline_summary"],
            llm_override=stub,
        )

    mock_exec.assert_not_awaited()
    assert len(result["denied_tools"]) == 1
    assert "disabled" in result["denied_tools"][0]["reason"].lower()


def test_extract_text_content_reads_object_blocks_and_skips_thinking():
    class TextBlock:
        type = "text"
        text = "15 overdue follow-ups need attention."

    class ThinkingBlock:
        type = "thinking"
        text = "internal reasoning"

    extracted = _extract_text_content(
        [
            ThinkingBlock(),
            {"type": "thinking", "thinking": "hidden"},
            TextBlock(),
        ]
    )
    assert extracted == "15 overdue follow-ups need attention."


@pytest.mark.asyncio
async def test_langgraph_recovers_when_model_returns_no_visible_answer():
    stub = _ScriptedToolModel(
        responses=[
            AIMessage(content="", tool_calls=[{"id": "tc-1", "name": "sales_find_overdue_followups", "args": {}}]),
            AIMessage(content=[{"type": "thinking", "thinking": "Need to summarize the follow-ups."}]),
            AIMessage(content="15 overdue follow-ups are pending. No customer names were returned."),
        ]
    )
    mock_exec = AsyncMock(return_value={"tool": "sales.find_overdue_followups", "count": 15, "records": []})
    with patch("app.services.langgraph_agent.execute_tool", mock_exec):
        result = await run_langgraph_agent(
            prompt="Show overdue follow-ups",
            agent_domain="sales",
            ctx=_fake_ctx(),
            kill_switch=False,
            max_autonomy="L1",
            disabled_tools=[],
            llm_override=stub,
        )

    mock_exec.assert_awaited_once()
    assert result["tool_outputs"][0]["count"] == 15
    assert "15 overdue follow-ups" in result["answer"]
    assert result["answer"] != "No response generated by the model."


def test_blueprint_agent_domains_have_tools_proposals_and_prompts():
    # Collections: own worklist tool + shared AR summary + reminder proposal
    read_specs, proposals = _domain_allowed_tools("collections", "L2")
    names = {t.name for t in read_specs}
    assert "collections.get_overdue_worklist" in names
    assert "collections.get_customer_receipts_summary" in names
    assert "finance.get_ar_summary" in names
    assert any(p["canonical"] == "collections.prepare_reminder_draft" for p in proposals)

    # CFO: finance tools only, no collections worklist leakage
    read_specs, proposals = _domain_allowed_tools("finance", "L2")
    names = {t.name for t in read_specs}
    assert "finance.get_ap_summary" in names
    assert "finance.get_cash_summary" in names
    assert "finance.get_profit_loss_summary" in names
    assert "collections.get_overdue_worklist" not in names
    assert any(p["canonical"] == "finance.prepare_management_pack_draft" for p in proposals)
    assert "Chief Financial Officer" in _system_prompt("finance", "L2")

    # Procurement: requisition proposal now belongs to the procurement domain
    read_specs, proposals = _domain_allowed_tools("procurement", "L2")
    names = {t.name for t in read_specs}
    assert "procurement.get_open_prs" in names
    assert "procurement.get_three_way_match_exceptions" in names
    assert any(p["canonical"] == "procurement.prepare_requisition_draft" for p in proposals)

    # Inventory: ageing + replenishment proposal
    read_specs, proposals = _domain_allowed_tools("inventory", "L2")
    names = {t.name for t in read_specs}
    assert "inventory.get_stock_ageing" in names
    assert "inventory.get_adjustments_and_counts" in names
    assert any(p["canonical"] == "inventory.prepare_replenishment_draft" for p in proposals)

    # Documents: metadata + extraction queue, prompt must honestly state raw OCR is not enabled unless extracted
    read_specs, proposals = _domain_allowed_tools("documents", "L2")
    names = {t.name for t in read_specs}
    assert "documents.list_documents" in names
    assert "documents.get_document_status_summary" in names
    assert "documents.get_extraction_queue" in names
    assert any(p["canonical"] == "documents.prepare_exception_report_draft" for p in proposals)
    assert "OCR" in _system_prompt("documents", "L2")
    assert "NOT enabled" in _system_prompt("documents", "L2")

    # Orchestrator still sees every domain
    read_specs, proposals = _domain_allowed_tools("orchestrator", "L2")
    domains = {t.domain for t in read_specs}
    assert {"sales", "hr", "finance", "procurement", "inventory", "collections", "documents"} <= domains
    assert len(proposals) >= 8


def test_agent_query_payload_accepts_blueprint_domains():
    from app.api.agents import AgentQueryPayload

    for domain in ("finance", "procurement", "inventory", "collections", "documents"):
        payload = AgentQueryPayload(
            agent_domain=domain,
            prompt="show me the summary please",
            history=[{"role": "user", "content": "hi"}, {"role": "assistant", "content": "hello"}],
        )
        assert payload.agent_domain == domain
        assert len(payload.history) == 2


def test_l0_autonomy_allows_l0_reads_and_blocks_l1_and_proposals():
    read_specs, proposals = _domain_allowed_tools("inventory", "L0")
    names = {t.name for t in read_specs}
    assert "inventory.check_available_stock" in names
    assert "inventory.get_low_stock_replenishment" not in names  # L1 excluded
    assert proposals == []  # L2 excluded

    ok, reason = is_tool_allowed_by_policy(
        "inventory.check_available_stock",
        kill_switch_enabled=False,
        disabled_tools=[],
        allowed_tools=["sales.get_pipeline_summary"],
    )
    assert ok is False
    assert "allowed_tools" in (reason or "")


@pytest.mark.asyncio
async def test_langgraph_passes_history_search_args_and_multiple_proposals():
    seen_messages: list[list[BaseMessage]] = []

    class _CapturingModel(_ScriptedToolModel):
        async def _agenerate(self, messages: list[BaseMessage], stop: Any = None, run_manager: Any = None, **kwargs: Any) -> ChatResult:
            seen_messages.append(messages)
            return self._generate(messages, stop=stop, run_manager=run_manager, **kwargs)

    stub = _CapturingModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {"id": "tc-1", "name": "sales_get_customer_summary", "args": {"search": "Aster", "limit": 10}},
                    {"id": "tc-2", "name": "sales_prepare_quotation_draft", "args": {"summary": "Quote for Aster", "rationale": "Active customer", "target_ref": "Aster", "amount": 50000}},
                    {"id": "tc-3", "name": "sales_prepare_followup_draft", "args": {"summary": "Call Aster", "rationale": "Confirm order", "target_ref": "Aster"}},
                ],
            ),
            AIMessage(content="Queued both quotation and follow-up drafts for Aster."),
        ]
    )

    mock_exec = AsyncMock(return_value={"tool": "sales.get_customer_summary", "count": 1, "records": [{"name": "Aster Trading"}]})
    with patch("app.services.langgraph_agent.execute_tool", mock_exec):
        result = await run_langgraph_agent(
            prompt="Draft quote and follow-up for Aster",
            agent_domain="sales",
            ctx=_fake_ctx(),
            kill_switch=False,
            max_autonomy="L2",
            disabled_tools=[],
            history=[
                {"role": "user", "content": "Check Aster Trading"},
                {"role": "assistant", "content": "Aster Trading is active."},
            ],
            llm_override=stub,
        )

    assert mock_exec.await_args.kwargs["args"] == {"search": "Aster", "limit": 10}
    assert len(result["proposals"]) == 2
    assert result["proposals"][0]["action_payload"]["amount"] == 50000
    # History messages injected between SystemMessage and final HumanMessage
    assert len(seen_messages[0]) >= 4


@pytest.mark.asyncio
async def test_low_stock_tool_checks_open_pos_demand_and_vendor_lead_time():
    from app.services.agent_tools import execute_tool

    ctx = AuthContext(
        user_id="00000000-0000-0000-0000-000000000010",
        email="inv@test.local",
        access_token="fake-jwt",
        tenant_id="11111111-1111-4111-8111-111111111111",
        is_owner=False,
        all_branches=True,
        permissions=frozenset({"inventory.read"}),
    )

    async def fake_select(table: str, **kwargs: Any):
        if table == "products":
            return [{"id": "p1", "sku": "SKU-001", "name": "Copper Pipe", "base_uom_id": "u1", "standard_cost": "100", "reorder_level": "20", "reorder_qty": "30", "status": "active"}]
        if table == "stock_balances":
            return [{"product_id": "p1", "warehouse_id": "w1", "on_hand_qty": "15", "available_qty": "10", "reserved_qty": "5"}]
        if table == "purchase_orders":
            return [{"id": "po1", "po_number": "PO-1", "vendor_id": "v1", "expected_delivery_date": "2026-12-30", "status": "approved"}]
        if table == "purchase_order_items":
            return [{"purchase_order_id": "po1", "product_id": "p1", "ordered_qty": "25", "received_qty": "0"}]
        if table == "vendors":
            return [{"id": "v1", "name": "Metro Metals", "lead_time_days": 5}]
        if table == "stock_movements":
            return [{"product_id": "p1", "movement_type": "sale", "quantity_delta": "-60"}]
        return []

    with patch("app.services.agent_tools.supabase_client.select", side_effect=fake_select):
        out = await execute_tool("inventory.get_low_stock_replenishment", ctx)

    assert out["count"] == 1
    sku = out["low_stock_skus"][0]
    assert sku["on_order_qty"] == "25"
    assert sku["net_position"] == "35"
    assert sku["recent_30d_demand"] == "60"
    assert sku["preferred_vendor"] == "Metro Metals"
    assert sku["lead_time_days"] == 5


def test_new_agent_governance_endpoints_require_auth():
    assert client.post("/api/v1/agents/emergency-stop", json={"enabled": True}).status_code == 401
    assert client.get("/api/v1/agents/runs/00000000-0000-0000-0000-000000000001").status_code == 401
    assert client.post("/api/v1/agents/runs/00000000-0000-0000-0000-000000000001/retry").status_code == 401
    assert client.post("/api/v1/agents/trigger-event", json={"event_type": "stock.below_reorder_point"}).status_code == 401


@pytest.mark.asyncio
async def test_supabase_client_missing_config_raises_clean_domain_error():
    from app.core.supabase_client import SupabaseRestClient

    bad_client = SupabaseRestClient()
    bad_client.settings = Settings(_env_file=None, supabase_url="", supabase_anon_key="")
    with pytest.raises(DomainError) as exc_info:
        await bad_client.select("tenants")
    assert exc_info.value.code == "SUPABASE_NOT_CONFIGURED"
    assert exc_info.value.status_code == 503


def test_new_automation_document_and_party_endpoints_require_auth():
    assert client.post("/api/v1/agents/runs/00000000-0000-0000-0000-000000000001/cancel").status_code == 401
    assert client.get("/api/v1/agents/automation/status").status_code == 401
    assert client.post("/api/v1/agents/automation/run-outbox").status_code == 401
    assert client.get("/api/v1/documents/extraction-queue").status_code == 401
    assert client.post("/api/v1/documents/00000000-0000-0000-0000-000000000001/extract").status_code == 401
    assert client.patch("/api/v1/master/customers/00000000-0000-0000-0000-000000000001", json={"name": "Test"}).status_code == 401
    assert client.post("/api/v1/master/vendors/00000000-0000-0000-0000-000000000001/archive").status_code == 401
    assert client.get("/api/v1/procurement/rfqs").status_code == 401
    assert client.post("/api/v1/procurement/rfqs", json={"vendor_id": "v1", "vendor_quote_ref": "VQ-1", "total_amount": 100}).status_code == 401
    assert client.post("/api/v1/sales/leads/00000000-0000-0000-0000-000000000001/convert").status_code == 401
    assert client.post("/api/v1/sales/orders/00000000-0000-0000-0000-000000000001/cancel").status_code == 401
    assert client.get("/api/v1/workflows").status_code == 401
    assert client.post("/api/v1/approvals/00000000-0000-0000-0000-000000000001/delegate", json={"delegate_to_user_id": "u2"}).status_code == 401


@pytest.mark.asyncio
async def test_document_extractor_parses_json_and_flags_po_mismatch():
    from app.services.document_extractor import extract_document_fields

    stub = _ScriptedToolModel(
        responses=[
            AIMessage(
                content='```json\n{"document_category":"invoice","vendor_name":"Unknown Vendor","document_number":"INV-99","po_number":"PO-101","total_amount":15000,"confidence_score":0.88,"missing_fields":[]}\n```'
            )
        ]
    )

    async def fake_select(table: str, **kwargs: Any):
        if table == "documents":
            return [{"id": "doc-1", "bucket_name": "business-documents", "title": "inv.pdf", "current_version_id": "ver-1"}]
        if table == "document_versions":
            return [{"id": "ver-1", "original_filename": "inv.pdf", "mime_type": "text/plain", "storage_key": "t1/inv.pdf"}]
        if table == "vendors":
            return [{"id": "v1", "name": "Metro Metals"}]
        if table == "purchase_orders":
            return [{"id": "po1", "po_number": "PO-101", "total_amount": "10000"}]
        return []

    inserted: list[dict[str, Any]] = []

    async def fake_insert(table: str, payload: dict[str, Any], **kwargs: Any):
        inserted.append({"table": table, "payload": payload})
        return {"id": "job-1", **payload}

    with (
        patch("app.services.document_extractor.supabase_client.select", side_effect=fake_select),
        patch("app.services.document_extractor.supabase_client.insert", side_effect=fake_insert),
        patch("app.services.document_extractor.write_audit_log", AsyncMock(return_value=True)),
    ):
        job = await extract_document_fields(
            ctx=_fake_ctx(),
            document_id="doc-1",
            inline_text="Invoice INV-99 against PO-101 for 15000",
            llm_override=stub,
        )

    assert job["review_status"] == "pending_review"
    codes = {e["code"] for e in job["exceptions"]}
    assert "VENDOR_NOT_FOUND" in codes
    assert "PO_AMOUNT_MISMATCH" in codes
    assert inserted[0]["table"] == "document_extraction_jobs"


def test_automation_status_reports_no_n8n_required():
    from app.services.automation_engine import get_automation_status

    status = get_automation_status()
    assert status["engine"] == "in_process_asyncio"
    assert status["n8n_required"] is False


def test_role_based_ai_agent_access_matrix():
    from app.api.agents import _is_agent_domain_allowed, _require_agent_access
    from app.core.rbac_seed import ROLE_PERMISSION_KEYS

    def ctx_for(role_code: str) -> AuthContext:
        perms = ROLE_PERMISSION_KEYS[role_code]
        return AuthContext(
            user_id="00000000-0000-0000-0000-000000000099",
            email=f"{role_code}@test.local",
            access_token="tok",
            tenant_id="11111111-1111-4111-8111-111111111111",
            is_owner=(role_code == "owner"),
            all_branches=True,
            permissions=set(perms or set()),
        )

    all_domains = ("orchestrator", "sales", "finance", "collections", "procurement", "inventory", "hr", "documents")

    # Sales Manager -> ONLY sales
    sales_allowed = {d for d in all_domains if _is_agent_domain_allowed(ctx_for("sales_manager"), d)}
    assert sales_allowed == {"sales"}

    # Procurement Manager -> ONLY procurement
    proc_allowed = {d for d in all_domains if _is_agent_domain_allowed(ctx_for("procurement_manager"), d)}
    assert proc_allowed == {"procurement"}

    # Warehouse Manager -> ONLY inventory
    wh_allowed = {d for d in all_domains if _is_agent_domain_allowed(ctx_for("warehouse_manager"), d)}
    assert wh_allowed == {"inventory"}

    # Finance Manager -> ONLY finance (CFO) & collections
    fin_allowed = {d for d in all_domains if _is_agent_domain_allowed(ctx_for("finance_manager"), d)}
    assert fin_allowed == {"finance", "collections"}

    # HR Manager -> ONLY hr
    hr_allowed = {d for d in all_domains if _is_agent_domain_allowed(ctx_for("hr_manager"), d)}
    assert hr_allowed == {"hr"}

    # Approver -> NO domain chat agents (review queue only)
    apr_allowed = {d for d in all_domains if _is_agent_domain_allowed(ctx_for("approver"), d)}
    assert apr_allowed == set()

    # Owner -> ALL agents
    owner_allowed = {d for d in all_domains if _is_agent_domain_allowed(ctx_for("owner"), d)}
    assert owner_allowed == set(all_domains)

    # Legacy placeholder allowlist entries (not in TOOL_CATALOG) do not strip tools
    legacy_reads, legacy_props = _domain_allowed_tools("orchestrator", "L2", allowed_tools=["orchestrator.route_intent"])
    assert len(legacy_reads) >= 20
    assert len(legacy_props) >= 8

    # _require_agent_access blocks unauthorized domain with 403
    with pytest.raises(DomainError) as exc_info:
        _require_agent_access(ctx_for("salesperson"), "finance")
    assert exc_info.value.code == "AGENT_ACCESS_DENIED"
    assert exc_info.value.status_code == 403
