from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from app.core.errors import DomainError
from app.core.invariants import validate_balanced_journal
from app.core.security import AuthContext
from app.core.supabase_client import supabase_client


@dataclass(frozen=True)
class ToolSpec:
    name: str
    domain: str
    required_permission: str
    autonomy: str
    description: str


# Narrow, typed tool catalog per 08_AI_AGENT_GOVERNANCE.md §8.5.
# Explicitly NO execute_sql, NO arbitrary DB access, NO shell, NO unrestricted HTTP.
TOOL_CATALOG: tuple[ToolSpec, ...] = (
    ToolSpec("sales.find_overdue_followups", "sales", "sales.read", "L0", "List pending follow-ups past due date."),
    ToolSpec("sales.get_customer_summary", "sales", "customers.read", "L0", "Summarize customer credit and status."),
    ToolSpec("sales.get_pipeline_summary", "sales", "sales.read", "L0", "Summarize leads and opportunity pipeline."),
    ToolSpec("inventory.check_available_stock", "inventory", "inventory.read", "L0", "Check on-hand, reserved, and available stock."),
    ToolSpec("finance.get_ar_summary", "finance", "finance.ar.read", "L0", "Summarize open and overdue receivables."),
    ToolSpec("hr.get_attendance_exceptions", "hr", "hr.attendance.read", "L0", "Identify missing, absent, or late attendance."),
    ToolSpec("hr.get_pending_leaves", "hr", "hr.leave.read", "L0", "List leave requests pending HR/manager approval."),
    ToolSpec("hr.get_leave_policy_answer", "hr", "hr.leave.read", "L0", "Answer leave policy questions from tenant leave_types."),
    ToolSpec("hr.get_recruitment_summary", "hr", "hr.employees.read", "L0", "Summarize open job roles and candidate hiring pipeline stages."),
    ToolSpec("hr.get_pending_expenses", "hr", "hr.employees.read", "L0", "List employee expense claims awaiting approval or Finance handover."),
    ToolSpec("sales.get_customer_intelligence", "sales", "sales.read", "L0", "Rank top customers by revenue, overdue balance, and repeat orders."),
    ToolSpec("sales.get_campaign_attribution", "sales", "sales.read", "L0", "Summarize marketing lead sources, conversion counts, and ROI when spend exists."),
    ToolSpec("inventory.get_low_stock_replenishment", "inventory", "inventory.read", "L1", "Detect SKUs at or below reorder level for replenishment review."),
    ToolSpec("hr.validate_payroll_batch", "hr", "hr.payroll.review", "L1", "Validate payroll rows and prepare balanced journal draft."),
    # CFO Agent (finance domain)
    ToolSpec("finance.get_ap_summary", "finance", "finance.ap.read", "L0", "Summarize open and overdue payables with vendor names."),
    ToolSpec("finance.get_expense_summary", "finance", "finance.read", "L0", "Summarize recorded expenses by category and status."),
    ToolSpec("finance.get_cash_summary", "finance", "finance.bank.read", "L0", "Summarize bank accounts and posted cash inflows/outflows."),
    ToolSpec("finance.get_profit_loss_summary", "finance", "finance.journals.read", "L0", "Compute revenue, expenses, and net surplus from posted journal lines."),
    # Procurement Agent
    ToolSpec("procurement.get_open_prs", "procurement", "procurement.read", "L0", "List purchase requisitions awaiting approval or conversion."),
    ToolSpec("procurement.get_po_status", "procurement", "procurement.read", "L0", "Summarize purchase orders by status with expected-delivery delays."),
    ToolSpec("procurement.get_three_way_match_exceptions", "procurement", "procurement.read", "L1", "List supplier invoices with unmatched or variance-flagged matches vs PO."),
    ToolSpec("procurement.get_vendor_summary", "procurement", "vendors.read", "L0", "Summarize vendors by status and purchase-order value."),
    # Inventory Agent
    ToolSpec("inventory.get_stock_movements_summary", "inventory", "inventory.read", "L0", "Summarize recent stock movements by type."),
    ToolSpec("inventory.get_stock_ageing", "inventory", "inventory.read", "L0", "Flag slow-moving stock by days since last movement."),
    ToolSpec("inventory.get_adjustments_and_counts", "inventory", "inventory.read", "L0", "List pending stock adjustments and stock counts in progress."),
    # Collections Agent (AR follow-up)
    ToolSpec("collections.get_overdue_worklist", "collections", "finance.ar.read", "L0", "Build an ageing-bucketed overdue receivables worklist with customer names."),
    ToolSpec("collections.get_customer_receipts_summary", "collections", "finance.ar.read", "L0", "Summarize posted customer receipts and recent collections."),
    # Document Agent (register metadata & extraction review queue)
    ToolSpec("documents.list_documents", "documents", "documents.read", "L0", "List documents with classification, status, and file availability."),
    ToolSpec("documents.get_document_status_summary", "documents", "documents.read", "L0", "Count documents by classification/status and flag missing files."),
    ToolSpec("documents.get_extraction_queue", "documents", "documents.read", "L0", "List document extraction jobs with confidence scores, review status, and validation exceptions."),
)

_TOOL_BY_NAME = {t.name: t for t in TOOL_CATALOG}


def payroll_period_bounds(period_label: str) -> tuple[str, str]:
    """Resolve a payroll period label (e.g. '2026-12') to ISO period_start/period_end."""
    period = (period_label or "").strip()
    start = date.today().replace(day=1)
    end = date.today()
    if len(period) >= 7 and period[4] == "-":
        try:
            year = int(period[:4])
            month = int(period[5:7])
            start = date(year, month, 1)
            next_month = date(year + (1 if month == 12 else 0), 1 if month == 12 else month + 1, 1)
            end = date.fromordinal(next_month.toordinal() - 1)
        except ValueError:
            pass
    return start.isoformat(), end.isoformat()


