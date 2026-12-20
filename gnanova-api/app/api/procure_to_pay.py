from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.errors import DomainError
from app.core.idempotency import check_idempotency, store_idempotency
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client
from app.services.agent_tools import evaluate_three_way_match
from app.services.approval_workflow import close_related_approval, open_approval

router = APIRouter(prefix="/procurement", tags=["Procure-to-Pay"])


class CreatePRPayload(BaseModel):
    branch_id: str
    requisition_number: str = Field(min_length=2, max_length=60)
    reason: str = Field(min_length=3, max_length=300)
    estimated_total: Decimal = Field(default=Decimal("0"), ge=0)
    required_by_date: date | None = None


class CreateSupplierInvoicePayload(BaseModel):
    branch_id: str
    vendor_id: str
    purchase_order_id: str
    goods_receipt_id: str | None = None
    internal_number: str = Field(min_length=2, max_length=60)
    supplier_invoice_number: str = Field(min_length=1, max_length=80)
    invoice_date: date
    due_date: date
    po_amount: Decimal = Field(ge=0)
    grn_amount: Decimal = Field(ge=0)
    subtotal_amount: Decimal = Field(ge=0)
    tax_amount: Decimal = Field(default=Decimal("0"), ge=0)


@router.post("/requisitions", status_code=201)
async def create_requisition(
    payload: CreatePRPayload,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(require_permission("procurement.request")),
) -> dict:
    cached = await check_idempotency(ctx, "procurement.create_pr", idempotency_key)
    if cached:
        return cached

    pr = await supabase_client.insert(
        "purchase_requisitions",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": payload.branch_id,
            "requisition_number": payload.requisition_number,
            "requester_user_id": ctx.user_id,
            "required_by_date": payload.required_by_date.isoformat() if payload.required_by_date else None,
            "reason": payload.reason,
            "estimated_total": str(payload.estimated_total),
            "status": "submitted",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="PR_CREATED", entity_type="purchase_requisitions", entity_id=pr["id"], after_state={"requisition_number": payload.requisition_number, "estimated_total": str(payload.estimated_total)})
    await store_idempotency(ctx, "procurement.create_pr", idempotency_key, payload.model_dump(mode="json"), pr, resource_type="purchase_requisitions", resource_id=pr["id"])
    return pr


@router.post("/supplier-invoices", status_code=201)
async def create_supplier_invoice_with_match(
    payload: CreateSupplierInvoicePayload,
    ctx: AuthContext = Depends(require_permission("finance.ap.write")),
) -> dict:
    """
    Creates an AP supplier invoice and runs 3-way match validation (PO vs GRN vs Bill).
    Mismatches are flagged `variance_flagged` and routed for override approval.
    """
    if payload.due_date < payload.invoice_date:
        raise DomainError("INVALID_DATES", "due_date cannot be earlier than invoice_date.", status_code=400)

    total = payload.subtotal_amount + payload.tax_amount
    match = evaluate_three_way_match(payload.po_amount, payload.grn_amount, total)

    bill = await supabase_client.insert(
        "supplier_invoices",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": payload.branch_id,
            "vendor_id": payload.vendor_id,
            "purchase_order_id": payload.purchase_order_id,
            "goods_receipt_id": payload.goods_receipt_id,
            "internal_number": payload.internal_number,
            "supplier_invoice_number": payload.supplier_invoice_number,
            "invoice_date": payload.invoice_date.isoformat(),
            "due_date": payload.due_date.isoformat(),
            "subtotal_amount": str(payload.subtotal_amount),
            "tax_amount": str(payload.tax_amount),
            "total_amount": str(total),
            "match_status": match["match_status"],
            "status": "draft" if match["requires_override_approval"] else "submitted",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="SUPPLIER_INVOICE_CREATED", entity_type="supplier_invoices", entity_id=bill["id"], after_state={"match_status": match["match_status"], "variance_vs_po": match["variance_vs_po"]})
    ap_status = "disputed" if match["requires_override_approval"] else "open"
    try:
        await supabase_client.insert(
            "accounts_payable",
            {
                "tenant_id": ctx.tenant_id,
                "branch_id": payload.branch_id,
                "vendor_id": payload.vendor_id,
                "supplier_invoice_id": bill["id"],
                "invoice_date": payload.invoice_date.isoformat(),
                "due_date": payload.due_date.isoformat(),
                "original_amount": str(total),
                "settled_amount": "0",
                "status": ap_status,
            },
            access_token=ctx.access_token,
        )
    except Exception as exc:
        await supabase_client.update(
            "supplier_invoices",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{bill['id']}"},
            {"status": "cancelled", "updated_by": ctx.user_id},
            access_token=ctx.access_token,
        )
        raise DomainError("AP_POST_FAILED", "Supplier invoice was cancelled because the payable row could not be created.", status_code=500) from exc
    return {"supplier_invoice": bill, "three_way_match": match}


