from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from app.core.security import AuthContext
from app.core.supabase_client import supabase_client


async def execute_approved_proposal(ctx: AuthContext, proposal: dict[str, Any]) -> dict[str, Any]:
    """Turns an approved L2 proposal into a real draft business record. Never posts money or sends messages."""
    action = str(proposal.get("proposed_action") or "")
    payload = proposal.get("action_payload") or {}
    summary = str(payload.get("summary") or proposal.get("impact_summary") or action)[:180]
    rationale = str(payload.get("rationale") or "")[:400]

    if action == "sales.prepare_followup_draft":
        entity_id = payload.get("entity_id")
        entity_type = payload.get("entity_type") or "lead"
        if not entity_id:
            leads = await supabase_client.select(
                "leads",
                params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id", "order": "created_at.desc", "limit": "1"},
                access_token=ctx.access_token,
            )
            if not leads:
                return {"executed": False, "reason": "No lead available to attach the follow-up."}
            entity_id = leads[0]["id"]
            entity_type = "lead"
        row = await supabase_client.insert(
            "follow_ups",
            {
                "tenant_id": ctx.tenant_id,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "title": summary or "Approved AI follow-up",
                "channel": "task",
                "priority": "medium",
                "draft_message": rationale or summary,
                "owner_user_id": ctx.user_id,
                "due_at": (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(),
                "status": "pending",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
        return {"executed": True, "resource": "follow_ups", "id": row["id"]}

    if action == "procurement.prepare_requisition_draft":
        branches = await supabase_client.select(
            "branches",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id", "limit": "1"},
            access_token=ctx.access_token,
        )
        if not branches:
            return {"executed": False, "reason": "No branch configured."}
        row = await supabase_client.insert(
            "purchase_requisitions",
            {
                "tenant_id": ctx.tenant_id,
                "branch_id": branches[0]["id"],
                "requisition_number": f"AI-PR-{datetime.now(timezone.utc).strftime('%H%M%S')}",
                "requester_user_id": ctx.user_id,
                "reason": summary or "AI replenishment proposal",
                "estimated_total": "0",
                "status": "submitted",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
        return {"executed": True, "resource": "purchase_requisitions", "id": row["id"]}

    if action == "finance.prepare_payroll_journal_draft":
        periods = await supabase_client.select(
            "accounting_periods",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "status": "eq.open", "select": "id", "limit": "1"},
            access_token=ctx.access_token,
        )
        accounts = await supabase_client.select(
            "chart_of_accounts",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,code"},
            access_token=ctx.access_token,
        )
        by_code = {a["code"]: a["id"] for a in accounts}
        if not periods or "5200" not in by_code or "2300" not in by_code:
            return {"executed": False, "reason": "Open period or payroll accounts missing."}
        amount = float(payload.get("amount") or 0)
        if amount <= 0:
            return {"executed": False, "reason": "Payroll proposal has no amount to journal."}
        je = await supabase_client.insert(
            "journal_entries",
            {
                "tenant_id": ctx.tenant_id,
                "period_id": periods[0]["id"],
                "journal_number": f"AI-PAY-{datetime.now(timezone.utc).strftime('%H%M%S')}",
                "posting_date": datetime.now(timezone.utc).date().isoformat(),
                "description": summary or "AI payroll journal draft",
                "total_debit": str(amount),
                "total_credit": str(amount),
                "status": "draft",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
        await supabase_client.insert(
            "journal_lines",
            {"tenant_id": ctx.tenant_id, "journal_entry_id": je["id"], "line_no": 1, "account_id": by_code["5200"], "description": summary, "debit": str(amount), "credit": "0"},
            access_token=ctx.access_token,
        )
        await supabase_client.insert(
            "journal_lines",
            {"tenant_id": ctx.tenant_id, "journal_entry_id": je["id"], "line_no": 2, "account_id": by_code["2300"], "description": summary, "debit": "0", "credit": str(amount)},
            access_token=ctx.access_token,
        )
        return {"executed": True, "resource": "journal_entries", "id": je["id"]}

    if action == "sales.prepare_quotation_draft":
        return {
            "executed": True,
            "resource": "quotation_proposal",
            "note": "Quotation draft approved for sales to create from the proposal summary.",
            "summary": summary,
        }

    return {"executed": False, "reason": f"No executor registered for {action}."}