def validate_payroll_rows(
    rows: list[dict[str, Any]],
    employee_master: dict[str, dict[str, Any]],
    previous_month_net: dict[str, Decimal] | None = None,
    variance_threshold_pct: Decimal = Decimal("25"),
) -> dict[str, Any]:
    """
    Pure, deterministic HR-to-Finance Payroll Intelligence validator.
    Detects:
      - Employee ID not found in master
      - Duplicate employee rows in batch
      - Inactive / exited employee included in payroll
      - Negative or missing salary components
      - Unusual MoM variance (> variance_threshold_pct)
    Produces department-wise cost summary AND a balanced double-entry journal draft.
    NEVER executes payments or statutory filings.
    """
    seen_codes: set[str] = set()
    exceptions: list[dict[str, Any]] = []
    dept_costs: dict[str, Decimal] = {}
    total_gross = Decimal("0")
    total_deductions = Decimal("0")
    total_net = Decimal("0")
    prev_map = previous_month_net or {}

    for idx, row in enumerate(rows, start=1):
        code = str(row.get("employee_code", "")).strip()
        gross = Decimal(str(row.get("gross_amount", 0) or 0))
        deductions = Decimal(str(row.get("deductions_amount", 0) or 0))
        net = gross - deductions
        row_issues: list[str] = []

        emp = employee_master.get(code)
        if not code or not emp:
            row_issues.append("EMPLOYEE_NOT_FOUND")
            exceptions.append({"row": idx, "employee_code": code or "MISSING", "severity": "HIGH", "code": "EMPLOYEE_NOT_FOUND", "message": f"Employee ID '{code}' not found in master directory.", "amount": str(gross)})
        else:
            if emp.get("status") in {"exited", "inactive", "suspended"}:
                row_issues.append("INACTIVE_EMPLOYEE")
                exceptions.append({"row": idx, "employee_code": code, "severity": "HIGH", "code": "INACTIVE_EMPLOYEE", "message": f"Employee is marked {emp.get('status')} but included in payroll.", "amount": str(gross)})

        if code and code in seen_codes:
            row_issues.append("DUPLICATE_EMPLOYEE")
            exceptions.append({"row": idx, "employee_code": code, "severity": "HIGH", "code": "DUPLICATE_EMPLOYEE", "message": f"Duplicate payroll row detected for '{code}'.", "amount": str(gross)})
        if code:
            seen_codes.add(code)

        if gross <= 0:
            row_issues.append("INVALID_GROSS")
            exceptions.append({"row": idx, "employee_code": code, "severity": "HIGH", "code": "INVALID_GROSS", "message": f"Gross amount ({gross}) must be greater than zero.", "amount": str(gross)})
        if deductions < 0:
            row_issues.append("NEGATIVE_DEDUCTION")
            exceptions.append({"row": idx, "employee_code": code, "severity": "MEDIUM", "code": "NEGATIVE_DEDUCTION", "message": f"Negative deduction ({deductions}) detected.", "amount": str(deductions)})

        if code in prev_map and prev_map[code] > 0:
            pct = abs((net - prev_map[code]) / prev_map[code]) * Decimal("100")
            if pct > variance_threshold_pct:
                row_issues.append("UNUSUAL_VARIANCE")
                exceptions.append({"row": idx, "employee_code": code, "severity": "MEDIUM", "code": "UNUSUAL_VARIANCE", "message": f"Net salary variance {pct.quantize(Decimal('0.1'))}% exceeds {variance_threshold_pct}% threshold.", "amount": str(net)})

        if not row_issues:
            dept = str((emp or {}).get("department", "Unassigned"))
            dept_costs[dept] = dept_costs.get(dept, Decimal("0")) + gross
            total_gross += gross
            total_deductions += deductions
            total_net += net

    journal_lines: list[dict[str, str]] = []
    if total_gross > 0:
        journal_lines.append({"account_code": "5200", "account_name": "Payroll & Salaries Expense", "debit": str(total_gross), "credit": "0"})
        if total_net > 0:
            journal_lines.append({"account_code": "2300", "account_name": "Salaries Payable", "debit": "0", "credit": str(total_net)})
        if total_deductions > 0:
            journal_lines.append({"account_code": "2310", "account_name": "Payroll Deductions Payable", "debit": "0", "credit": str(total_deductions)})
        validate_balanced_journal(journal_lines)

    return {
        "row_count": len(rows),
        "valid_row_count": len(rows) - len({e["row"] for e in exceptions}),
        "exception_count": len(exceptions),
        "exceptions": exceptions,
        "summary": {
            "total_gross": str(total_gross),
            "total_deductions": str(total_deductions),
            "total_net": str(total_net),
            "department_costs": {k: str(v) for k, v in sorted(dept_costs.items())},
        },
        "journal_draft": {
            "status": "draft",
            "payment_executed": False,
            "balanced": True if journal_lines else False,
            "lines": journal_lines,
        },
        "can_hand_off_to_finance": len(exceptions) == 0 and total_gross > 0,
    }


def evaluate_three_way_match(po_amount: Decimal, grn_amount: Decimal, billed_amount: Decimal, tolerance: Decimal = Decimal("0.01")) -> dict[str, Any]:
    """Compares Purchase Order vs Goods Receipt vs Supplier Invoice amounts."""
    po_diff = billed_amount - po_amount
    grn_diff = billed_amount - grn_amount
    matched = abs(po_diff) <= tolerance and abs(grn_diff) <= tolerance
    return {
        "match_status": "matched" if matched else "variance_flagged",
        "po_amount": str(po_amount),
        "grn_amount": str(grn_amount),
        "billed_amount": str(billed_amount),
        "variance_vs_po": str(po_diff),
        "variance_vs_grn": str(grn_diff),
        "requires_override_approval": not matched,
    }


def _parse_date(value: Any) -> date | None:
    if isinstance(value, date):
        return value
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _ageing_buckets(rows: list[dict[str, Any]], amount_key: str = "outstanding_amount", due_key: str = "due_date", today: date | None = None) -> dict[str, str]:
    ref = today or date.today()
    buckets = {"current": Decimal("0"), "1_30": Decimal("0"), "31_60": Decimal("0"), "61_90": Decimal("0"), "90_plus": Decimal("0")}
    for row in rows:
        amt = Decimal(str(row.get(amount_key) or 0))
        due = _parse_date(row.get(due_key))
        days_past = (ref - due).days if due else 0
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
    return {k: str(v) for k, v in buckets.items()}


def _clean_limit(args: dict[str, Any] | None, default: int, max_limit: int = 200) -> int:
    raw = (args or {}).get("limit")
    if raw is None:
        return default
    try:
        return max(1, min(int(raw), max_limit))
    except (TypeError, ValueError):
        return default


def _clean_search(args: dict[str, Any] | None) -> str:
    return str((args or {}).get("search") or (args or {}).get("customer_name") or (args or {}).get("sku") or "").strip().lower()