class POLineInput(BaseModel):
    product_id: str
    ordered_qty: Decimal = Field(gt=0)
    unit_price: Decimal = Field(ge=0)


class CreatePOPayload(BaseModel):
    branch_id: str
    warehouse_id: str
    vendor_id: str
    purchase_requisition_id: str | None = None
    po_number: str = Field(min_length=2, max_length=60)
    expected_delivery_date: date | None = None
    notes: str | None = None
    items: list[POLineInput] = Field(min_length=1)


class GRNLineInput(BaseModel):
    purchase_order_item_id: str
    received_qty: Decimal = Field(gt=0)
    accepted_qty: Decimal | None = None
    rejected_qty: Decimal = Field(default=Decimal("0"), ge=0)


class CreateGRNPayload(BaseModel):
    purchase_order_id: str
    warehouse_id: str | None = None
    grn_number: str = Field(min_length=2, max_length=60)
    vendor_challan_no: str | None = None
    notes: str | None = None
    items: list[GRNLineInput] = Field(min_length=1)


class RecordAPPaymentPayload(BaseModel):
    amount: Decimal = Field(gt=0)
    payment_method: str = Field(default="bank_transfer")
    payment_number: str | None = None
    reference_number: str | None = None


@router.get("/orders/{po_id}")
async def get_purchase_order(po_id: str, ctx: AuthContext = Depends(require_permission("procurement.read"))) -> dict:
    rows = await supabase_client.select(
        "purchase_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{po_id}", "select": "*,purchase_order_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        rows = await supabase_client.select(
            "purchase_orders",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "po_number": f"eq.{po_id}", "select": "*,purchase_order_items(*)"},
            access_token=ctx.access_token,
        )
    if not rows:
        raise DomainError("NOT_FOUND", "Purchase order not found.", status_code=404)
    return rows[0]


