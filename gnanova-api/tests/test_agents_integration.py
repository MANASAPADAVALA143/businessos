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
    _extract_text_content,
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
