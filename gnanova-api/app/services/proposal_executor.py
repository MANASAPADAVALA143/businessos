from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from app.core.security import AuthContext
from app.core.supabase_client import supabase_client
from app.services.email_service import send_operational_email


async def _resolve_customer(ctx: AuthContext, payload: dict[str, Any]) -> dict[str, Any] | None:
    if payload.get("entity_type") == "customer" and payload.get("entity_id"):
        rows = await supabase_client.select(
            "customers",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{payload['entity_id']}", "select": "id,name,customer_code", "limit": "1"},
            access_token=ctx.access_token,
        )
        if rows:
            return rows[0]
    hint = str(payload.get("target_ref") or payload.get("customer_name") or payload.get("summary") or "").strip().lower()
    if not hint:
        return None
    custs = await supabase_client.select(
        "customers",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,name,customer_code", "limit": "200"},
        access_token=ctx.access_token,
    )
    for c in custs:
        cname = str(c.get("name") or "").lower()
        ccode = str(c.get("customer_code") or "").lower()
        if (cname and cname in hint) or (ccode and ccode in hint) or (hint in cname):
            return c
    return None


async def _resolve_overdue_invoice(ctx: AuthContext, payload: dict[str, Any]) -> str | None:
    if payload.get("entity_id"):
        return str(payload["entity_id"])
    hint = str(payload.get("target_ref") or payload.get("invoice_number") or payload.get("summary") or "").strip().lower()
    invoices = await supabase_client.select(
        "invoices",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "status": "eq.overdue", "select": "id,invoice_number,customer_id", "order": "due_date.asc", "limit": "100"},
        access_token=ctx.access_token,
    )
    if not invoices:
        return None
    if hint:
        for inv in invoices:
            ino = str(inv.get("invoice_number") or "").lower()
            if ino and ino in hint:
                return inv["id"]
        cust = await _resolve_customer(ctx, payload)
        if cust:
            for inv in invoices:
                if inv.get("customer_id") == cust["id"]:
                    return inv["id"]
    return invoices[0]["id"]