@router.post("/orders", status_code=201)
async def create_purchase_order(
    payload: CreatePOPayload,
    ctx: AuthContext = Depends(require_permission("procurement.manage")),
) -> dict:
    products = await supabase_client.select(
        "products",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,base_uom_id,standard_cost"},
        access_token=ctx.access_token,
    )
    prod_by_id = {p["id"]: p for p in products}
    subtotal = Decimal("0")
    prepared: list[dict] = []
    for idx, line in enumerate(payload.items, start=1):
        prod = prod_by_id.get(line.product_id)
        if not prod:
            raise DomainError("PRODUCT_NOT_FOUND", f"Product {line.product_id} not found.", status_code=404)
        line_total = (line.ordered_qty * line.unit_price).quantize(Decimal("0.01"))
        subtotal += line_total
        prepared.append({
            "line_no": idx,
            "product_id": line.product_id,
            "uom_id": prod["base_uom_id"],
            "ordered_qty": str(line.ordered_qty),
            "unit_price": str(line.unit_price),
            "line_total": str(line_total),
        })

    po = await supabase_client.insert(
        "purchase_orders",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": payload.branch_id,
            "warehouse_id": payload.warehouse_id,
            "vendor_id": payload.vendor_id,
            "purchase_requisition_id": payload.purchase_requisition_id,
            "po_number": payload.po_number.strip().upper(),
            "po_date": date.today().isoformat(),
            "expected_delivery_date": payload.expected_delivery_date.isoformat() if payload.expected_delivery_date else None,
            "subtotal_amount": str(subtotal),
            "tax_amount": "0",
            "total_amount": str(subtotal),
            "status": "submitted",
            "notes": payload.notes,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for line in prepared:
        await supabase_client.insert(
            "purchase_order_items",
            {"tenant_id": ctx.tenant_id, "purchase_order_id": po["id"], **line},
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="PO_CREATED", entity_type="purchase_orders", entity_id=po["id"], after_state={"po_number": po["po_number"], "total": str(subtotal)})
    await open_approval(ctx, "purchase_order", po["id"], po.get("po_number") or "Purchase order submitted")
    return po


@router.post("/orders/{po_id}/approve")
async def approve_purchase_order(
    po_id: str,
    ctx: AuthContext = Depends(require_permission("procurement.approve")),
) -> dict:
    rows = await supabase_client.select(
        "purchase_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{po_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Purchase order not found.", status_code=404)
    po = rows[0]
    if po.get("status") not in {"draft", "submitted"}:
        raise DomainError("INVALID_STATE", f"Cannot approve PO from status '{po.get('status')}'.", status_code=409)
    if po.get("created_by") and po.get("created_by") == ctx.user_id and not ctx.is_owner:
        raise DomainError("MAKER_CHECKER_BLOCKED", "Creator cannot approve their own purchase order.", status_code=403)
    updated = await supabase_client.update(
        "purchase_orders",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{po_id}"},
        {"status": "approved", "approved_by": ctx.user_id, "approved_at": datetime.now(timezone.utc).isoformat(), "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await close_related_approval(ctx, "purchase_order", po_id, "approved")
    await write_audit_log(ctx, action="PO_APPROVED", entity_type="purchase_orders", entity_id=po_id, after_state={"status": "approved"})
    return updated[0]


@router.post("/goods-receipts", status_code=201)
async def post_goods_receipt(
    payload: CreateGRNPayload,
    ctx: AuthContext = Depends(require_permission("inventory.receive")),
) -> dict:
    po_rows = await supabase_client.select(
        "purchase_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{payload.purchase_order_id}", "select": "*,purchase_order_items(*)"},
        access_token=ctx.access_token,
    )
    if not po_rows:
        raise DomainError("NOT_FOUND", "Purchase order not found.", status_code=404)
    po = po_rows[0]
    if po.get("status") not in {"approved", "partially_received"}:
        raise DomainError("INVALID_STATE", "Goods can only be received against an approved purchase order.", status_code=409)

    items_by_id = {it["id"]: it for it in po.get("purchase_order_items") or []}
    warehouse_id = payload.warehouse_id or po["warehouse_id"]
    # Validate every line before writing a receipt header, so a bad payload cannot
    # leave a posted GRN with no stock movement.
    prepared_lines: list[tuple[dict, Decimal, Decimal]] = []
    for line in payload.items:
        po_item = items_by_id.get(line.purchase_order_item_id)
        if not po_item:
            raise DomainError("PO_ITEM_NOT_FOUND", "Purchase order line not found.", status_code=404)
        accepted = line.accepted_qty if line.accepted_qty is not None else (line.received_qty - line.rejected_qty)
        if accepted < 0 or accepted + line.rejected_qty != line.received_qty:
            raise DomainError("INVALID_QTY", "accepted_qty + rejected_qty must equal received_qty.", status_code=400)
        remaining = Decimal(str(po_item["ordered_qty"])) - Decimal(str(po_item.get("received_qty") or 0))
        if line.received_qty > remaining:
            raise DomainError("OVER_RECEIPT", f"Received qty exceeds remaining ordered qty ({remaining}).", status_code=400)
        prepared_lines.append((po_item, accepted, line.received_qty))

    grn = await supabase_client.insert(
        "goods_receipts",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": po["branch_id"],
            "warehouse_id": warehouse_id,
            "vendor_id": po["vendor_id"],
            "purchase_order_id": po["id"],
            "grn_number": payload.grn_number.strip().upper(),
            "vendor_challan_no": payload.vendor_challan_no,
            "status": "draft",
            "notes": payload.notes,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )

    posted_items = []
    try:
        for (po_item, accepted, received_qty), line in zip(prepared_lines, payload.items):
            grn_item = await supabase_client.insert(
                "goods_receipt_items",
                {
                    "tenant_id": ctx.tenant_id,
                    "goods_receipt_id": grn["id"],
                    "purchase_order_item_id": po_item["id"],
                    "product_id": po_item["product_id"],
                    "uom_id": po_item["uom_id"],
                    "received_qty": str(received_qty),
                    "accepted_qty": str(accepted),
                    "rejected_qty": str(line.rejected_qty),
                    "unit_cost": str(po_item.get("unit_price") or 0),
                },
                access_token=ctx.access_token,
            )
            if accepted > 0:
                await supabase_client.rpc(
                    "post_stock_movement",
                    {
                        "p_tenant_id": ctx.tenant_id,
                        "p_warehouse_id": warehouse_id,
                        "p_product_id": po_item["product_id"],
                        "p_movement_type": "goods_receipt",
                        "p_quantity_delta": float(accepted),
                        "p_unit_cost": float(po_item.get("unit_price") or 0),
                        "p_source_type": "goods_receipt",
                        "p_source_id": grn["id"],
                        "p_movement_line_key": grn_item["id"],
                        "p_actor_id": ctx.user_id,
                        "p_notes": payload.notes,
                    },
                    use_service_role=True,
                )
            new_received = Decimal(str(po_item.get("received_qty") or 0)) + received_qty
            await supabase_client.update(
                "purchase_order_items",
                {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{po_item['id']}"},
                {"received_qty": str(new_received)},
                access_token=ctx.access_token,
            )
            po_item["received_qty"] = str(new_received)
            posted_items.append(grn_item)

        refreshed = await supabase_client.select(
            "purchase_order_items",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "purchase_order_id": f"eq.{po['id']}", "select": "ordered_qty,received_qty"},
            access_token=ctx.access_token,
        )
        fully = all(Decimal(str(r.get("received_qty") or 0)) >= Decimal(str(r.get("ordered_qty") or 0)) for r in refreshed) if refreshed else False
        await supabase_client.update(
            "purchase_orders",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{po['id']}"},
            {"status": "received" if fully else "partially_received", "updated_by": ctx.user_id},
            access_token=ctx.access_token,
        )
        posted = await supabase_client.update(
            "goods_receipts",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{grn['id']}"},
            {"status": "posted", "updated_by": ctx.user_id},
            access_token=ctx.access_token,
        )
        grn = posted[0] if posted else {**grn, "status": "posted"}
    except Exception:
        await supabase_client.update(
            "goods_receipts",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{grn['id']}"},
            {"status": "cancelled", "updated_by": ctx.user_id},
            access_token=ctx.access_token,
        )
        raise

    await write_audit_log(ctx, action="GRN_POSTED", entity_type="goods_receipts", entity_id=grn["id"], after_state={"po_id": po["id"], "items": len(posted_items)})
    return {"goods_receipt": grn, "items": posted_items}


@router.post("/ap/{ap_id}/payments", status_code=201)
async def record_supplier_payment(
    ap_id: str,
    payload: RecordAPPaymentPayload,
    ctx: AuthContext = Depends(require_permission("finance.ap.write")),
) -> dict:
    rows = await supabase_client.select(
        "accounts_payable",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{ap_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Accounts payable item not found.", status_code=404)
    ap = rows[0]
    outstanding = Decimal(str(ap.get("outstanding_amount") or 0))
    if payload.amount > outstanding:
        raise DomainError("PAYMENT_EXCEEDS_OUTSTANDING", f"Payment exceeds outstanding {outstanding}.", status_code=400)

    payment_number = payload.payment_number or f"SP-{date.today().strftime('%Y%m%d')}-{ap_id[:6].upper()}"
    payment = await supabase_client.insert(
        "supplier_payments",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": ap["branch_id"],
            "vendor_id": ap["vendor_id"],
            "payment_number": payment_number,
            "amount": str(payload.amount),
            "allocated_amount": str(payload.amount),
            "payment_method": payload.payment_method if payload.payment_method in {"bank_transfer", "cash", "cheque", "upi", "other"} else "bank_transfer",
            "reference_number": payload.reference_number,
            "status": "posted",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await supabase_client.insert(
        "supplier_payment_allocations",
        {
            "tenant_id": ctx.tenant_id,
            "supplier_payment_id": payment["id"],
            "supplier_invoice_id": ap["supplier_invoice_id"],
            "allocated_amount": str(payload.amount),
            "created_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    new_settled = Decimal(str(ap.get("settled_amount") or 0)) + payload.amount
    new_status = "settled" if new_settled >= Decimal(str(ap.get("original_amount") or 0)) else "partially_settled"
    updated = await supabase_client.update(
        "accounts_payable",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{ap_id}"},
        {"settled_amount": str(new_settled), "status": new_status},
        access_token=ctx.access_token,
    )
    bill_rows = await supabase_client.select(
        "supplier_invoices",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{ap['supplier_invoice_id']}", "select": "id,paid_amount,total_amount"},
        access_token=ctx.access_token,
    )
    if bill_rows:
        bill = bill_rows[0]
        new_paid = Decimal(str(bill.get("paid_amount") or 0)) + payload.amount
        bill_status = "paid" if new_paid >= Decimal(str(bill.get("total_amount") or 0)) else "partially_paid"
        await supabase_client.update(
            "supplier_invoices",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{bill['id']}"},
            {"paid_amount": str(new_paid), "status": bill_status, "updated_by": ctx.user_id},
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="AP_PAYMENT_RECORDED", entity_type="supplier_payments", entity_id=payment["id"], after_state={"ap_id": ap_id, "amount": str(payload.amount)})
    return {"payment": payment, "accounts_payable": updated[0] if updated else ap}


# ---------------------------------------------------------------------------
# RFQs & Vendor Quotation Comparison (Blueprint §3.4)
# ---------------------------------------------------------------------------
class CreateRFQQuotePayload(BaseModel):
    purchase_requisition_id: str | None = None
    vendor_id: str
    vendor_quote_ref: str = Field(min_length=2, max_length=80)
    total_amount: Decimal = Field(ge=0)
    valid_until: date | None = None
    notes: str | None = Field(default=None, max_length=400)


@router.get("/rfqs")
async def list_rfq_quotes(ctx: AuthContext = Depends(require_permission("procurement.read"))) -> dict:
    quotes = await supabase_client.select(
        "vendor_quotations",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    vendors = await supabase_client.select(
        "vendors",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,name,lead_time_days,payment_terms_days", "limit": "200"},
        access_token=ctx.access_token,
    )
    prs = await supabase_client.select(
        "purchase_requisitions",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,requisition_number", "limit": "200"},
        access_token=ctx.access_token,
    )
    vmap = {v["id"]: v for v in vendors}
    prmap = {p["id"]: p.get("requisition_number") for p in prs}
    items = [
        {
            **q,
            "vendor_name": (vmap.get(q.get("vendor_id") or "") or {}).get("name", ""),
            "lead_time_days": (vmap.get(q.get("vendor_id") or "") or {}).get("lead_time_days"),
            "payment_terms_days": (vmap.get(q.get("vendor_id") or "") or {}).get("payment_terms_days"),
            "requisition_number": prmap.get(q.get("purchase_requisition_id") or ""),
        }
        for q in quotes
    ]
    return {"items": items, "count": len(items)}


@router.post("/rfqs", status_code=201)
async def create_rfq_quote(
    payload: CreateRFQQuotePayload,
    ctx: AuthContext = Depends(require_permission("procurement.manage")),
) -> dict:
    row = await supabase_client.insert(
        "vendor_quotations",
        {
            "tenant_id": ctx.tenant_id,
            "purchase_requisition_id": payload.purchase_requisition_id or None,
            "vendor_id": payload.vendor_id,
            "vendor_quote_ref": payload.vendor_quote_ref.strip(),
            "total_amount": str(payload.total_amount),
            "valid_until": payload.valid_until.isoformat() if payload.valid_until else None,
            "status": "received",
            "notes": payload.notes,
            "created_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="RFQ_QUOTE_RECORDED", entity_type="vendor_quotations", entity_id=row["id"], after_state={"vendor_id": payload.vendor_id, "total_amount": str(payload.total_amount)})
    return row


@router.post("/rfqs/{rfq_id}/select")
async def select_rfq_quote(
    rfq_id: str,
    ctx: AuthContext = Depends(require_permission("procurement.approve")),
) -> dict:
    rows = await supabase_client.select(
        "vendor_quotations",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{rfq_id}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Vendor quotation not found.", status_code=404)
    target = rows[0]
    if target.get("purchase_requisition_id"):
        siblings = await supabase_client.select(
            "vendor_quotations",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "purchase_requisition_id": f"eq.{target['purchase_requisition_id']}", "select": "id"},
            access_token=ctx.access_token,
        )
        for sib in siblings:
            if sib["id"] != rfq_id:
                await supabase_client.update(
                    "vendor_quotations",
                    {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{sib['id']}"},
                    {"is_selected": False, "status": "rejected"},
                    access_token=ctx.access_token,
                )
    updated = await supabase_client.update(
        "vendor_quotations",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{rfq_id}"},
        {"is_selected": True, "status": "selected"},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="RFQ_QUOTE_SELECTED", entity_type="vendor_quotations", entity_id=rfq_id)
    return updated[0]
