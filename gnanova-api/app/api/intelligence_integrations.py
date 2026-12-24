from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.errors import DomainError
from app.core.idempotency import check_idempotency, store_idempotency
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client

router = APIRouter(tags=["Sales Intelligence, Marketing Attribution, Follow-ups, Integrations & Reports"])


# ---------------------------------------------------------------------------
# Pure calculation helpers (unit-testable)
# ---------------------------------------------------------------------------
def compute_campaign_roi(spend: Decimal | None, revenue: Decimal) -> Decimal | None:
    """Returns ROI percentage ONLY when reliable campaign spend (> 0) exists; otherwise None."""
    if spend is None or spend <= 0:
        return None
    return (((revenue - spend) / spend) * Decimal("100")).quantize(Decimal("0.1"))


def bucket_ageing(items: list[dict[str, Any]], today: date | None = None) -> dict[str, str]:
    ref = today or date.today()
    buckets = {"current": Decimal("0"), "1_30": Decimal("0"), "31_60": Decimal("0"), "61_90": Decimal("0"), "90_plus": Decimal("0")}
    for r in items:
        amt = Decimal(str(r.get("outstanding_amount", 0) or 0))
        if amt <= 0:
            continue
        due_raw = str(r.get("due_date") or "")[:10]
        try:
            due = date.fromisoformat(due_raw)
            days_past = (ref - due).days
        except ValueError:
            days_past = 0
        if days_past <= 0:
            buckets["current"] += amt
        elif days_past <= 30:
            buckets["1_30"] += amt
        elif days_past <= 60:
            buckets["31_60"] += amt
        elif days_past <= 90:
            buckets["61_90"] += amt
        else:
            buckets["90_plus"] += amt
    return {k: str(v.quantize(Decimal("0.01"))) for k, v in buckets.items()}


# ---------------------------------------------------------------------------
# Customer & Revenue Intelligence
# ---------------------------------------------------------------------------
@router.get("/sales/intelligence/customers")
async def customer_intelligence(ctx: AuthContext = Depends(require_permission("sales.read"))) -> dict:
    tf = {"tenant_id": f"eq.{ctx.tenant_id}"}
    tok = ctx.access_token
    customers = await supabase_client.select("customers", params={**tf, "select": "id,customer_code,name,credit_limit,status"}, access_token=tok)
    invoices = await supabase_client.select("invoices", params={**tf, "select": "id,customer_id,invoice_date,due_date,total_amount,paid_amount,status"}, access_token=tok)
    orders = await supabase_client.select("sales_orders", params={**tf, "select": "id,customer_id,total_amount,created_at,status"}, access_token=tok)
    ar_rows = await supabase_client.select("accounts_receivable", params={**tf, "select": "customer_id,outstanding_amount,due_date,status"}, access_token=tok)

    today = date.today()
    stats: dict[str, dict[str, Any]] = {
        c["id"]: {
            "customer_id": c["id"],
            "customer_code": c.get("customer_code", ""),
            "name": c.get("name", ""),
            "total_revenue": Decimal("0"),
            "order_count": 0,
            "invoice_count": 0,
            "overdue_balance": Decimal("0"),
            "outstanding_balance": Decimal("0"),
            "last_purchase_date": None,
            "inactive_90d": True,
        }
        for c in customers
    }

    for o in orders:
        cid = o.get("customer_id")
        if cid in stats:
            stats[cid]["order_count"] += 1
            dt = str(o.get("created_at") or "")[:10]
            if dt and (not stats[cid]["last_purchase_date"] or dt > stats[cid]["last_purchase_date"]):
                stats[cid]["last_purchase_date"] = dt

    for i in invoices:
        cid = i.get("customer_id")
        if cid in stats:
            stats[cid]["invoice_count"] += 1
            stats[cid]["total_revenue"] += Decimal(str(i.get("total_amount") or 0))
            dt = str(i.get("invoice_date") or "")[:10]
            if dt and (not stats[cid]["last_purchase_date"] or dt > stats[cid]["last_purchase_date"]):
                stats[cid]["last_purchase_date"] = dt

    for a in ar_rows:
        cid = a.get("customer_id")
        if cid in stats:
            out = Decimal(str(a.get("outstanding_amount") or 0))
            stats[cid]["outstanding_balance"] += out
            due_str = str(a.get("due_date") or "")[:10]
            try:
                if out > 0 and date.fromisoformat(due_str) < today:
                    stats[cid]["overdue_balance"] += out
            except ValueError:
                pass

    ranked = []
    for s in stats.values():
        last_dt = s["last_purchase_date"]
        inactive = True
        if last_dt:
            try:
                inactive = (today - date.fromisoformat(last_dt)).days >= 90
            except ValueError:
                inactive = True
        ranked.append({
            "customer_id": s["customer_id"],
            "customer_code": s["customer_code"],
            "name": s["name"],
            "total_revenue": str(s["total_revenue"].quantize(Decimal("0.01"))),
            "order_count": s["order_count"],
            "invoice_count": s["invoice_count"],
            "outstanding_balance": str(s["outstanding_balance"].quantize(Decimal("0.01"))),
            "overdue_balance": str(s["overdue_balance"].quantize(Decimal("0.01"))),
            "last_purchase_date": last_dt,
            "inactive_90d": inactive,
        })

    ranked.sort(key=lambda x: Decimal(x["total_revenue"]), reverse=True)
    return {
        "top_customers": ranked[:10],
        "overdue_customers": [c for c in ranked if Decimal(c["overdue_balance"]) > 0],
        "inactive_90d_customers": [c for c in ranked if c["inactive_90d"] and c["invoice_count"] > 0],
        "total_customers": len(ranked),
    }