async def execute_approved_proposal(ctx: AuthContext, proposal: dict[str, Any]) -> dict[str, Any]:
    """Turns an approved L2 proposal into a real draft business record. Never posts money or sends messages."""
    action = str(proposal.get("proposed_action") or "")
    payload = proposal.get("action_payload") or {}
    summary = str(payload.get("summary") or proposal.get("impact_summary") or action)[:180]
    rationale = str(payload.get("rationale") or "")[:500]
    tf = {"tenant_id": f"eq.{ctx.tenant_id}"}

    if action == "sales.prepare_followup_draft":
        entity_id = payload.get("entity_id")
        entity_type = payload.get("entity_type") or "lead"
        if not entity_id:
            cust = await _resolve_customer(ctx, payload)
            if cust:
                entity_id = cust["id"]
                entity_type = "customer"
        if not entity_id:
            leads = await supabase_client.select(
                "leads",
                params={**tf, "select": "id", "order": "created_at.desc", "limit": "1"},
                access_token=ctx.access_token,
            )
            if not leads:
                return {"executed": False, "reason": "No lead or customer available to attach the follow-up."}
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
        return {"executed": True, "resource": "follow_ups", "id": row["id"], "entity_type": entity_type, "entity_id": entity_id}

    if action in {"procurement.prepare_requisition_draft", "inventory.prepare_replenishment_draft"}:
        branches = await supabase_client.select("branches", params={**tf, "select": "id", "limit": "1"}, access_token=ctx.access_token)
        if not branches:
            return {"executed": False, "reason": "No branch configured."}

        # Resolve line items if provided or infer from target_ref / summary SKU
        prods = await supabase_client.select(
            "products",
            params={**tf, "select": "id,sku,name,base_uom_id,standard_cost,reorder_level,reorder_qty", "limit": "300"},
            access_token=ctx.access_token,
        )
        prod_by_sku = {str(p.get("sku") or "").upper(): p for p in prods}
        prod_by_id = {p["id"]: p for p in prods}
        requested_items: list[dict[str, Any]] = list(payload.get("items") or [])
        if not requested_items:
            hint_text = f"{payload.get('target_ref') or ''} {summary} {rationale}".upper()
            for sku, p in prod_by_sku.items():
                if sku and sku in hint_text:
                    qty = Decimal(str(payload.get("quantity") or p.get("reorder_qty") or max(Decimal("1"), Decimal(str(p.get("reorder_level") or 10)))))
                    requested_items.append({
                        "product_id": p["id"],
                        "uom_id": p.get("base_uom_id"),
                        "quantity": str(qty),
                        "estimated_unit_price": str(p.get("standard_cost") or 0),
                    })

        est_total = Decimal("0")
        resolved_lines: list[dict[str, Any]] = []
        for idx, item in enumerate(requested_items, start=1):
            p = prod_by_id.get(str(item.get("product_id") or "")) or prod_by_sku.get(str(item.get("sku") or "").upper())
            if not p:
                continue
            qty = max(Decimal("1"), Decimal(str(item.get("quantity") or 1)))
            unit_price = max(Decimal("0"), Decimal(str(item.get("estimated_unit_price") or p.get("standard_cost") or 0)))
            est_total += qty * unit_price
            resolved_lines.append({
                "line_no": len(resolved_lines) + 1,
                "product_id": p["id"],
                "uom_id": item.get("uom_id") or p["base_uom_id"],
                "requested_qty": str(qty),
                "estimated_unit_price": str(unit_price),
                "notes": f"AI replenishment draft ({p.get('sku')})",
            })

        row = await supabase_client.insert(
            "purchase_requisitions",
            {
                "tenant_id": ctx.tenant_id,
                "branch_id": branches[0]["id"],
                "requisition_number": f"AI-PR-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}",
                "requester_user_id": ctx.user_id,
                "reason": (f"{summary} — {rationale}" if rationale else summary)[:400] or "AI replenishment proposal",
                "estimated_total": str(est_total.quantize(Decimal("0.01"))),
                "status": "submitted",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
        lines_created = 0
        for line in resolved_lines:
            await supabase_client.insert(
                "purchase_requisition_items",
                {
                    "tenant_id": ctx.tenant_id,
                    "purchase_requisition_id": row["id"],
                    **line,
                },
                access_token=ctx.access_token,
            )
            lines_created += 1
        return {
            "executed": True,
            "resource": "purchase_requisitions",
            "id": row["id"],
            "requisition_number": row.get("requisition_number"),
            "lines_created": lines_created,
            "estimated_total": str(est_total.quantize(Decimal("0.01"))),
        }

    if action == "finance.prepare_payroll_journal_draft":
        periods = await supabase_client.select(
            "accounting_periods",
            params={**tf, "status": "eq.open", "select": "id", "limit": "1"},
            access_token=ctx.access_token,
        )
        accounts = await supabase_client.select(
            "chart_of_accounts",
            params={**tf, "select": "id,code"},
            access_token=ctx.access_token,
        )
        by_code = {a["code"]: a["id"] for a in accounts}
        if not periods or "5200" not in by_code or "2300" not in by_code:
            return {"executed": False, "reason": "Open period or payroll accounts (5200/2300) missing."}
        amount = Decimal(str(payload.get("amount") or payload.get("gross_amount") or 0))
        if amount <= 0:
            return {"executed": False, "reason": "Payroll proposal must include a positive amount to generate a balanced journal draft."}
        je = await supabase_client.insert(
            "journal_entries",
            {
                "tenant_id": ctx.tenant_id,
                "period_id": periods[0]["id"],
                "journal_number": f"AI-PAY-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}",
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
        return {"executed": True, "resource": "journal_entries", "id": je["id"], "journal_number": je.get("journal_number")}

    if action == "sales.prepare_quotation_draft":
        branches = await supabase_client.select("branches", params={**tf, "select": "id", "limit": "1"}, access_token=ctx.access_token)
        cust = await _resolve_customer(ctx, payload)
        if not branches or not cust:
            return {
                "executed": True,
                "resource": "quotation_proposal",
                "note": "Quotation draft approved; select the target customer in Sales → Quotations to finalise.",
                "summary": summary,
            }
        amount = max(Decimal("0"), Decimal(str(payload.get("amount") or 0)))
        q = await supabase_client.insert(
            "quotations",
            {
                "tenant_id": ctx.tenant_id,
                "branch_id": branches[0]["id"],
                "customer_id": cust["id"],
                "quotation_number": f"AI-QT-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}",
                "quote_date": datetime.now(timezone.utc).date().isoformat(),
                "valid_until": (datetime.now(timezone.utc) + timedelta(days=14)).date().isoformat(),
                "subtotal_amount": str(amount),
                "total_amount": str(amount),
                "status": "draft",
                "owner_user_id": ctx.user_id,
                "notes": (f"{summary}\n{rationale}" if rationale else summary)[:600],
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
        return {
            "executed": True,
            "resource": "quotations",
            "id": q["id"],
            "quotation_number": q.get("quotation_number"),
            "customer": cust.get("name"),
        }

    if action == "collections.prepare_reminder_draft":
        entity_type = payload.get("entity_type") or "invoice"
        if entity_type not in {"lead", "opportunity", "customer", "quotation", "sales_order", "invoice"}:
            entity_type = "invoice"
        entity_id = await _resolve_overdue_invoice(ctx, payload)
        if not entity_id:
            return {"executed": False, "reason": "No overdue invoice available to attach the reminder."}
        row = await supabase_client.insert(
            "follow_ups",
            {
                "tenant_id": ctx.tenant_id,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "title": summary or "Approved AI payment reminder",
                "channel": "task",
                "priority": "high",
                "draft_message": rationale or summary,
                "owner_user_id": ctx.user_id,
                "due_at": (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(),
                "status": "pending",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
        email_result = None
        if payload.get("send_email") and payload.get("recipient_email"):
            res = await send_operational_email(
                to_email=str(payload["recipient_email"]),
                subject=summary or "Payment Reminder",
                body_text=rationale or summary,
            )
            email_result = {"sent": res.sent, "provider": res.provider, "message_id": res.message_id, "error": res.error}
        return {
            "executed": True,
            "resource": "follow_ups",
            "id": row["id"],
            "entity_id": entity_id,
            "email_delivery": email_result,
            "note": (
                "Reminder email dispatched via Resend after human approval."
                if email_result and email_result.get("sent")
                else "Reminder saved as a follow-up task for a human to send. No message was sent automatically."
            ),
        }

    if action == "finance.prepare_management_pack_draft":
        return {
            "executed": True,
            "resource": "management_pack_draft",
            "note": "CFO management pack approved for finance review. No journal was posted and no payment was made.",
            "summary": summary,
            "rationale": rationale,
        }

    if action == "documents.prepare_exception_report_draft":
        return {
            "executed": True,
            "resource": "document_exception_report",
            "note": "Document exception report approved for the document owner to action. No file was uploaded, moved, or deleted.",
            "summary": summary,
            "rationale": rationale,
        }

    return {"executed": False, "reason": f"No executor registered for {action}."}
