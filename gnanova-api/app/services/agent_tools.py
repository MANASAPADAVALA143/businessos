from __future__ import annotations

from dataclasses import dataclass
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
)

_TOOL_BY_NAME = {t.name: t for t in TOOL_CATALOG}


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


async def execute_tool(name: str, ctx: AuthContext) -> dict[str, Any]:
    spec = _TOOL_BY_NAME.get(name)
    if not spec:
        raise DomainError("UNKNOWN_TOOL", f"Tool '{name}' is not in the authorized catalog.", status_code=403)
    if not ctx.has_permission(spec.required_permission):
        raise DomainError("PERMISSION_DENIED", f"Agent tool '{name}' requires permission '{spec.required_permission}'.", status_code=403)

    tf = {"tenant_id": f"eq.{ctx.tenant_id}"}

    if name == "sales.find_overdue_followups":
        rows = await supabase_client.select("follow_ups", params={**tf, "status": "eq.pending", "select": "id,title,entity_type,entity_id,due_at,priority", "order": "due_at.asc", "limit": "20"}, access_token=ctx.access_token)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "sales.get_pipeline_summary":
        leads = await supabase_client.select("leads", params={**tf, "select": "id,status,estimated_value"}, access_token=ctx.access_token)
        by_status: dict[str, int] = {}
        total_val = Decimal("0")
        for l in leads:
            st = str(l.get("status", "unknown"))
            by_status[st] = by_status.get(st, 0) + 1
            total_val += Decimal(str(l.get("estimated_value") or 0))
        return {"tool": name, "autonomy": spec.autonomy, "total_leads": len(leads), "by_status": by_status, "estimated_pipeline_value": str(total_val)}

    if name == "inventory.check_available_stock":
        rows = await supabase_client.select("stock_balances", params={**tf, "select": "product_id,warehouse_id,on_hand_qty,reserved_qty,available_qty", "limit": "50"}, access_token=ctx.access_token)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "finance.get_ar_summary":
        rows = await supabase_client.select("accounts_receivable", params={**tf, "select": "id,customer_id,outstanding_amount,due_date,status", "limit": "100"}, access_token=ctx.access_token)
        total_out = sum((Decimal(str(r.get("outstanding_amount") or 0)) for r in rows), Decimal("0"))
        overdue = [r for r in rows if r.get("status") == "overdue"]
        return {"tool": name, "autonomy": spec.autonomy, "total_outstanding": str(total_out), "overdue_count": len(overdue), "records": overdue[:10]}

    if name == "hr.get_pending_leaves":
        rows = await supabase_client.select("leave_requests", params={**tf, "status": "eq.submitted", "select": "id,employee_id,start_date,end_date,days_count,reason", "limit": "50"}, access_token=ctx.access_token)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "hr.get_attendance_exceptions":
        rows = await supabase_client.select("attendance", params={**tf, "status": "in.(absent,late)", "select": "id,employee_id,attendance_date,status", "order": "attendance_date.desc", "limit": "50"}, access_token=ctx.access_token)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "hr.get_leave_policy_answer":
        types = await supabase_client.select("leave_types", params={**tf, "status": "eq.active", "select": "code,name,annual_quota_days,is_paid,carry_forward_allowed,max_carry_forward_days"}, access_token=ctx.access_token)
        return {"tool": name, "autonomy": spec.autonomy, "source_table": "public.leave_types", "policies": types}

    if name == "hr.get_recruitment_summary":
        jobs = await supabase_client.select("job_openings", params={**tf, "select": "id,code,title,status,opened_at"}, access_token=ctx.access_token)
        apps = await supabase_client.select("job_applications", params={**tf, "select": "id,stage,offer_status"}, access_token=ctx.access_token)
        by_stage: dict[str, int] = {}
        for a in apps:
            st = str(a.get("stage", "applied"))
            by_stage[st] = by_stage.get(st, 0) + 1
        return {"tool": name, "autonomy": spec.autonomy, "open_jobs": len([j for j in jobs if j.get("status") == "open"]), "total_applications": len(apps), "by_stage": by_stage}

    if name == "hr.get_pending_expenses":
        rows = await supabase_client.select("employee_expenses", params={**tf, "status": "in.(submitted,approved)", "select": "id,claim_number,category,amount,status,finance_handover_status", "limit": "50"}, access_token=ctx.access_token)
        return {"tool": name, "autonomy": spec.autonomy, "count": len(rows), "records": rows}

    if name == "sales.get_customer_intelligence":
        custs = await supabase_client.select("customers", params={**tf, "select": "id,customer_code,name"}, access_token=ctx.access_token)
        invs = await supabase_client.select("invoices", params={**tf, "select": "customer_id,total_amount,paid_amount,status"}, access_token=ctx.access_token)
        rev: dict[str, Decimal] = {}
        for i in invs:
            cid = i.get("customer_id")
            if cid:
                rev[cid] = rev.get(cid, Decimal("0")) + Decimal(str(i.get("total_amount") or 0))
        cmap = {c["id"]: c.get("name", c.get("customer_code", "")) for c in custs}
        top = sorted([{"customer": cmap.get(k, k[:8]), "revenue": str(v)} for k, v in rev.items()], key=lambda x: Decimal(x["revenue"]), reverse=True)[:10]
        return {"tool": name, "autonomy": spec.autonomy, "count": len(top), "top_customers": top}

    if name == "sales.get_campaign_attribution":
        srcs = await supabase_client.select("lead_sources", params={**tf, "select": "id,code,name,channel,campaign_spend"}, access_token=ctx.access_token)
        leads = await supabase_client.select("leads", params={**tf, "select": "source_id,status,estimated_value"}, access_token=ctx.access_token)
        counts: dict[str, int] = {}
        for l in leads:
            sid = l.get("source_id")
            if sid:
                counts[sid] = counts.get(sid, 0) + 1
        summary = [{"source": s.get("name"), "channel": s.get("channel"), "lead_count": counts.get(s["id"], 0), "campaign_spend": s.get("campaign_spend")} for s in srcs]
        return {"tool": name, "autonomy": spec.autonomy, "count": len(summary), "campaigns": summary}

    if name == "inventory.get_low_stock_replenishment":
        prods = await supabase_client.select("products", params={**tf, "select": "id,sku,name,reorder_level"}, access_token=ctx.access_token)
        bals = await supabase_client.select("stock_balances", params={**tf, "select": "product_id,warehouse_id,available_qty,reserved_qty"}, access_token=ctx.access_token)
        bmap: dict[str, Decimal] = {}
        for b in bals:
            pid = b["product_id"]
            bmap[pid] = bmap.get(pid, Decimal("0")) + Decimal(str(b.get("available_qty") or 0))
        low = []
        for p in prods:
            rl = Decimal(str(p.get("reorder_level") or 0))
            avail = bmap.get(p["id"], Decimal("0"))
            if rl > 0 and avail <= rl:
                low.append({"sku": p["sku"], "name": p["name"], "available_qty": str(avail), "reorder_level": str(rl), "suggested_replenish": str(max(Decimal("0"), rl * 2 - avail))})
        return {"tool": name, "autonomy": spec.autonomy, "count": len(low), "low_stock_skus": low}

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

    chosen = list(dict.fromkeys(chosen))
    tool_outputs: list[dict[str, Any]] = []
    denied_tools: list[dict[str, str]] = []

    for tool_name in chosen:
        try:
            tool_outputs.append(await execute_tool(tool_name, ctx))
        except DomainError as exc:
            denied_tools.append({"tool": tool_name, "reason": exc.message})

    if not chosen:
        recommended = "Try asking about overdue follow-ups, sales pipeline, stock availability, AR receivables, pending leave, leave policy, or attendance exceptions."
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