# ---------------------------------------------------------------------------
# Marketing Campaign Attribution
# ---------------------------------------------------------------------------
class CreateLeadSourcePayload(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=120)
    channel: str | None = None
    campaign_code: str | None = None
    campaign_spend: Decimal | None = Field(default=None, ge=0)


@router.post("/sales/lead-sources", status_code=201)
async def create_lead_source(payload: CreateLeadSourcePayload, ctx: AuthContext = Depends(require_permission("sales.write"))) -> dict:
    row = await supabase_client.insert(
        "lead_sources",
        {
            "tenant_id": ctx.tenant_id,
            "code": payload.code.strip().upper(),
            "name": payload.name.strip(),
            "channel": payload.channel,
            "campaign_code": payload.campaign_code,
            "campaign_spend": str(payload.campaign_spend) if payload.campaign_spend is not None else None,
            "created_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    return row


@router.get("/sales/intelligence/campaigns")
async def campaign_attribution(ctx: AuthContext = Depends(require_permission("sales.read"))) -> dict:
    tf = {"tenant_id": f"eq.{ctx.tenant_id}"}
    tok = ctx.access_token
    sources = await supabase_client.select("lead_sources", params={**tf, "select": "*"}, access_token=tok)
    leads = await supabase_client.select("leads", params={**tf, "select": "id,source_id,status,estimated_value"}, access_token=tok)

    agg: dict[str, dict[str, Any]] = {
        s["id"]: {
            "source_id": s["id"],
            "code": s.get("code", ""),
            "name": s.get("name", ""),
            "channel": s.get("channel") or "Direct",
            "campaign_code": s.get("campaign_code"),
            "campaign_spend": Decimal(str(s["campaign_spend"])) if s.get("campaign_spend") is not None else None,
            "lead_count": 0,
            "qualified_count": 0,
            "won_count": 0,
            "attributed_value": Decimal("0"),
        }
        for s in sources
    }
    for l in leads:
        sid = l.get("source_id")
        if sid in agg:
            agg[sid]["lead_count"] += 1
            st = l.get("status", "")
            if st in {"qualified", "converted"}:
                agg[sid]["qualified_count"] += 1
            if st == "converted":
                agg[sid]["won_count"] += 1
                agg[sid]["attributed_value"] += Decimal(str(l.get("estimated_value") or 0))

    items = []
    for a in agg.values():
        roi = compute_campaign_roi(a["campaign_spend"], a["attributed_value"])
        items.append({
            "source_id": a["source_id"],
            "code": a["code"],
            "name": a["name"],
            "channel": a["channel"],
            "campaign_code": a["campaign_code"],
            "campaign_spend": str(a["campaign_spend"]) if a["campaign_spend"] is not None else None,
            "lead_count": a["lead_count"],
            "qualified_count": a["qualified_count"],
            "won_count": a["won_count"],
            "attributed_value": str(a["attributed_value"].quantize(Decimal("0.01"))),
            "roi_pct": str(roi) if roi is not None else None,
            "roi_note": "Calculated from recorded spend" if roi is not None else "Spend not recorded — ROI omitted",
        })
    return {"items": items, "count": len(items)}


# ---------------------------------------------------------------------------
# Sales Follow-Ups & Draft Messages (never auto-sends external comms)
# ---------------------------------------------------------------------------
class CreateFollowUpPayload(BaseModel):
    entity_type: str = "lead"
    entity_id: str
    title: str = Field(min_length=2, max_length=200)
    channel: Literal["call", "email", "whatsapp", "meeting", "task"] = "email"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    due_at: str
    draft_message: str | None = None


@router.get("/sales/follow-ups")
async def list_follow_ups(ctx: AuthContext = Depends(require_permission("sales.read"))) -> dict:
    rows = await supabase_client.select(
        "follow_ups",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "due_at.asc", "limit": "200"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/sales/follow-ups", status_code=201)
async def create_follow_up(
    payload: CreateFollowUpPayload,
    ctx: AuthContext = Depends(require_permission("sales.write")),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict:
    cached = await check_idempotency(ctx, "sales.create_follow_up", idempotency_key)
    if cached is not None:
        return cached
    row = await supabase_client.insert(
        "follow_ups",
        {
            "tenant_id": ctx.tenant_id,
            "entity_type": payload.entity_type,
            "entity_id": payload.entity_id,
            "title": payload.title.strip(),
            "channel": payload.channel,
            "priority": payload.priority,
            "draft_message": payload.draft_message,
            "due_at": payload.due_at,
            "owner_user_id": ctx.user_id,
            "status": "pending",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="FOLLOW_UP_CREATED", entity_type="follow_ups", entity_id=row["id"], after_state={"channel": payload.channel, "external_sent": False})
    result = {**row, "delivery_mode": "draft_only_not_sent"}
    await store_idempotency(ctx, "sales.create_follow_up", idempotency_key, payload.model_dump(mode="json"), result, resource_type="follow_ups", resource_id=row["id"])
    return result


@router.post("/sales/follow-ups/{follow_up_id}/complete")
async def complete_follow_up(follow_up_id: str, ctx: AuthContext = Depends(require_permission("sales.write"))) -> dict:
    rows = await supabase_client.update(
        "follow_ups",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{follow_up_id}"},
        {"status": "completed", "completed_at": datetime.now(timezone.utc).isoformat(), "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Follow-up not found.", status_code=404)
    return rows[0]


# ---------------------------------------------------------------------------
# Reusable Integrations Framework & Simulated Dry-Run Log
# ---------------------------------------------------------------------------
CONNECTOR_CATALOG = [
    {"provider": "darwinbox", "category": "HRMS", "name": "Darwinbox HRMS", "default_mode": "simulated"},
    {"provider": "greythr", "category": "HRMS", "name": "greytHR", "default_mode": "simulated"},
    {"provider": "zoho_people", "category": "HRMS", "name": "Zoho People", "default_mode": "simulated"},
    {"provider": "salesforce", "category": "CRM", "name": "Salesforce CRM", "default_mode": "simulated"},
    {"provider": "hubspot", "category": "CRM", "name": "HubSpot CRM", "default_mode": "simulated"},
    {"provider": "zoho_crm", "category": "CRM", "name": "Zoho CRM", "default_mode": "simulated"},
    {"provider": "sap", "category": "ERP & Finance", "name": "SAP Business One / S4", "default_mode": "simulated"},
    {"provider": "tally", "category": "ERP & Finance", "name": "TallyPrime XML Adapter", "default_mode": "simulated"},
    {"provider": "quickbooks", "category": "ERP & Finance", "name": "QuickBooks Online", "default_mode": "simulated"},
    {"provider": "outlook", "category": "Communication", "name": "Microsoft Outlook (Drafts Only)", "default_mode": "simulated"},
    {"provider": "gmail", "category": "Communication", "name": "Gmail (Drafts Only)", "default_mode": "simulated"},
    {"provider": "whatsapp", "category": "Communication", "name": "WhatsApp Business API (Test Mode)", "default_mode": "simulated"},
    {"provider": "n8n", "category": "Automation", "name": "n8n Outbox Webhook Adapter", "default_mode": "simulated"},
]


class RegisterIntegrationPayload(BaseModel):
    provider: str = Field(min_length=2, max_length=60)
    name: str = Field(min_length=2, max_length=120)
    mode: Literal["simulated", "live"] = "simulated"
    config_reference: str | None = None


@router.get("/integrations")
async def list_integrations(ctx: AuthContext = Depends(require_permission("tenant.org.read"))) -> dict:
    rows = await supabase_client.select("integrations", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "provider.asc"}, access_token=ctx.access_token)
    events = await supabase_client.select("integration_events", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "50"}, access_token=ctx.access_token)
    return {"items": rows, "catalog": CONNECTOR_CATALOG, "events": events}


@router.post("/integrations", status_code=201)
async def register_integration(payload: RegisterIntegrationPayload, ctx: AuthContext = Depends(require_permission("integrations.manage"))) -> dict:
    # Block claiming live without verified external credentials in MVP
    effective_mode = "simulated" if payload.mode == "live" and not payload.config_reference else payload.mode
    row = await supabase_client.insert(
        "integrations",
        {
            "tenant_id": ctx.tenant_id,
            "provider": payload.provider.strip().lower(),
            "name": payload.name.strip(),
            "mode": effective_mode,
            "config_reference": payload.config_reference,
            "status": "active" if effective_mode == "simulated" else "inactive",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="INTEGRATION_REGISTERED", entity_type="integrations", entity_id=row["id"], after_state={"provider": row["provider"], "mode": effective_mode})
    return row


@router.post("/integrations/{integration_id}/test")
async def test_integration_dry_run(integration_id: str, ctx: AuthContext = Depends(require_permission("integrations.manage"))) -> dict:
    rows = await supabase_client.select("integrations", params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{integration_id}", "select": "*"}, access_token=ctx.access_token)
    if not rows:
        raise DomainError("NOT_FOUND", "Integration not found.", status_code=404)
    integ = rows[0]
    now = datetime.now(timezone.utc).isoformat()
    ev = await supabase_client.insert(
        "integration_events",
        {
            "tenant_id": ctx.tenant_id,
            "integration_id": integration_id,
            "direction": "outbound",
            "event_type": f"{integ['provider']}.dry_run_ping.v1",
            "payload_summary": {"mode": integ["mode"], "simulated": integ["mode"] != "live", "note": "Safe dry-run test; no external data transmitted."},
            "status": "succeeded",
            "attempts": 1,
            "started_at": now,
            "finished_at": now,
        },
        access_token=ctx.access_token,
    )
    await supabase_client.update("integrations", {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{integration_id}"}, {"last_synced_at": now}, access_token=ctx.access_token)
    return {"event": ev, "simulated": integ["mode"] != "live"}


# ---------------------------------------------------------------------------
# Financial Reports: AR/AP Ageing, Trial Balance & Basic P&L
# ---------------------------------------------------------------------------
@router.get("/finance/reports/summary")
async def financial_reports_summary(ctx: AuthContext = Depends(require_permission("finance.read"))) -> dict:
    tf = {"tenant_id": f"eq.{ctx.tenant_id}"}
    tok = ctx.access_token
    ar_rows = await supabase_client.select("accounts_receivable", params={**tf, "select": "outstanding_amount,due_date,status"}, access_token=tok)
    ap_rows = await supabase_client.select("accounts_payable", params={**tf, "select": "outstanding_amount,due_date,status"}, access_token=tok)
    coas = await supabase_client.select("chart_of_accounts", params={**tf, "select": "id,code,name,account_type"}, access_token=tok)
    journals = await supabase_client.select("journal_entries", params={**tf, "status": "eq.posted", "select": "id,journal_lines(account_id,debit,credit)"}, access_token=tok)

    acct_map = {a["id"]: a for a in coas}
    tb: dict[str, dict[str, Decimal]] = {}
    for j in journals:
        for line in j.get("journal_lines", []):
            aid = line["account_id"]
            if aid not in tb:
                tb[aid] = {"debit": Decimal("0"), "credit": Decimal("0")}
            tb[aid]["debit"] += Decimal(str(line.get("debit") or 0))
            tb[aid]["credit"] += Decimal(str(line.get("credit") or 0))

    trial_balance = []
    rev_total = Decimal("0")
    exp_total = Decimal("0")
    for aid, sums in tb.items():
        acct = acct_map.get(aid, {})
        atype = acct.get("account_type", "")
        if atype == "revenue":
            rev_total += sums["credit"] - sums["debit"]
        elif atype == "expense":
            exp_total += sums["debit"] - sums["credit"]
        trial_balance.append({
            "account_code": acct.get("code", ""),
            "account_name": acct.get("name", aid[:8]),
            "account_type": atype,
            "total_debit": str(sums["debit"].quantize(Decimal("0.01"))),
            "total_credit": str(sums["credit"].quantize(Decimal("0.01"))),
        })
    trial_balance.sort(key=lambda x: x["account_code"])

    return {
        "ar_ageing": bucket_ageing(ar_rows),
        "ap_ageing": bucket_ageing(ap_rows),
        "trial_balance": trial_balance,
        "pnl": {
            "revenue": str(rev_total.quantize(Decimal("0.01"))),
            "expenses": str(exp_total.quantize(Decimal("0.01"))),
            "net_profit": str((rev_total - exp_total).quantize(Decimal("0.01"))),
        },
        "posted_journal_count": len(journals),
    }


# ---------------------------------------------------------------------------
# Public Website Demo Request (no auth; rate-limited by middleware)
# ---------------------------------------------------------------------------
class DemoRequestPayload(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    work_email: str = Field(min_length=5, max_length=160)
    company_name: str = Field(min_length=2, max_length=160)
    industry: str = Field(default="Trading & Distribution", max_length=80)
    notes: str = Field(default="", max_length=500)


@router.post("/public/demo-request", status_code=201)
async def submit_demo_request(payload: DemoRequestPayload) -> dict:
    """Persist the public demo request. External email/CRM delivery stays disabled until configured."""
    stored = False
    request_id = None
    if supabase_client.settings.has_service_role:
        try:
            row = await supabase_client.insert(
                "demo_requests",
                {
                    "full_name": payload.full_name.strip(),
                    "work_email": payload.work_email.strip().lower(),
                    "company_name": payload.company_name.strip(),
                    "industry": payload.industry.strip(),
                    "notes": payload.notes.strip(),
                    "status": "received",
                },
                use_service_role=True,
            )
            stored = True
            request_id = row.get("id")
        except Exception:
            stored = False
    return {
        "accepted": True,
        "stored": stored,
        "id": request_id,
        "status": "received" if stored else "received_local_prototype",
        "message": (
            f"Thank you, {payload.full_name}. Your demo inquiry for {payload.company_name} ({payload.industry}) has been stored."
            if stored
            else f"Thank you, {payload.full_name}. Your demo inquiry for {payload.company_name} ({payload.industry}) has been acknowledged in prototype mode (no external email/CRM dispatch configured)."
        ),
        "simulated_delivery": True,
    }