async def execute_tool(name: str, ctx: AuthContext, args: dict[str, Any] | None = None) -> dict[str, Any]:
    spec = _TOOL_BY_NAME.get(name)
    if not spec:
        raise DomainError("UNKNOWN_TOOL", f"Tool '{name}' is not in the authorized catalog.", status_code=403)
    if not ctx.has_permission(spec.required_permission):
        raise DomainError("PERMISSION_DENIED", f"Agent tool '{name}' requires permission '{spec.required_permission}'.", status_code=403)

    tf = {"tenant_id": f"eq.{ctx.tenant_id}"}
    search = _clean_search(args)
    use_sr = bool(getattr(ctx, "system_service_role", False))
    tok = None if use_sr else ctx.access_token

    async def _sel(table: str, params: dict[str, str]) -> list[dict[str, Any]]:
        return await supabase_client.select(table, params=params, access_token=tok, use_service_role=use_sr)

    if name == "sales.find_overdue_followups":
        lim = _clean_limit(args, 25, 100)
        rows = await supabase_client.select("follow_ups", params={**tf, "status": "eq.pending", "select": "id,title,entity_type,entity_id,due_at,priority", "order": "due_at.asc", "limit": str(lim)}, access_token=tok, use_service_role=use_sr)
        if search:
            rows = [r for r in rows if search in str(r.get("title") or "").lower() or search in str(r.get("entity_type") or "").lower()]
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "truncated": len(rows) >= lim, "records": rows}

    if name == "sales.get_customer_summary":
        lim = _clean_limit(args, 50, 150)
        custs = await supabase_client.select("customers", params={**tf, "select": "id,customer_code,name,credit_limit,payment_terms_days,status", "order": "name.asc", "limit": str(lim)}, access_token=tok, use_service_role=use_sr)
        ar_rows = await supabase_client.select("accounts_receivable", params={**tf, "status": "in.(open,partially_settled,overdue)", "select": "customer_id,outstanding_amount,status", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        ar_by_cust: dict[str, Decimal] = {}
        overdue_by_cust: dict[str, int] = {}
        for r in ar_rows:
            cid = r.get("customer_id")
            if not cid:
                continue
            ar_by_cust[cid] = ar_by_cust.get(cid, Decimal("0")) + Decimal(str(r.get("outstanding_amount") or 0))
            if r.get("status") == "overdue":
                overdue_by_cust[cid] = overdue_by_cust.get(cid, 0) + 1
        if search:
            custs = [c for c in custs if search in str(c.get("name") or "").lower() or search in str(c.get("customer_code") or "").lower()]
        records = [
            {
                "id": c["id"],
                "customer_code": c.get("customer_code"),
                "name": c.get("name"),
                "status": c.get("status"),
                "credit_limit": str(c.get("credit_limit") or 0),
                "payment_terms_days": c.get("payment_terms_days"),
                "open_ar_balance": str(ar_by_cust.get(c["id"], Decimal("0"))),
                "overdue_invoices": overdue_by_cust.get(c["id"], 0),
            }
            for c in custs
        ]
        return {"tool": name, "autonomy": spec.autonomy, "count": len(records), "truncated": not search and len(custs) >= lim, "records": records}

    if name == "sales.get_pipeline_summary":
        lim = _clean_limit(args, 200, 500)
        leads = await supabase_client.select("leads", params={**tf, "select": "id,company_name,contact_name,status,estimated_value,priority", "limit": str(lim)}, access_token=tok, use_service_role=use_sr)
        if search:
            leads = [l for l in leads if search in str(l.get("company_name") or "").lower() or search in str(l.get("contact_name") or "").lower()]
        by_status: dict[str, int] = {}
        total_val = Decimal("0")
        for l in leads:
            st = str(l.get("status", "unknown"))
            by_status[st] = by_status.get(st, 0) + 1
            total_val += Decimal(str(l.get("estimated_value") or 0))
        return {"tool": name, "autonomy": spec.autonomy, "total_leads": len(leads), "truncated": not search and len(leads) >= lim, "by_status": by_status, "estimated_pipeline_value": str(total_val), "top_leads": leads[:10]}

    if name == "inventory.check_available_stock":
        lim = _clean_limit(args, 100, 300)
        rows = await supabase_client.select("stock_balances", params={**tf, "select": "product_id,warehouse_id,on_hand_qty,reserved_qty,available_qty", "limit": str(lim)}, access_token=tok, use_service_role=use_sr)
        prods = await supabase_client.select("products", params={**tf, "select": "id,sku,name,reorder_level", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        whs = await supabase_client.select("warehouses", params={**tf, "select": "id,code,name", "limit": "100"}, access_token=tok, use_service_role=use_sr)
        pmap = {p["id"]: p for p in prods}
        wmap = {w["id"]: w for w in whs}
        enriched = []
        for r in rows:
            p = pmap.get(r.get("product_id") or "", {})
            w = wmap.get(r.get("warehouse_id") or "", {})
            sku = str(p.get("sku") or "")
            pname = str(p.get("name") or "")
            wname = str(w.get("name") or w.get("code") or "")
            if search and search not in sku.lower() and search not in pname.lower() and search not in wname.lower():
                continue
            enriched.append({
                "product_id": r.get("product_id"),
                "sku": sku,
                "product_name": pname,
                "warehouse": wname,
                "on_hand_qty": str(r.get("on_hand_qty") or 0),
                "reserved_qty": str(r.get("reserved_qty") or 0),
                "available_qty": str(r.get("available_qty") or 0),
                "reorder_level": str(p.get("reorder_level") or 0),
            })
        return {"tool": name, "autonomy": spec.autonomy, "count": len(enriched), "truncated": not search and len(rows) >= lim, "records": enriched}

    if name == "finance.get_ar_summary":
        lim = _clean_limit(args, 200, 500)
        rows = await supabase_client.select("accounts_receivable", params={**tf, "select": "id,customer_id,invoice_id,outstanding_amount,due_date,status", "limit": str(lim)}, access_token=tok, use_service_role=use_sr)
        custs = await supabase_client.select("customers", params={**tf, "select": "id,name,customer_code", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        cmap = {c["id"]: c.get("name") or c.get("customer_code") or "" for c in custs}
        if search:
            rows = [r for r in rows if search in cmap.get(r.get("customer_id") or "", "").lower()]
        total_out = sum((Decimal(str(r.get("outstanding_amount") or 0)) for r in rows), Decimal("0"))
        overdue = [{**r, "customer": cmap.get(r.get("customer_id") or "", "")} for r in rows if r.get("status") == "overdue"]
        return {"tool": name, "autonomy": spec.autonomy, "total_outstanding": str(total_out), "overdue_count": len(overdue), "truncated": not search and len(rows) >= lim, "records": overdue[:15]}

    if name == "hr.get_pending_leaves":
        rows = await supabase_client.select("leave_requests", params={**tf, "status": "eq.submitted", "select": "id,employee_id,start_date,end_date,days_count,reason", "limit": "50"}, access_token=tok, use_service_role=use_sr)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "hr.get_attendance_exceptions":
        rows = await supabase_client.select("attendance", params={**tf, "status": "in.(absent,late)", "select": "id,employee_id,attendance_date,status", "order": "attendance_date.desc", "limit": "50"}, access_token=tok, use_service_role=use_sr)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "hr.get_leave_policy_answer":
        types = await supabase_client.select("leave_types", params={**tf, "status": "eq.active", "select": "code,name,annual_quota_days,is_paid,carry_forward_allowed,max_carry_forward_days"}, access_token=tok, use_service_role=use_sr)
        return {"tool": name, "autonomy": spec.autonomy, "source_table": "public.leave_types", "policies": types}

    if name == "hr.get_recruitment_summary":
        jobs = await supabase_client.select("job_openings", params={**tf, "select": "id,code,title,status,opened_at"}, access_token=tok, use_service_role=use_sr)
        apps = await supabase_client.select("job_applications", params={**tf, "select": "id,stage,offer_status"}, access_token=tok, use_service_role=use_sr)
        by_stage: dict[str, int] = {}
        for a in apps:
            st = str(a.get("stage", "applied"))
            by_stage[st] = by_stage.get(st, 0) + 1
        return {"tool": name, "autonomy": spec.autonomy, "open_jobs": len([j for j in jobs if j.get("status") == "open"]), "total_applications": len(apps), "by_stage": by_stage}

    if name == "hr.get_pending_expenses":
        rows = await supabase_client.select("employee_expenses", params={**tf, "status": "in.(submitted,approved)", "select": "id,claim_number,category,amount,status,finance_handover_status", "limit": "50"}, access_token=tok, use_service_role=use_sr)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "sales.get_customer_intelligence":
        custs = await supabase_client.select("customers", params={**tf, "select": "id,customer_code,name"}, access_token=tok, use_service_role=use_sr)
        invs = await supabase_client.select("invoices", params={**tf, "select": "customer_id,total_amount,paid_amount,status"}, access_token=tok, use_service_role=use_sr)
        rev: dict[str, Decimal] = {}
        for i in invs:
            cid = i.get("customer_id")
            if cid:
                rev[cid] = rev.get(cid, Decimal("0")) + Decimal(str(i.get("total_amount") or 0))
        cmap = {c["id"]: c.get("name", c.get("customer_code", "")) for c in custs}
        top = sorted([{"customer": cmap.get(k, k[:8]), "revenue": str(v)} for k, v in rev.items()], key=lambda x: Decimal(x["revenue"]), reverse=True)[:10]
        return {"tool": name, "autonomy": spec.autonomy, "count": len(top), "top_customers": top}

    if name == "sales.get_campaign_attribution":
        srcs = await supabase_client.select("lead_sources", params={**tf, "select": "id,code,name,channel,campaign_spend"}, access_token=tok, use_service_role=use_sr)
        leads = await supabase_client.select("leads", params={**tf, "select": "source_id,status,estimated_value"}, access_token=tok, use_service_role=use_sr)
        counts: dict[str, int] = {}
        for l in leads:
            sid = l.get("source_id")
            if sid:
                counts[sid] = counts.get(sid, 0) + 1
        summary = [{"source": s.get("name"), "channel": s.get("channel"), "lead_count": counts.get(s["id"], 0), "campaign_spend": s.get("campaign_spend")} for s in srcs]
        return {"tool": name, "autonomy": spec.autonomy, "count": len(summary), "campaigns": summary}

    if name == "inventory.get_low_stock_replenishment":
        prods = await supabase_client.select("products", params={**tf, "select": "id,sku,name,base_uom_id,standard_cost,reorder_level,reorder_qty,status", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        bals = await supabase_client.select("stock_balances", params={**tf, "select": "product_id,warehouse_id,on_hand_qty,available_qty,reserved_qty", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        open_pos = await supabase_client.select("purchase_orders", params={**tf, "status": "in.(draft,submitted,approved,partially_received)", "select": "id,po_number,vendor_id,expected_delivery_date,status", "limit": "200"}, access_token=tok, use_service_role=use_sr)
        po_items: list[dict[str, Any]] = []
        if open_pos:
            po_ids = [p["id"] for p in open_pos]
            po_items = await supabase_client.select("purchase_order_items", params={**tf, "purchase_order_id": f"in.({','.join(po_ids)})", "select": "purchase_order_id,product_id,ordered_qty,received_qty", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        vendors = await supabase_client.select("vendors", params={**tf, "status": "eq.active", "select": "id,name,lead_time_days", "limit": "200"}, access_token=tok, use_service_role=use_sr)
        cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
        movs = await supabase_client.select("stock_movements", params={**tf, "occurred_at": f"gte.{cutoff}", "select": "product_id,movement_type,quantity_delta", "limit": "500"}, access_token=tok, use_service_role=use_sr)

        avail_map: dict[str, Decimal] = {}
        res_map: dict[str, Decimal] = {}
        for b in bals:
            pid = b["product_id"]
            avail_map[pid] = avail_map.get(pid, Decimal("0")) + Decimal(str(b.get("available_qty") or 0))
            res_map[pid] = res_map.get(pid, Decimal("0")) + Decimal(str(b.get("reserved_qty") or 0))

        po_by_id = {p["id"]: p for p in open_pos}
        v_by_id = {v["id"]: v for v in vendors}
        on_order_map: dict[str, Decimal] = {}
        last_vendor_for_prod: dict[str, dict[str, Any]] = {}
        for item in po_items:
            pid = item.get("product_id")
            if not pid:
                continue
            rem = max(Decimal("0"), Decimal(str(item.get("ordered_qty") or 0)) - Decimal(str(item.get("received_qty") or 0)))
            on_order_map[pid] = on_order_map.get(pid, Decimal("0")) + rem
            po_rec = po_by_id.get(item.get("purchase_order_id") or "")
            if po_rec and po_rec.get("vendor_id") in v_by_id:
                last_vendor_for_prod[pid] = v_by_id[po_rec["vendor_id"]]

        demand_30d: dict[str, Decimal] = {}
        for m in movs:
            pid = m.get("product_id")
            delta = Decimal(str(m.get("quantity_delta") or 0))
            if pid and delta < 0 and str(m.get("movement_type") or "") in {"issue", "sale", "delivery", "dispatch"}:
                demand_30d[pid] = demand_30d.get(pid, Decimal("0")) + abs(delta)

        default_vendor = min(vendors, key=lambda v: int(v.get("lead_time_days") or 7)) if vendors else None
        low = []
        for p in prods:
            if search and search not in str(p.get("sku") or "").lower() and search not in str(p.get("name") or "").lower():
                continue
            rl = Decimal(str(p.get("reorder_level") or 0))
            if rl <= 0:
                continue
            pid = p["id"]
            avail = avail_map.get(pid, Decimal("0"))
            reserved = res_map.get(pid, Decimal("0"))
            on_order = on_order_map.get(pid, Decimal("0"))
            net_pos = avail + on_order
            if avail <= rl:
                dem = demand_30d.get(pid, Decimal("0"))
                avg_daily = dem / Decimal("30")
                vendor = last_vendor_for_prod.get(pid) or default_vendor
                lead_days = int((vendor or {}).get("lead_time_days") or 7)
                cfg_qty = Decimal(str(p.get("reorder_qty") or 0))
                target_by_demand = (avg_daily * Decimal(str(lead_days + 14))).quantize(Decimal("1"))
                base_target = max(rl * 2, target_by_demand)
                raw_needed = max(Decimal("0"), base_target - net_pos)
                suggested = max(cfg_qty, raw_needed) if (raw_needed > 0 and cfg_qty > 0) else raw_needed
                unit_cost = Decimal(str(p.get("standard_cost") or 0))
                low.append({
                    "product_id": pid,
                    "uom_id": p.get("base_uom_id"),
                    "sku": p["sku"],
                    "name": p["name"],
                    "available_qty": str(avail),
                    "reserved_qty": str(reserved),
                    "on_order_qty": str(on_order),
                    "net_position": str(net_pos),
                    "reorder_level": str(rl),
                    "recent_30d_demand": str(dem),
                    "avg_daily_demand": str(avg_daily.quantize(Decimal("0.01"))),
                    "preferred_vendor": (vendor or {}).get("name"),
                    "lead_time_days": lead_days,
                    "suggested_replenish": str(suggested),
                    "standard_cost": str(unit_cost),
                    "estimated_cost": str((suggested * unit_cost).quantize(Decimal("0.01"))),
                })
        return {
            "tool": name,
            "autonomy": spec.autonomy,
            "count": len(low),
            "data_period_days": 30,
            "assumptions": "Accounts for available stock + open PO quantities (net_position). Suggested qty covers max(2x reorder_level, 30-day avg demand * (lead_time + 14d buffer)) minus net_position.",
            "low_stock_skus": low,
        }

    today = date.today()

    if name == "finance.get_ap_summary":
        rows = await supabase_client.select("accounts_payable", params={**tf, "select": "id,vendor_id,outstanding_amount,due_date,status,invoice_date", "limit": "100"}, access_token=tok, use_service_role=use_sr)
        vendors = await supabase_client.select("vendors", params={**tf, "select": "id,name"}, access_token=tok, use_service_role=use_sr)
        vmap = {v["id"]: v.get("name", "") for v in vendors}
        total_out = sum((Decimal(str(r.get("outstanding_amount") or 0)) for r in rows), Decimal("0"))
        overdue = []
        for r in rows:
            due = _parse_date(r.get("due_date"))
            if r.get("status") == "overdue" or (due and due < today and r.get("status") in {"open", "partially_settled", "overdue"}):
                overdue.append({**r, "vendor": vmap.get(r.get("vendor_id"), "")})
        overdue.sort(key=lambda x: Decimal(str(x.get("outstanding_amount") or 0)), reverse=True)
        overdue_out = sum((Decimal(str(r.get("outstanding_amount") or 0)) for r in overdue), Decimal("0"))
        return {"tool": name, "autonomy": spec.autonomy, "total_outstanding": str(total_out), "overdue_count": len(overdue), "overdue_outstanding": str(overdue_out), "ageing_buckets": _ageing_buckets(rows, today=today), "records": overdue[:10]}

    if name == "finance.get_expense_summary":
        rows = await supabase_client.select("expenses", params={**tf, "select": "id,category,total_amount,status,expense_date", "limit": "200"}, access_token=tok, use_service_role=use_sr)
        by_category: dict[str, Decimal] = {}
        by_status: dict[str, int] = {}
        total = Decimal("0")
        for r in rows:
            amt = Decimal(str(r.get("total_amount") or 0))
            total += amt
            by_category[str(r.get("category") or "uncategorised")] = by_category.get(str(r.get("category") or "uncategorised"), Decimal("0")) + amt
            by_status[str(r.get("status") or "unknown")] = by_status.get(str(r.get("status") or "unknown"), 0) + 1
        return {"tool": name, "autonomy": spec.autonomy, "total_expenses": str(total), "record_count": len(rows), "by_category": {k: str(v) for k, v in by_category.items()}, "by_status": by_status}

    if name == "finance.get_cash_summary":
        banks = await supabase_client.select("bank_accounts", params={**tf, "select": "id,name,bank_name,account_type,opening_balance,status", "limit": "50"}, access_token=tok, use_service_role=use_sr)
        txns = await supabase_client.select("cash_transactions", params={**tf, "status": "in.(posted,reconciled)", "select": "direction,amount,transaction_date", "limit": "200"}, access_token=tok, use_service_role=use_sr)
        inflow = sum((Decimal(str(t.get("amount") or 0)) for t in txns if t.get("direction") == "inflow"), Decimal("0"))
        outflow = sum((Decimal(str(t.get("amount") or 0)) for t in txns if t.get("direction") == "outflow"), Decimal("0"))
        return {"tool": name, "autonomy": spec.autonomy, "accounts": banks, "posted_inflow": str(inflow), "posted_outflow": str(outflow), "posted_net": str(inflow - outflow), "note": "Balances shown are opening balances as recorded. Live bank balance needs bank reconciliation before being quoted as a book balance."}

    if name == "finance.get_profit_loss_summary":
        journals = await supabase_client.select("journal_entries", params={**tf, "status": "eq.posted", "select": "id", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        ids = [j["id"] for j in journals]
        if not ids:
            return {"tool": name, "autonomy": spec.autonomy, "revenue": "0", "expenses": "0", "net_surplus": "0", "note": "No posted journal entries found yet."}
        lines = await supabase_client.select("journal_lines", params={**tf, "journal_entry_id": f"in.({','.join(ids)})", "select": "account_id,debit,credit", "limit": "1000"}, access_token=tok, use_service_role=use_sr)
        accounts = await supabase_client.select("chart_of_accounts", params={**tf, "select": "id,code,name,account_type"}, access_token=tok, use_service_role=use_sr)
        amap = {a["id"]: a for a in accounts}
        revenue = Decimal("0")
        expenses = Decimal("0")
        by_account: dict[str, Decimal] = {}
        for ln in lines:
            acc = amap.get(ln.get("account_id") or "")
            if not acc:
                continue
            debit = Decimal(str(ln.get("debit") or 0))
            credit = Decimal(str(ln.get("credit") or 0))
            atype = acc.get("account_type")
            if atype == "revenue":
                revenue += credit - debit
                by_account[f"{acc.get('code')} {acc.get('name')}"] = by_account.get(f"{acc.get('code')} {acc.get('name')}", Decimal("0")) + (credit - debit)
            elif atype == "expense":
                expenses += debit - credit
                by_account[f"{acc.get('code')} {acc.get('name')}"] = by_account.get(f"{acc.get('code')} {acc.get('name')}", Decimal("0")) + (debit - credit)
        return {"tool": name, "autonomy": spec.autonomy, "revenue": str(revenue), "expenses": str(expenses), "net_surplus": str(revenue - expenses), "posted_journal_count": len(ids), "journal_line_count": len(lines), "by_account": {k: str(v) for k, v in by_account.items()}, "note": "Computed from posted journal lines only; draft entries are excluded."}

    if name == "procurement.get_open_prs":
        rows = await supabase_client.select("purchase_requisitions", params={**tf, "status": "in.(submitted,approved)", "select": "id,requisition_number,status,estimated_total,required_by_date,reason,created_at", "order": "created_at.desc", "limit": "50"}, access_token=tok, use_service_role=use_sr)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "procurement.get_po_status":
        rows = await supabase_client.select("purchase_orders", params={**tf, "select": "id,po_number,vendor_id,total_amount,status,expected_delivery_date", "limit": "100"}, access_token=tok, use_service_role=use_sr)
        vendors = await supabase_client.select("vendors", params={**tf, "select": "id,name"}, access_token=tok, use_service_role=use_sr)
        vmap = {v["id"]: v.get("name", "") for v in vendors}
        by_status: dict[str, int] = {}
        totals: dict[str, Decimal] = {}
        delayed = []
        for r in rows:
            st = str(r.get("status") or "unknown")
            by_status[st] = by_status.get(st, 0) + 1
            totals[st] = totals.get(st, Decimal("0")) + Decimal(str(r.get("total_amount") or 0))
            exp = _parse_date(r.get("expected_delivery_date"))
            if exp and exp < today and st in {"submitted", "approved", "partially_received"}:
                delayed.append({**r, "vendor": vmap.get(r.get("vendor_id"), "")})
        return {"tool": name, "autonomy": spec.autonomy, "total_orders": len(rows), "by_status": by_status, "value_by_status": {k: str(v) for k, v in totals.items()}, "delayed_count": len(delayed), "delayed_records": delayed[:10]}

    if name == "procurement.get_three_way_match_exceptions":
        invs = await supabase_client.select("supplier_invoices", params={**tf, "match_status": "in.(variance_flagged,unmatched)", "select": "id,internal_number,supplier_invoice_number,vendor_id,purchase_order_id,goods_receipt_id,total_amount,status,match_status", "limit": "50"}, access_token=tok, use_service_role=use_sr)
        pos = await supabase_client.select("purchase_orders", params={**tf, "select": "id,po_number,total_amount", "limit": "100"}, access_token=tok, use_service_role=use_sr)
        pmap = {p["id"]: p for p in pos}
        exceptions = []
        for inv in invs:
            billed = Decimal(str(inv.get("total_amount") or 0))
            po = pmap.get(inv.get("purchase_order_id") or "")
            po_amount = Decimal(str(po.get("total_amount") or 0)) if po else None
            exceptions.append({
                "supplier_invoice": inv.get("internal_number"),
                "vendor_bill": inv.get("supplier_invoice_number"),
                "status": inv.get("status"),
                "match_status": inv.get("match_status"),
                "billed_amount": str(billed),
                "po_number": po.get("po_number") if po else None,
                "po_amount": str(po_amount) if po_amount is not None else None,
                "variance_vs_po": str(billed - po_amount) if po_amount is not None else None,
                "grn_linked": bool(inv.get("goods_receipt_id")),
            })
        return {"tool": name, "autonomy": spec.autonomy, "count": len(exceptions), "exceptions": exceptions, "note": "PO variance is computed live. For the full three-way check, confirm the linked Goods Receipt quantity and amount before approving payment."}

    if name == "procurement.get_vendor_summary":
        vendors = await supabase_client.select("vendors", params={**tf, "select": "id,name,vendor_code,status,payment_terms_days,lead_time_days", "limit": "100"}, access_token=tok, use_service_role=use_sr)
        pos = await supabase_client.select("purchase_orders", params={**tf, "select": "vendor_id,total_amount", "limit": "200"}, access_token=tok, use_service_role=use_sr)
        by_status: dict[str, int] = {}
        po_value: dict[str, Decimal] = {}
        for v in vendors:
            by_status[str(v.get("status") or "unknown")] = by_status.get(str(v.get("status") or "unknown"), 0) + 1
        for p in pos:
            vid = p.get("vendor_id")
            if vid:
                po_value[vid] = po_value.get(vid, Decimal("0")) + Decimal(str(p.get("total_amount") or 0))
        top = sorted(
            [{"vendor": next((v.get("name") for v in vendors if v["id"] == k), k[:8]), "po_value": str(v)} for k, v in po_value.items()],
            key=lambda x: Decimal(x["po_value"]), reverse=True,
        )[:10]
        return {"tool": name, "autonomy": spec.autonomy, "total_vendors": len(vendors), "by_status": by_status, "top_vendors_by_po_value": top}

    if name == "inventory.get_stock_movements_summary":
        rows = await supabase_client.select("stock_movements", params={**tf, "select": "movement_type,quantity_delta,total_cost,occurred_at,product_id", "order": "occurred_at.desc", "limit": "200"}, access_token=tok, use_service_role=use_sr)
        by_type: dict[str, int] = {}
        qty_by_type: dict[str, Decimal] = {}
        for r in rows:
            mt = str(r.get("movement_type") or "unknown")
            by_type[mt] = by_type.get(mt, 0) + 1
            qty_by_type[mt] = qty_by_type.get(mt, Decimal("0")) + Decimal(str(r.get("quantity_delta") or 0))
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "by_type": by_type, "qty_by_type": {k: str(v) for k, v in qty_by_type.items()}, "recent": rows[:10]}

    if name == "inventory.get_stock_ageing":
        bals = await supabase_client.select("stock_balances", params={**tf, "select": "product_id,warehouse_id,available_qty,on_hand_qty", "limit": "200"}, access_token=tok, use_service_role=use_sr)
        prods = await supabase_client.select("products", params={**tf, "select": "id,sku,name"}, access_token=tok, use_service_role=use_sr)
        pmap = {p["id"]: p for p in prods}
        movs = await supabase_client.select("stock_movements", params={**tf, "select": "product_id,occurred_at", "order": "occurred_at.desc", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        last_move: dict[str, Any] = {}
        for m in movs:
            pid = m.get("product_id")
            if pid and pid not in last_move:
                last_move[pid] = m.get("occurred_at")
        avail_by_product: dict[str, Decimal] = {}
        for b in bals:
            pid = b["product_id"]
            avail_by_product[pid] = avail_by_product.get(pid, Decimal("0")) + Decimal(str(b.get("available_qty") or 0))
        buckets = {"active_recent": 0, "idle_31_90": 0, "slow_over_90": 0, "no_movement": 0}
        slow = []
        for pid, avail in avail_by_product.items():
            if avail <= 0:
                continue
            last = _parse_date(last_move.get(pid))
            prod = pmap.get(pid, {})
            if not last:
                buckets["no_movement"] += 1
                slow.append({"sku": prod.get("sku"), "name": prod.get("name"), "available_qty": str(avail), "days_since_last_movement": None})
                continue
            days = (today - last).days
            if days > 90:
                buckets["slow_over_90"] += 1
                slow.append({"sku": prod.get("sku"), "name": prod.get("name"), "available_qty": str(avail), "days_since_last_movement": days})
            elif days > 30:
                buckets["idle_31_90"] += 1
            else:
                buckets["active_recent"] += 1
        slow.sort(key=lambda x: Decimal(str(x["available_qty"])), reverse=True)
        return {"tool": name, "autonomy": spec.autonomy, "buckets": buckets, "slow_moving": slow[:20]}

    if name == "inventory.get_adjustments_and_counts":
        adjs = await supabase_client.select("stock_adjustments", params={**tf, "status": "in.(draft,submitted)", "select": "id,adjustment_number,reason_code,status,adjustment_date", "order": "adjustment_date.desc", "limit": "20"}, access_token=tok, use_service_role=use_sr)
        counts = await supabase_client.select("stock_counts", params={**tf, "status": "in.(draft,in_progress,submitted)", "select": "id,count_number,status,count_date", "order": "count_date.desc", "limit": "20"}, access_token=tok, use_service_role=use_sr)
        return {"tool": name, "autonomy": spec.autonomy, "pending_adjustments": adjs, "counts_in_progress": counts}

    if name == "collections.get_overdue_worklist":
        lim = _clean_limit(args, 200, 500)
        rows = await supabase_client.select("accounts_receivable", params={**tf, "status": "in.(open,partially_settled,overdue)", "select": "id,customer_id,invoice_id,outstanding_amount,due_date,status", "limit": str(lim)}, access_token=tok, use_service_role=use_sr)
        custs = await supabase_client.select("customers", params={**tf, "select": "id,name,customer_code,credit_limit", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        cmap = {c["id"]: c for c in custs}
        invs = await supabase_client.select("invoices", params={**tf, "select": "id,invoice_number", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        imap = {i["id"]: i.get("invoice_number", "") for i in invs}
        total_out = sum((Decimal(str(r.get("outstanding_amount") or 0)) for r in rows), Decimal("0"))
        worklist = []
        for r in rows:
            due = _parse_date(r.get("due_date"))
            days_overdue = (today - due).days if due else 0
            if r.get("status") == "overdue" or days_overdue > 0:
                cust = cmap.get(r.get("customer_id") or "", {})
                cname = cust.get("name") or cust.get("customer_code") or ""
                inv_no = imap.get(r.get("invoice_id") or "", "")
                if search and search not in cname.lower() and search not in inv_no.lower():
                    continue
                worklist.append({
                    "invoice_number": inv_no,
                    "customer": cname,
                    "credit_limit": str(cust.get("credit_limit") or 0),
                    "outstanding_amount": str(r.get("outstanding_amount") or 0),
                    "due_date": r.get("due_date"),
                    "days_overdue": days_overdue,
                    "status": r.get("status"),
                    "invoice_id": r.get("invoice_id"),
                })
        worklist.sort(key=lambda x: (Decimal(str(x["outstanding_amount"])), x["days_overdue"]), reverse=True)
        overdue_out = sum((Decimal(str(w["outstanding_amount"])) for w in worklist), Decimal("0"))
        return {"tool": name, "autonomy": spec.autonomy, "total_outstanding": str(total_out), "overdue_count": len(worklist), "overdue_outstanding": str(overdue_out), "truncated": not search and len(rows) >= lim, "ageing_buckets": _ageing_buckets(rows, today=today), "worklist": worklist[:25], "note": "Reminder drafts are prepared for human review only; no message is sent automatically."}

    if name == "collections.get_customer_receipts_summary":
        rows = await supabase_client.select("customer_receipts", params={**tf, "status": "eq.posted", "select": "id,customer_id,amount,receipt_date", "order": "receipt_date.desc", "limit": "100"}, access_token=tok, use_service_role=use_sr)
        total = sum((Decimal(str(r.get("amount") or 0)) for r in rows), Decimal("0"))
        recent_30 = Decimal("0")
        for r in rows:
            rd = _parse_date(r.get("receipt_date"))
            if rd and (today - rd).days <= 30:
                recent_30 += Decimal(str(r.get("amount") or 0))
        return {"tool": name, "autonomy": spec.autonomy, "posted_receipt_count": len(rows), "total_collected": str(total), "collected_last_30_days": str(recent_30)}

    if name == "documents.list_documents":
        lim = _clean_limit(args, 50, 200)
        rows = await supabase_client.select("documents", params={**tf, "select": "id,title,classification,document_type,status,current_version_id,created_at", "order": "created_at.desc", "limit": str(lim)}, access_token=tok, use_service_role=use_sr)
        if search:
            rows = [r for r in rows if search in str(r.get("title") or "").lower() or search in str(r.get("document_type") or "").lower()]
        records = [{**r, "has_file": bool(r.get("current_version_id"))} for r in rows]
        return {"tool": name, "autonomy": spec.autonomy, "count": len(records), "truncated": not search and len(rows) >= lim, "records": records, "note": "Register metadata only. Use documents.get_extraction_queue to inspect extracted fields and validation exceptions."}

    if name == "documents.get_document_status_summary":
        rows = await supabase_client.select("documents", params={**tf, "select": "id,classification,status,current_version_id", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        by_class: dict[str, int] = {}
        by_status: dict[str, int] = {}
        missing = 0
        for r in rows:
            by_class[str(r.get("classification") or "unknown")] = by_class.get(str(r.get("classification") or "unknown"), 0) + 1
            by_status[str(r.get("status") or "unknown")] = by_status.get(str(r.get("status") or "unknown"), 0) + 1
            if not r.get("current_version_id"):
                missing += 1
        return {"tool": name, "autonomy": spec.autonomy, "total_documents": len(rows), "by_classification": by_class, "by_status": by_status, "missing_file_count": missing, "ocr_text_extraction": "extraction_queue_only"}

    if name == "documents.get_extraction_queue":
        lim = _clean_limit(args, 50, 200)
        jobs = await supabase_client.select("document_extraction_jobs", params={**tf, "select": "id,document_id,extractor_type,job_status,review_status,confidence_score,exceptions,extracted_json,created_at", "order": "created_at.desc", "limit": str(lim)}, access_token=tok, use_service_role=use_sr)
        docs = await supabase_client.select("documents", params={**tf, "select": "id,title,document_type", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        dmap = {d["id"]: d for d in docs}
        records = [
            {
                **j,
                "document_title": (dmap.get(j.get("document_id") or "") or {}).get("title", ""),
                "document_type": (dmap.get(j.get("document_id") or "") or {}).get("document_type", ""),
            }
            for j in jobs
        ]
        if search:
            records = [r for r in records if search in str(r.get("document_title") or "").lower() or search in str(r.get("review_status") or "").lower()]
        return {"tool": name, "autonomy": spec.autonomy, "count": len(records), "records": records}

    if name == "hr.validate_payroll_batch":
        emps = await supabase_client.select("employees", params={**tf, "select": "id,employee_code,first_name,last_name,status", "limit": "500"}, access_token=tok, use_service_role=use_sr)
        active = sum(1 for e in emps if e.get("status") == "active")
        return {"tool": name, "autonomy": spec.autonomy, "employee_count": len(emps), "active_employee_count": active, "note": "Live directory summary loaded. Upload/submit a payroll batch via HR Payroll to validate per-employee amounts and generate a balanced journal draft."}

    return {"tool": name, "autonomy": spec.autonomy, "note": "Tool requires explicit input payload via its dedicated domain endpoint."}


async def run_agent_orchestrator(agent_domain: str, prompt: str, ctx: AuthContext) -> dict[str, Any]:
    """
    Deterministic L0–L1 intent router calling ONLY authorized typed tools.
    Returns structured evidence format required by 08_AI_AGENT_GOVERNANCE.md §8.6.
    """
    q = prompt.lower()
    chosen: list[str] = []

    if agent_domain in {"sales", "orchestrator"}:
        if any(k in q for k in ("follow", "overdue", "reminder", "call")):
            chosen.append("sales.find_overdue_followups")
        if any(k in q for k in ("lead", "pipeline", "opportunity", "deal")):
            chosen.append("sales.get_pipeline_summary")
        if any(k in q for k in ("stock", "inventory", "available", "sku")):
            chosen.append("inventory.check_available_stock")
        if any(k in q for k in ("ar", "receivable", "invoice", "overdue", "payment", "collection")):
            chosen.append("finance.get_ar_summary")

    if agent_domain in {"hr", "orchestrator"}:
        if any(k in q for k in ("leave", "policy", "entitlement", "annual")):
            chosen.extend(["hr.get_pending_leaves", "hr.get_leave_policy_answer"])
        if any(k in q for k in ("attendance", "absent", "late", "missing")):
            chosen.append("hr.get_attendance_exceptions")

    if agent_domain in {"finance", "orchestrator"}:
        if any(k in q for k in ("payable", "supplier payment", "vendor dues")):
            chosen.append("finance.get_ap_summary")
        if any(k in q for k in ("expense", "spend")):
            chosen.append("finance.get_expense_summary")
        if any(k in q for k in ("cash", "bank")):
            chosen.append("finance.get_cash_summary")
        if any(k in q for k in ("profit", "loss", "margin", "surplus")):
            chosen.append("finance.get_profit_loss_summary")

    if agent_domain in {"collections", "finance", "orchestrator"}:
        if any(k in q for k in ("collect", "reminder", "dunning", "overdue invoice", "outstanding")):
            chosen.append("collections.get_overdue_worklist")
        if any(k in q for k in ("receipt", "collected")):
            chosen.append("collections.get_customer_receipts_summary")

    if agent_domain in {"procurement", "orchestrator"}:
        if any(k in q for k in ("requisition", "purchase request")):
            chosen.append("procurement.get_open_prs")
        if any(k in q for k in ("purchase order", "delayed delivery")):
            chosen.append("procurement.get_po_status")
        if any(k in q for k in ("three way", "three-way", "match", "variance", "supplier invoice")):
            chosen.append("procurement.get_three_way_match_exceptions")
        if any(k in q for k in ("vendor",)):
            chosen.append("procurement.get_vendor_summary")

    if agent_domain in {"inventory", "orchestrator"}:
        if any(k in q for k in ("movement",)):
            chosen.append("inventory.get_stock_movements_summary")
        if any(k in q for k in ("ageing", "aging", "slow mov", "dead stock")):
            chosen.append("inventory.get_stock_ageing")
        if any(k in q for k in ("count", "adjustment")):
            chosen.append("inventory.get_adjustments_and_counts")
        if any(k in q for k in ("low stock", "reorder", "replenish")):
            chosen.append("inventory.get_low_stock_replenishment")

    if agent_domain in {"documents", "orchestrator"}:
        if any(k in q for k in ("document", "file", "version", "classification", "register")):
            chosen.extend(["documents.list_documents", "documents.get_document_status_summary"])

    chosen = list(dict.fromkeys(chosen))
    tool_outputs: list[dict[str, Any]] = []
    denied_tools: list[dict[str, str]] = []

    for tool_name in chosen:
        try:
            tool_outputs.append(await execute_tool(tool_name, ctx))
        except DomainError as exc:
            denied_tools.append({"tool": tool_name, "reason": exc.message})

    if not chosen:
        recommended = "Try asking about overdue follow-ups, sales pipeline, stock availability, AR/AP balances, collections worklist, purchase orders, stock ageing, pending leave, or document register."
    elif denied_tools and not tool_outputs:
        recommended = "Request the missing RBAC permission from your tenant administrator."
    else:
        recommended = "Review the cited source records above; any write action requires explicit human confirmation and approval."

    return {
        "agent_domain": agent_domain,
        "autonomy_level": "L1" if tool_outputs else "L0",
        "mode": "live_tools",
        "tenant_id": ctx.tenant_id,
        "tools_invoked": [t["tool"] for t in tool_outputs],
        "tools_denied": denied_tools,
        "observed_facts": tool_outputs,
        "estimated_or_inferred": None,
        "missing_data": None if tool_outputs else "No matching read-only tool matched the prompt or data was empty.",
        "recommended_next_step": recommended,
        "write_executed": False,
    }
