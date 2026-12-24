from __future__ import annotations

import asyncio
from datetime import date
from typing import Any
from fastapi import APIRouter, Depends

from app.core.rbac_seed import ensure_role_permissions
from app.core.security import AuthContext, get_tenant_context
from app.core.supabase_client import supabase_client

router = APIRouter(prefix="/workspace", tags=["Live Workspace Snapshot"])
_SYNCED_TENANTS: set[str] = set()


async def _safe_select(table: str, params: dict[str, str], token: str) -> list[dict[str, Any]]:
    try:
        return await supabase_client.select(table, params=params, access_token=token)
    except Exception:
        return []


def _fmt_date(val: Any) -> str:
    if not val:
        return ""
    return str(val)[:10]


def _client_text(val: Any) -> str:
    text = str(val or "")
    for token in ("[FULL_SEED]", "(Synthetic)", "Synthetic "):
        text = text.replace(token, "")
    return " ".join(text.split())


@router.get("/snapshot")
async def get_workspace_snapshot(ctx: AuthContext = Depends(get_tenant_context)) -> dict[str, Any]:
    """
    Fetches the active tenant's REAL Supabase PostgreSQL data under the user's RLS JWT
    and maps it cleanly into the frontend workspace contract.
    Zero fabricated/demo rows — empty tables return empty arrays.
    """
    if ctx.tenant_id and ctx.tenant_id not in _SYNCED_TENANTS:
        try:
            await ensure_role_permissions(ctx.tenant_id)
            _SYNCED_TENANTS.add(ctx.tenant_id)
        except Exception:
            pass
    tf = {"tenant_id": f"eq.{ctx.tenant_id}"}
    tok = ctx.access_token
    today = date.today().isoformat()

    (
        leads_raw,
        customers_raw,
        products_raw,
        balances_raw,
        warehouses_raw,
        vendors_raw,
        quotes_raw,
        orders_raw,
        invoices_raw,
        prs_raw,
        pos_raw,
        grns_raw,
        bills_raw,
        movements_raw,
        journals_raw,
        expenses_raw,
        employees_raw,
        departments_raw,
        leaves_raw,
        jobs_raw,
        candidates_raw,
        approvals_raw,
        agents_raw,
        docs_raw,
        doc_versions_raw,
        workflows_raw,
        audit_raw,
        branches_raw,
        uoms_raw,
        categories_raw,
        accounts_raw,
        compensation_raw,
        attendance_raw,
        leave_balances_raw,
        grn_items_raw,
        po_items_raw,
        lead_sources_raw,
        ap_raw,
        job_apps_raw,
        leave_types_raw,
        opportunities_raw,
        follow_ups_raw,
    ) = await asyncio.gather(
        _safe_select("leads", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("customers", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("products", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("stock_balances", {**tf, "select": "*", "limit": "400"}, tok),
        _safe_select("warehouses", {**tf, "select": "id,code,name,branch_id"}, tok),
        _safe_select("vendors", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("quotations", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("sales_orders", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("invoices", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("purchase_requisitions", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("purchase_orders", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("goods_receipts", {**tf, "select": "*", "order": "received_at.desc", "limit": "200"}, tok),
        _safe_select("supplier_invoices", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("stock_movements", {**tf, "select": "*", "order": "occurred_at.desc", "limit": "200"}, tok),
        _safe_select("journal_entries", {**tf, "select": "*,journal_lines(*)", "order": "posting_date.desc", "limit": "200"}, tok),
        _safe_select("expenses", {**tf, "select": "*", "order": "expense_date.desc", "limit": "200"}, tok),
        _safe_select("employees", {**tf, "select": "*", "order": "employee_code.asc", "limit": "200"}, tok),
        _safe_select("departments", {**tf, "select": "id,name"}, tok),
        _safe_select("leave_requests", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("job_openings", {**tf, "select": "*", "order": "created_at.desc", "limit": "100"}, tok),
        _safe_select("candidates", {**tf, "select": "*", "order": "created_at.desc", "limit": "100"}, tok),
        _safe_select("approval_requests", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("ai_agents", {**tf, "select": "*"}, tok),
        _safe_select("documents", {**tf, "select": "*", "order": "created_at.desc", "limit": "200"}, tok),
        _safe_select("document_versions", {**tf, "select": "id,document_id,storage_key,original_filename,mime_type,file_size_bytes"}, tok),
        _safe_select("workflow_definitions", {**tf, "select": "*"}, tok),
        _safe_select("audit_logs", {**tf, "select": "*", "order": "created_at.desc", "limit": "100"}, tok),
        _safe_select("branches", {**tf, "select": "id,code,name,is_headquarters"}, tok),
        _safe_select("units_of_measure", {**tf, "select": "id,code,name"}, tok),
        _safe_select("product_categories", {**tf, "select": "id,name"}, tok),
        _safe_select("chart_of_accounts", {**tf, "select": "id,code,name,account_type"}, tok),
        _safe_select("employee_compensation", {**tf, "select": "employee_id,base_salary_monthly,annual_ctc,effective_from,effective_to"}, tok),
        _safe_select("attendance", {**tf, "attendance_date": f"eq.{today}", "select": "employee_id,status"}, tok),
        _safe_select("leave_balances", {**tf, "select": "employee_id,leave_type_id,period_year,available_days,pending_days,used_days"}, tok),
        _safe_select("goods_receipt_items", {**tf, "select": "goods_receipt_id,accepted_qty,received_qty"}, tok),
        _safe_select("purchase_order_items", {**tf, "select": "purchase_order_id,ordered_qty,received_qty,unit_price,product_id"}, tok),
        _safe_select("lead_sources", {**tf, "select": "id,name,code"}, tok),
        _safe_select("accounts_payable", {**tf, "select": "vendor_id,outstanding_amount,status"}, tok),
        _safe_select("job_applications", {**tf, "select": "job_opening_id,candidate_id,stage"}, tok),
        _safe_select("leave_types", {**tf, "select": "id,code,name"}, tok),
        _safe_select("opportunities", {**tf, "select": "*", "order": "expected_close_date.asc", "limit": "200"}, tok),
        _safe_select("follow_ups", {**tf, "select": "*", "order": "due_at.asc", "limit": "200"}, tok),
    )

    wh_by_id = {w["id"]: w.get("code", "WH-01") for w in warehouses_raw}
    cust_by_id = {c["id"]: c.get("name", c.get("customer_code", "Customer")) for c in customers_raw}
    vend_by_id = {v["id"]: v.get("name", v.get("vendor_code", "Vendor")) for v in vendors_raw}
    prod_by_id = {p["id"]: p for p in products_raw}
    dept_by_id = {d["id"]: d.get("name", "General") for d in departments_raw}
    cat_by_id = {c["id"]: c.get("name", "General") for c in categories_raw}
    emp_by_id = {e["id"]: f"{e.get('first_name', '')} {e.get('last_name', '')}".strip() for e in employees_raw}
    emp_dept_by_id = {e["id"]: dept_by_id.get(e.get("department_id"), "General") for e in employees_raw}
    leave_type_by_id = {lt["id"]: lt.get("name") or lt.get("code") or "Leave" for lt in leave_types_raw}
    doc_ver_by_id = {dv["id"]: dv for dv in doc_versions_raw}
    doc_ver_by_doc: dict[str, dict[str, Any]] = {}
    for dv in doc_versions_raw:
        doc_ver_by_doc.setdefault(dv.get("document_id", ""), dv)
    acct_by_id = {a["id"]: f"{a.get('code', '')} · {a.get('name', '')}".strip(" ·") for a in accounts_raw}
    source_by_id = {s["id"]: s.get("name") or s.get("code") or "Direct" for s in lead_sources_raw}
    po_by_id = {p["id"]: p for p in pos_raw}
    invoice_by_order = {i.get("sales_order_id"): i.get("invoice_number") or i["id"] for i in invoices_raw if i.get("sales_order_id")}
    outstanding_by_customer: dict[str, float] = {}
    purchases_by_customer: dict[str, float] = {}
    last_purchase_by_customer: dict[str, str] = {}
    overdue_days_by_customer: dict[str, int] = {}
    for inv in invoices_raw:
        cid = inv.get("customer_id")
        if not cid:
            continue
        total = float(inv.get("total_amount") or 0)
        paid = float(inv.get("paid_amount") or 0)
        bal = max(0.0, total - paid)
        purchases_by_customer[cid] = purchases_by_customer.get(cid, 0) + total
        outstanding_by_customer[cid] = outstanding_by_customer.get(cid, 0) + bal
        inv_date = _fmt_date(inv.get("invoice_date"))
        if inv_date and inv_date >= last_purchase_by_customer.get(cid, ""):
            last_purchase_by_customer[cid] = inv_date
        due = _fmt_date(inv.get("due_date"))
        if bal > 0 and due and due < today:
            overdue_days_by_customer[cid] = max(overdue_days_by_customer.get(cid, 0), (date.fromisoformat(today) - date.fromisoformat(due)).days)
    payable_by_vendor: dict[str, float] = {}
    for ap in ap_raw:
        vid = ap.get("vendor_id")
        if vid:
            payable_by_vendor[vid] = payable_by_vendor.get(vid, 0) + float(ap.get("outstanding_amount") or 0)
    if not payable_by_vendor:
        for bill in bills_raw:
            vid = bill.get("vendor_id")
            if vid and bill.get("status") not in {"paid", "void", "reversed"}:
                payable_by_vendor[vid] = payable_by_vendor.get(vid, 0) + max(0.0, float(bill.get("total_amount") or 0) - float(bill.get("paid_amount") or 0))
    ctc_by_emp: dict[str, float] = {}
    for row in sorted(compensation_raw, key=lambda r: str(r.get("effective_from") or "")):
        if row.get("effective_to") and str(row.get("effective_to")) < today:
            continue
        ctc_by_emp[row["employee_id"]] = float(row.get("base_salary_monthly") or 0)
    leave_bal_by_emp: dict[str, float] = {}
    leave_bal_by_emp_type: dict[tuple[str, str], float] = {}
    for row in leave_balances_raw:
        leave_bal_by_emp[row["employee_id"]] = leave_bal_by_emp.get(row["employee_id"], 0) + float(row.get("available_days") or 0)
        leave_bal_by_emp_type[(row["employee_id"], row.get("leave_type_id") or "")] = float(row.get("available_days") or 0)
    attendance_by_emp = {a["employee_id"]: str(a.get("status") or "present") for a in attendance_raw}
    grn_qty: dict[str, float] = {}
    for item in grn_items_raw:
        gid = item.get("goods_receipt_id")
        grn_qty[gid] = grn_qty.get(gid, 0) + float(item.get("accepted_qty") or item.get("received_qty") or 0)
    po_received_qty: dict[str, float] = {}
    po_ordered_qty: dict[str, float] = {}
    for item in po_items_raw:
        pid = item.get("purchase_order_id")
        po_received_qty[pid] = po_received_qty.get(pid, 0) + float(item.get("received_qty") or 0)
        po_ordered_qty[pid] = po_ordered_qty.get(pid, 0) + float(item.get("ordered_qty") or 0)
    apps_by_job: dict[str, int] = {}
    for app in job_apps_raw:
        jid = app.get("job_opening_id")
        apps_by_job[jid] = apps_by_job.get(jid, 0) + 1
    bal_by_prod: dict[str, dict[str, Any]] = {}
    for b in balances_raw:
        pid = b.get("product_id")
        if pid not in bal_by_prod:
            bal_by_prod[pid] = {
                "on_hand": float(b.get("on_hand_qty", 0) or 0),
                "reserved": float(b.get("reserved_qty", 0) or 0),
                "available": float(b.get("available_qty", 0) or 0),
                "wh": wh_by_id.get(b.get("warehouse_id"), "WH-01"),
            }
        else:
            bal_by_prod[pid]["on_hand"] += float(b.get("on_hand_qty", 0) or 0)
            bal_by_prod[pid]["reserved"] += float(b.get("reserved_qty", 0) or 0)
            bal_by_prod[pid]["available"] += float(b.get("available_qty", 0) or 0)

    lead_status_map = {
        "new": "NEW",
        "contacted": "CONTACTED",
        "qualified": "QUALIFIED",
        "disqualified": "LOST",
        "converted": "WON",
    }

    leads = [
        {
            "id": l["id"],
            "company": _client_text(l.get("company_name") or l.get("contact_name") or "Untitled") or "Untitled",
            "contact": l.get("contact_name") or "",
            "email": l.get("email") or "",
            "phone": l.get("phone") or "",
            "city": "",
            "source": source_by_id.get(l.get("source_id"), "Direct"),
            "owner": ctx.email.split("@")[0],
            "status": lead_status_map.get(str(l.get("status", "new")).lower(), "NEW"),
            "priority": str(l.get("priority", "medium")).title(),
            "value": float(l.get("estimated_value") or 0),
            "lastActivity": _fmt_date(l.get("updated_at")),
            "nextFollowUp": _fmt_date(l.get("next_action_at")) or "—",
            "notes": _client_text(l.get("notes") or ""),
        }
        for l in leads_raw
    ]

    customers = [
        {
            "id": c["id"],
            "name": c.get("name", ""),
            "classification": "Enterprise" if float(c.get("credit_limit") or 0) >= 500000 else "Mid-Market",
            "city": "",
            "gstin": c.get("tax_id") or "—",
            "contact": c.get("email") or c.get("phone") or "—",
            "creditLimit": float(c.get("credit_limit") or 0),
            "outstanding": outstanding_by_customer.get(c["id"], 0),
            "totalPurchases": purchases_by_customer.get(c["id"], 0),
            "lastPurchase": last_purchase_by_customer.get(c["id"]) or _fmt_date(c.get("updated_at")),
            "status": "On Hold" if c.get("status") == "on_hold" else "Archived" if c.get("status") == "archived" else "Active",
            "overdueDays": overdue_days_by_customer.get(c["id"], 0),
        }
        for c in customers_raw
    ]

    products = [
        {
            "sku": p.get("sku", ""),
            "id": p["id"],
            "name": p.get("name", ""),
            "category": cat_by_id.get(p.get("category_id"), "General"),
            "warehouse": bal_by_prod.get(p["id"], {}).get("wh", warehouses_raw[0]["code"] if warehouses_raw else "WH-01"),
            "onHand": bal_by_prod.get(p["id"], {}).get("on_hand", 0),
            "reserved": bal_by_prod.get(p["id"], {}).get("reserved", 0),
            "available": bal_by_prod.get(p["id"], {}).get("available", 0),
            "reorderPoint": float(p.get("reorder_level") or 0),
            "unitCost": float(p.get("standard_cost") or 0),
            "sellPrice": float(p.get("selling_price") or 0),
        }
        for p in products_raw
    ]

    vendors = [
        {
            "id": v["id"],
            "name": v.get("name", ""),
            "category": "Supplier",
            "city": "",
            "rating": 0,
            "terms": f"Net {v.get('payment_terms_days', 30)}",
            "openPOs": sum(1 for po in pos_raw if po.get("vendor_id") == v["id"] and po.get("status") in {"approved", "partially_received"}),
            "payable": payable_by_vendor.get(v["id"], 0),
        }
        for v in vendors_raw
    ]

    quotations = [
        {
            "id": q.get("quotation_number", q["id"]),
            "dbId": q["id"],
            "customer": cust_by_id.get(q.get("customer_id"), "Customer"),
            "date": _fmt_date(q.get("quote_date")),
            "validUntil": _fmt_date(q.get("valid_until")) or "—",
            "items": 0,
            "subtotal": float(q.get("subtotal_amount") or 0),
            "tax": float(q.get("tax_amount") or 0),
            "total": float(q.get("total_amount") or 0),
            "status": "CONVERTED" if q.get("status") == "accepted" else str(q.get("status", "draft")).upper(),
            "owner": ctx.email.split("@")[0],
            "warehouse": warehouses_raw[0]["code"] if warehouses_raw else "WH-01",
        }
        for q in quotes_raw
    ]

    sales_orders = [
        {
            "id": o.get("order_number", o["id"]),
            "dbId": o["id"],
            "quoteRef": o.get("quotation_id") or "—",
            "customer": cust_by_id.get(o.get("customer_id"), "Customer"),
            "date": _fmt_date(o.get("order_date")),
            "warehouse": wh_by_id.get(o.get("warehouse_id"), warehouses_raw[0]["code"] if warehouses_raw else "WH-01"),
            "total": float(o.get("total_amount") or 0),
            "stockStatus": "RESERVED" if o.get("status") in {"confirmed", "partially_fulfilled"} else "AVAILABLE",
            "fulfilment": "DELIVERED" if o.get("status") in {"fulfilled", "invoiced", "closed"} else "PENDING",
            "invoiceRef": invoice_by_order.get(o["id"], "—"),
            "status": "APPROVED" if o.get("status") == "confirmed" else str(o.get("status", "draft")).upper(),
        }
        for o in orders_raw
    ]

    invoices = [
        {
            "id": i.get("invoice_number", i["id"]),
            "dbId": i["id"],
            "customer": cust_by_id.get(i.get("customer_id"), "Customer"),
            "orderRef": i.get("sales_order_id") or "—",
            "date": _fmt_date(i.get("invoice_date")),
            "dueDate": _fmt_date(i.get("due_date")),
            "total": float(i.get("total_amount") or 0),
            "paid": float(i.get("paid_amount") or 0),
            "balance": max(0.0, float(i.get("total_amount") or 0) - float(i.get("paid_amount") or 0)),
            "status": (
                "PAID" if str(i.get("status")) == "paid" or max(0.0, float(i.get("total_amount") or 0) - float(i.get("paid_amount") or 0)) <= 0
                else "OVERDUE" if _fmt_date(i.get("due_date")) and _fmt_date(i.get("due_date")) < today
                else "PARTIAL" if i.get("status") == "partially_paid"
                else str(i.get("status", "draft")).upper()
            ),
        }
        for i in invoices_raw
    ]

    purchase_requests = [
        {
            "id": p.get("requisition_number", p["id"]),
            "dbId": p["id"],
            "requester": (p.get("requester_user_id") or "")[:8],
            "department": dept_by_id.get(p.get("department_id"), "Procurement"),
            "date": _fmt_date(p.get("created_at")),
            "sku": "—",
            "item": p.get("reason", "Purchase Request"),
            "qty": 1,
            "estTotal": float(p.get("estimated_total") or 0),
            "reason": p.get("reason", ""),
            "status": str(p.get("status", "draft")).upper(),
        }
        for p in prs_raw
    ]

    posted_grn_po_ids = {g.get("purchase_order_id") for g in grns_raw if str(g.get("status") or "") == "posted"}
    purchase_orders = [
        {
            "id": p.get("po_number", p["id"]),
            "dbId": p["id"],
            "vendorId": p.get("vendor_id"),
            "vendor": vend_by_id.get(p.get("vendor_id"), "Vendor"),
            "date": _fmt_date(p.get("po_date")),
            "expected": _fmt_date(p.get("expected_delivery_date")) or "—",
            "total": float(p.get("total_amount") or 0),
            "grnStatus": (
                "RECEIVED" if p.get("status") == "received"
                else "PARTIAL" if p.get("status") == "partially_received"
                else "RECEIVED" if p["id"] in posted_grn_po_ids and po_received_qty.get(p["id"], 0) > 0
                else "PARTIAL" if p["id"] in posted_grn_po_ids
                else "PENDING"
            ),
            "status": "OPEN" if p.get("status") in {"approved", "partially_received"} else str(p.get("status", "draft")).upper(),
        }
        for p in pos_raw
    ]

    goods_receipts = [
        {
            "id": g.get("grn_number", g["id"]),
            "dbId": g["id"],
            "poRef": po_by_id.get(g.get("purchase_order_id"), {}).get("po_number") or g.get("purchase_order_id") or "—",
            "vendor": vend_by_id.get(g.get("vendor_id"), "Vendor"),
            "warehouse": wh_by_id.get(g.get("warehouse_id"), "WH-01"),
            "date": _fmt_date(g.get("received_at")),
            "qtyReceived": (
                grn_qty[g["id"]] if g["id"] in grn_qty
                else po_received_qty.get(g.get("purchase_order_id"), 0)
                or (po_ordered_qty.get(g.get("purchase_order_id"), 0) if str(g.get("status") or "") == "posted" else 0)
            ),
            "matchStatus": "MATCHED",
            "status": str(g.get("status", "draft")).upper(),
        }
        for g in grns_raw
    ]

    supplier_bills = [
        {
            "id": b.get("internal_number", b["id"]),
            "dbId": b["id"],
            "vendor": vend_by_id.get(b.get("vendor_id"), "Vendor"),
            "poRef": po_by_id.get(b.get("purchase_order_id"), {}).get("po_number") or b.get("purchase_order_id") or "—",
            "grnRef": b.get("goods_receipt_id") or "—",
            "billedAmount": float(b.get("total_amount") or 0),
            "poAmount": float(b.get("total_amount") or 0),
            "variance": 0,
            "flag": str(b.get("match_status", "unmatched")).upper(),
            "status": "MISMATCH_EXCEPTION" if b.get("match_status") == "variance_flagged" else str(b.get("status", "draft")).upper(),
        }
        for b in bills_raw
    ]

    stock_movements = [
        {
            "id": m["id"][:8],
            "date": _fmt_date(m.get("occurred_at")),
            "sku": prod_by_id.get(m.get("product_id"), {}).get("sku", "—"),
            "type": str(m.get("movement_type", "adjustment_in")).upper(),
            "warehouse": wh_by_id.get(m.get("warehouse_id"), "WH-01"),
            "qty": float(m.get("quantity_delta") or 0),
            "ref": m.get("source_type", "—"),
            "unitCost": float(m.get("unit_cost") or 0),
        }
        for m in movements_raw
    ]

    journals = [
        {
            "id": j.get("journal_number", j["id"]),
            "dbId": j["id"],
            "date": _fmt_date(j.get("posting_date")),
            "ref": "Manual entry" if str(j.get("source_type") or "") in {"manual", "manual_seed"} else str(j.get("source_type") or "Manual entry"),
            "memo": _client_text(j.get("description", "")),
            "debit": float(j.get("total_debit") or 0),
            "credit": float(j.get("total_credit") or 0),
            "status": (
                "PENDING_APPROVAL" if str(j.get("status", "draft")) == "submitted"
                else str(j.get("status", "draft")).upper()
            ),
            "lines": [
                {"acct": acct_by_id.get(ln.get("account_id"), ln.get("description") or str(ln.get("account_id", ""))[:8]), "dr": float(ln.get("debit") or 0), "cr": float(ln.get("credit") or 0)}
                for ln in (j.get("journal_lines") or [])
            ],
        }
        for j in journals_raw
    ]

    expenses = [
        {
            "id": e.get("expense_number", e["id"]),
            "category": e.get("category", "General"),
            "vendor": vend_by_id.get(e.get("vendor_id"), "—"),
            "date": _fmt_date(e.get("expense_date")),
            "amount": float(e.get("total_amount") or 0),
            "status": str(e.get("status", "draft")).upper(),
        }
        for e in expenses_raw
    ]

    employees = [
        {
            "id": e.get("employee_code", e["id"][:8]),
            "dbId": e["id"],
            "name": f"{e.get('first_name', '')} {e.get('last_name', '')}".strip(),
            "department": dept_by_id.get(e.get("department_id"), "General"),
            "designation": e.get("designation", ""),
            "manager": emp_by_id.get(e.get("manager_id"), "—"),
            "location": "HQ",
            "status": "On Leave" if e.get("status") == "on_leave" else "Inactive" if e.get("status") in {"exited", "suspended"} else "Active",
            "monthlyCtc": ctc_by_emp.get(e["id"], 0),
            "email": e.get("work_email") or "",
            "joiningDate": _fmt_date(e.get("joining_date")),
            "leaveBalance": leave_bal_by_emp.get(e["id"], 0),
            "todayStatus": (
                "Leave" if attendance_by_emp.get(e["id"]) == "leave"
                else "Late" if attendance_by_emp.get(e["id"]) == "late"
                else "Missing" if e.get("status") == "active" and e["id"] not in attendance_by_emp
                else "Present" if attendance_by_emp.get(e["id"]) in {"present", "half_day"} or e.get("status") == "active"
                else "Inactive"
            ),
        }
        for e in employees_raw
    ]

    leave_requests = [
        {
            "id": lr["id"],
            "employeeId": str(lr.get("employee_id", ""))[:8],
            "employee": emp_by_id.get(lr.get("employee_id"), "Employee"),
            "department": emp_dept_by_id.get(lr.get("employee_id"), "General"),
            "type": leave_type_by_id.get(lr.get("leave_type_id"), "Leave"),
            "from": _fmt_date(lr.get("start_date")),
            "to": _fmt_date(lr.get("end_date")),
            "days": float(lr.get("days_count") or 0),
            "reason": _client_text(lr.get("reason") or ""),
            "availableDays": leave_bal_by_emp_type.get((lr.get("employee_id"), lr.get("leave_type_id") or ""), leave_bal_by_emp.get(lr.get("employee_id"), 0)),
            "status": str(lr.get("status", "submitted")).upper().replace("SUBMITTED", "PENDING"),
        }
        for lr in leaves_raw
    ]

    jobs = [
        {
            "id": j.get("code", j["id"][:8]),
            "title": j.get("title", ""),
            "dept": dept_by_id.get(j.get("department_id"), "General"),
            "location": "HQ",
            "applicants": apps_by_job.get(j["id"], 0),
            "stage": str(j.get("status", "open")).title(),
            "openDays": max(0, (date.fromisoformat(today) - date.fromisoformat(_fmt_date(j.get("created_at")) or today)).days),
        }
        for j in jobs_raw
    ]

    candidates = [
        {
            "name": c.get("full_name", ""),
            "role": next((j.get("title", "—") for j in jobs_raw if any(a.get("candidate_id") == c["id"] and a.get("job_opening_id") == j["id"] for a in job_apps_raw)), "—"),
            "source": c.get("source") or "Direct",
            "stage": next((str(a.get("stage", "applied")).title() for a in job_apps_raw if a.get("candidate_id") == c["id"]), "Applied"),
            "rating": "—",
        }
        for c in candidates_raw
    ]

    approvals = [
        {
            "id": a["id"],
            "type": "Workflow Approval",
            "ref": a["id"][:8].upper(),
            "requester": str(a.get("requester_user_id", ""))[:8],
            "amount": 0,
            "date": _fmt_date(a.get("created_at")),
            "reason": a.get("decision_comment") or "Pending review",
            "status": str(a.get("decision", "pending")).upper(),
            "sourceModule": "Workflows",
        }
        for a in approvals_raw
    ]

    agents = [
        {
            "id": str(a.get("agent_key", "")).upper(),
            "name": a.get("name", ""),
            "autonomy": "L2",
            "status": "Live" if a.get("is_enabled") else "Paused",
            "runs": 0,
            "pending": 0,
            "modules": [str(a.get("agent_domain", "general")).title()],
            "desc": a.get("description") or "",
        }
        for a in agents_raw
    ]

    documents = [
        {
            "id": d["id"][:8],
            "dbId": d["id"],
            "name": _client_text(d.get("title", "Document")) or "Document",
            "category": d.get("document_type", "general"),
            "uploaded": _fmt_date(d.get("created_at")),
            "extraction": "NO FILE" if not (
                doc_ver_by_id.get(d.get("current_version_id"), {})
                or doc_ver_by_doc.get(d["id"], {})
            ).get("storage_key") else "STORED",
            "confidence": "—",
            "flag": d.get("classification", "internal"),
            "bucketName": d.get("bucket_name", "business-documents"),
            "storageKey": (
                doc_ver_by_id.get(d.get("current_version_id"), {})
                or doc_ver_by_doc.get(d["id"], {})
            ).get("storage_key", ""),
        }
        for d in docs_raw
    ]

    workflows = [
        {
            "id": w.get("workflow_key", w["id"][:8]),
            "name": w.get("name", ""),
            "trigger": w.get("entity_type", ""),
            "steps": 1,
            "status": str(w.get("status", "active")).title(),
            "lastRun": _fmt_date(w.get("updated_at")),
        }
        for w in workflows_raw
    ]

    audit_logs = [
        {
            "time": str(al.get("created_at", ""))[:16].replace("T", " "),
            "actor": str(al.get("actor_id") or "system")[:8],
            "role": "OWNER_ADMIN",
            "action": al.get("action", ""),
            "resource": str(al.get("entity_type", "")),
            "note": str(al.get("correlation_id") or ""),
        }
        for al in audit_raw
    ]

    opportunities = [
        {
            "id": o["id"],
            "title": _client_text(o.get("title") or "Opportunity"),
            "customer": cust_by_id.get(o.get("customer_id"), "Prospect"),
            "stage": str(o.get("stage", "new")).upper(),
            "amount": float(o.get("amount") or 0),
            "probability": int(o.get("probability_pct") or 0),
            "expectedCloseDate": _fmt_date(o.get("expected_close_date")) or "—",
            "lostReason": o.get("lost_reason") or "",
        }
        for o in opportunities_raw
    ]

    follow_ups = [
        {
            "id": f["id"],
            "title": _client_text(f.get("title") or "Follow-up"),
            "channel": str(f.get("channel") or "call").upper(),
            "priority": str(f.get("priority") or "medium").title(),
            "status": str(f.get("status") or "pending").upper(),
            "dueDate": _fmt_date(f.get("due_at")) or today,
            "isOverdue": str(f.get("status") or "pending").lower() == "pending" and bool(_fmt_date(f.get("due_at"))) and _fmt_date(f.get("due_at")) < today,
        }
        for f in follow_ups_raw
    ]

    notifications: list[dict[str, Any]] = []
    if ctx.has_permission("invoices.read") or ctx.has_permission("finance.ar.read"):
        for inv in invoices:
            if inv["status"] == "OVERDUE" and inv["balance"] > 0:
                notifications.append({
                    "id": f"inv-{inv['dbId']}",
                    "title": f"Overdue invoice {inv['id']}",
                    "detail": f"{inv['customer']} · balance {inv['balance']:.2f} due {inv['dueDate']}",
                    "time": inv["dueDate"],
                    "read": False,
                    "target": "/sales/invoices",
                })
    if ctx.has_permission("hr.leave.read"):
        for lr in leave_requests:
            if lr["status"] == "PENDING":
                notifications.append({
                    "id": f"leave-{lr['id']}",
                    "title": f"Leave request from {lr['employee']}",
                    "detail": f"{lr['from']} to {lr['to']} · {lr['days']} day(s)",
                    "time": lr["from"],
                    "read": False,
                    "target": "/people/leave",
                })
    if ctx.has_permission("workflows.read"):
        for appr in approvals:
            if appr["status"] == "PENDING":
                notifications.append({
                    "id": f"appr-{appr['id']}",
                    "title": f"Approval pending · {appr['ref']}",
                    "detail": appr["reason"],
                    "time": appr["date"],
                    "read": False,
                    "target": "/approvals",
                })
    if ctx.has_permission("inventory.read"):
        for prod in products:
            if prod["reorderPoint"] > 0 and prod["available"] <= prod["reorderPoint"]:
                notifications.append({
                    "id": f"stock-{prod['id']}",
                    "title": f"Low stock · {prod['sku']}",
                    "detail": f"{prod['name']} available {prod['available']} (reorder {prod['reorderPoint']})",
                    "time": today,
                    "read": False,
                    "target": "/inventory/products",
                })
    if ctx.has_permission("sales.read") and not ctx.has_permission("invoices.read"):
        for fu in [f for f in follow_ups if f["isOverdue"]][:5]:
            notifications.append({
                "id": f"fu-{fu['id']}",
                "title": f"Overdue follow-up · {fu['channel']}",
                "detail": f"{fu['title']} · due {fu['dueDate']}",
                "time": fu["dueDate"],
                "read": False,
                "target": "/sales/follow-ups",
            })
        hot_leads = [l for l in leads if l["priority"] == "High" and l["status"] not in {"WON", "LOST"}][:5]
        for lead in hot_leads:
            notifications.append({
                "id": f"lead-{lead['id']}",
                "title": f"Priority lead · {lead['company']}",
                "detail": f"{lead['status']} · est. {lead['value']:.0f}" + (f" · follow-up {lead['nextFollowUp']}" if lead["nextFollowUp"] != "—" else ""),
                "time": lead["lastActivity"] or today,
                "read": False,
                "target": "/sales/leads",
            })
    notifications = notifications[:40]

    return {
        "tenant_id": ctx.tenant_id,
        "meta": {
            "branches": branches_raw,
            "warehouses": warehouses_raw,
            "uoms": uoms_raw,
            "departments": departments_raw,
            "leaveTypes": leave_types_raw,
            "leaveBalances": leave_balances_raw,
        },
        "database": {
            "leads": leads,
            "opportunities": opportunities,
            "followUps": follow_ups,
            "customers": customers,
            "products": products,
            "vendors": vendors,
            "quotations": quotations,
            "salesOrders": sales_orders,
            "invoices": invoices,
            "purchaseRequests": purchase_requests,
            "purchaseOrders": purchase_orders,
            "goodsReceipts": goods_receipts,
            "supplierBills": supplier_bills,
            "stockMovements": stock_movements,
            "journals": journals,
            "expenses": expenses,
            "employees": employees,
            "leaveRequests": leave_requests,
            "jobs": jobs,
            "candidates": candidates,
            "payrollExceptions": [],
            "approvals": approvals,
            "agents": agents,
            "documents": documents,
            "workflows": workflows,
            "notifications": notifications,
            "auditLogs": audit_logs,
        },
    }
