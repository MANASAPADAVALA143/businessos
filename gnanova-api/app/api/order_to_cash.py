from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field

from app.core.audit import emit_outbox_event, write_audit_log
from app.core.errors import DomainError
from app.core.idempotency import check_idempotency, store_idempotency
from app.core.invariants import enforce_maker_checker
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client
from app.services.approval_workflow import close_related_approval, open_approval

router = APIRouter(prefix="/sales", tags=["Order-to-Cash"])


class QuotationLineInput(BaseModel):
    product_id: str | None = None
    description: str = Field(min_length=1, max_length=240)
    uom_id: str
    quantity: Decimal = Field(gt=0)
    unit_price: Decimal = Field(ge=0)
    discount_pct: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    tax_amount: Decimal = Field(default=Decimal("0"), ge=0)


class CreateQuotationPayload(BaseModel):
    branch_id: str
    customer_id: str
    quotation_number: str = Field(min_length=2, max_length=60)
    valid_until: date | None = None
    discount_threshold_pct: Decimal = Field(default=Decimal("10"), ge=0, le=100)
    items: list[QuotationLineInput] = Field(min_length=1)
    notes: str | None = None


class RecordReceiptPayload(BaseModel):
    branch_id: str
    receipt_number: str = Field(min_length=2, max_length=60)
    amount: Decimal = Field(gt=0)
    payment_method: str = "bank_transfer"
    reference_number: str | None = None


@router.post("/quotations", status_code=201)
async def create_quotation(
    payload: CreateQuotationPayload,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(require_permission("quotations.write")),
) -> dict:
    cached = await check_idempotency(ctx, "sales.create_quotation", idempotency_key)
    if cached:
        return cached

    subtotal = Decimal("0")
    discount_total = Decimal("0")
    tax_total = Decimal("0")
    max_discount = Decimal("0")

    for item in payload.items:
        line_gross = item.quantity * item.unit_price
        line_disc = (line_gross * item.discount_pct / Decimal("100")).quantize(Decimal("0.0001"))
        subtotal += line_gross
        discount_total += line_disc
        tax_total += item.tax_amount
        if item.discount_pct > max_discount:
            max_discount = item.discount_pct

    total = subtotal - discount_total + tax_total
    approval_required = max_discount > payload.discount_threshold_pct

    quote = await supabase_client.insert(
        "quotations",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": payload.branch_id,
            "customer_id": payload.customer_id,
            "quotation_number": payload.quotation_number,
            "valid_until": payload.valid_until.isoformat() if payload.valid_until else None,
            "subtotal_amount": str(subtotal),
            "discount_amount": str(discount_total),
            "discount_percent": str(max_discount),
            "tax_amount": str(tax_total),
            "total_amount": str(total),
            "approval_required": approval_required,
            "status": "draft",
            "owner_user_id": ctx.user_id,
            "notes": payload.notes,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )

    for idx, item in enumerate(payload.items, start=1):
        line_gross = item.quantity * item.unit_price
        line_disc = (line_gross * item.discount_pct / Decimal("100")).quantize(Decimal("0.0001"))
        await supabase_client.insert(
            "quotation_items",
            {
                "tenant_id": ctx.tenant_id,
                "quotation_id": quote["id"],
                "line_no": idx,
                "product_id": item.product_id,
                "description": item.description,
                "uom_id": item.uom_id,
                "quantity": str(item.quantity),
                "unit_price": str(item.unit_price),
                "discount_pct": str(item.discount_pct),
                "discount_amount": str(line_disc),
                "tax_amount": str(item.tax_amount),
                "line_total": str(line_gross - line_disc + item.tax_amount),
            },
            access_token=ctx.access_token,
        )

    await write_audit_log(ctx, action="QUOTATION_CREATED", entity_type="quotations", entity_id=quote["id"], after_state={"quotation_number": payload.quotation_number, "total": str(total), "approval_required": approval_required})
    await store_idempotency(ctx, "sales.create_quotation", idempotency_key, payload.model_dump(mode="json"), quote, resource_type="quotations", resource_id=quote["id"])
    return quote


@router.post("/quotations/{quotation_id}/submit")
async def submit_quotation(
    quotation_id: str,
    ctx: AuthContext = Depends(require_permission("quotations.write")),
) -> dict:
    rows = await supabase_client.select(
        "quotations",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{quotation_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Quotation not found.", status_code=404)
    q = rows[0]
    if q.get("status") not in {"draft", "returned"}:
        raise DomainError("INVALID_STATE", f"Cannot submit quotation while status is '{q.get('status')}'.", status_code=409)

    next_status = "submitted" if q.get("approval_required") else "approved"
    updated = await supabase_client.update(
        "quotations",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{quotation_id}"},
        {"status": next_status, "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="QUOTATION_SUBMITTED", entity_type="quotations", entity_id=quotation_id, before_state={"status": q["status"]}, after_state={"status": next_status})
    if next_status == "submitted":
        await open_approval(ctx, "quotation", quotation_id, q.get("quotation_number") or "Quotation submitted")
    return updated[0]


@router.post("/quotations/{quotation_id}/approve")
async def approve_quotation(
    quotation_id: str,
    ctx: AuthContext = Depends(require_permission("quotations.approve")),
) -> dict:
    rows = await supabase_client.select(
        "quotations",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{quotation_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Quotation not found.", status_code=404)
    q = rows[0]
    if q.get("status") != "submitted":
        raise DomainError("INVALID_STATE", "Only submitted quotations can be approved.", status_code=409)
    try:
        enforce_maker_checker(q.get("created_by") or "", ctx.user_id, True)
    except ValueError as exc:
        raise DomainError("MAKER_CHECKER_BLOCKED", str(exc), status_code=403)

    updated = await supabase_client.update(
        "quotations",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{quotation_id}"},
        {"status": "approved", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await close_related_approval(ctx, "quotation", quotation_id, "approved")
    await write_audit_log(ctx, action="QUOTATION_APPROVED", entity_type="quotations", entity_id=quotation_id, before_state={"status": "submitted"}, after_state={"status": "approved"})
    await emit_outbox_event(ctx, event_type="sales.quotation.approved", aggregate_type="quotations", aggregate_id=quotation_id, payload={"quotation_number": q["quotation_number"]})
    return updated[0]


@router.post("/quotations/{quotation_id}/convert-to-order", status_code=201)
async def convert_quotation_to_order(
    quotation_id: str,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(require_permission("sales_orders.write")),
) -> dict:
    cached = await check_idempotency(ctx, f"sales.convert_quote:{quotation_id}", idempotency_key)
    if cached:
        return cached

    rows: list = []
    try:
        import uuid as uuid_lib
        uuid_lib.UUID(str(quotation_id))
        rows = await supabase_client.select(
            "quotations",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{quotation_id}", "select": "*,quotation_items(*)"},
            access_token=ctx.access_token,
        )
    except ValueError:
        rows = []
    if not rows:
        rows = await supabase_client.select(
            "quotations",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "quotation_number": f"eq.{quotation_id}", "select": "*,quotation_items(*)"},
            access_token=ctx.access_token,
        )
    if not rows:
        raise DomainError("NOT_FOUND", "Quotation not found.", status_code=404)
    quotation_id = rows[0]["id"]
    q = rows[0]
    if q.get("status") not in {"approved", "accepted"}:
        raise DomainError("INVALID_STATE", "Only approved or accepted quotations can be converted to a sales order.", status_code=409)

    so = await supabase_client.insert(
        "sales_orders",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": q["branch_id"],
            "customer_id": q["customer_id"],
            "quotation_id": q["id"],
            "order_number": f"SO-FROM-{q['quotation_number']}",
            "currency_code": q.get("currency_code", "INR"),
            "subtotal_amount": q["subtotal_amount"],
            "discount_amount": q["discount_amount"],
            "tax_amount": q["tax_amount"],
            "total_amount": q["total_amount"],
            "status": "confirmed",
            "owner_user_id": ctx.user_id,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )

    for line in q.get("quotation_items", []):
        if not line.get("product_id"):
            continue
        await supabase_client.insert(
            "sales_order_items",
            {
                "tenant_id": ctx.tenant_id,
                "sales_order_id": so["id"],
                "quotation_item_id": line["id"],
                "line_no": line["line_no"],
                "product_id": line["product_id"],
                "description": line["description"],
                "uom_id": line["uom_id"],
                "ordered_qty": line["quantity"],
                "unit_price": line["unit_price"],
                "discount_amount": line["discount_amount"],
                "tax_amount": line["tax_amount"],
                "line_total": line["line_total"],
            },
            access_token=ctx.access_token,
        )

    await supabase_client.update(
        "quotations",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{quotation_id}"},
        {"status": "accepted", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="QUOTATION_CONVERTED", entity_type="sales_orders", entity_id=so["id"], after_state={"quotation_id": quotation_id, "order_number": so["order_number"]})
    await emit_outbox_event(ctx, event_type="sales.order.confirmed", aggregate_type="sales_orders", aggregate_id=so["id"], payload={"quotation_id": quotation_id})
    await store_idempotency(ctx, f"sales.convert_quote:{quotation_id}", idempotency_key, {"quotation_id": quotation_id}, so, resource_type="sales_orders", resource_id=so["id"])
    return so


@router.post("/invoices/{invoice_id}/receipts", status_code=201)
async def record_customer_receipt(
    invoice_id: str,
    payload: RecordReceiptPayload,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(require_permission("finance.ar.write")),
) -> dict:
    cached = await check_idempotency(ctx, f"sales.receipt:{invoice_id}", idempotency_key)
    if cached:
        return cached

    inv_rows: list = []
    try:
        import uuid as uuid_lib
        uuid_lib.UUID(str(invoice_id))
        inv_rows = await supabase_client.select(
            "invoices",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{invoice_id}", "select": "*"},
            access_token=ctx.access_token,
        )
    except ValueError:
        inv_rows = []
    if not inv_rows:
        inv_rows = await supabase_client.select(
            "invoices",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "invoice_number": f"eq.{invoice_id}", "select": "*"},
            access_token=ctx.access_token,
        )
    if not inv_rows:
        raise DomainError("NOT_FOUND", "Invoice not found.", status_code=404)
    inv = inv_rows[0]
    invoice_id = inv["id"]
    outstanding = Decimal(str(inv["total_amount"])) - Decimal(str(inv["paid_amount"]))
    if payload.amount > outstanding:
        raise DomainError(
            "RECEIPT_EXCEEDS_OUTSTANDING",
            f"Receipt amount ({payload.amount}) exceeds invoice outstanding balance ({outstanding}).",
            status_code=400,
        )

    receipt = await supabase_client.insert(
        "customer_receipts",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": payload.branch_id,
            "customer_id": inv["customer_id"],
            "receipt_number": payload.receipt_number,
            "amount": str(payload.amount),
            "allocated_amount": str(payload.amount),
            "payment_method": payload.payment_method,
            "reference_number": payload.reference_number,
            "status": "posted",
            "posted_at": datetime.now(timezone.utc).isoformat(),
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await supabase_client.insert(
        "receipt_allocations",
        {
            "tenant_id": ctx.tenant_id,
            "receipt_id": receipt["id"],
            "invoice_id": invoice_id,
            "allocated_amount": str(payload.amount),
            "created_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )

    new_paid = Decimal(str(inv["paid_amount"])) + payload.amount
    new_status = "paid" if new_paid >= Decimal(str(inv["total_amount"])) else "partially_paid"
    await supabase_client.update(
        "invoices",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{invoice_id}"},
        {"paid_amount": str(new_paid), "status": new_status, "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="RECEIPT_RECORDED", entity_type="customer_receipts", entity_id=receipt["id"], after_state={"invoice_id": invoice_id, "amount": str(payload.amount), "new_invoice_status": new_status})
    result = {"receipt": receipt, "invoice_id": invoice_id, "new_paid_amount": str(new_paid), "invoice_status": new_status}
    await store_idempotency(ctx, f"sales.receipt:{invoice_id}", idempotency_key, payload.model_dump(mode="json"), result, resource_type="customer_receipts", resource_id=receipt["id"])
    return result


@router.post("/orders/{order_id}/cancel")
async def cancel_sales_order(
    order_id: str,
    ctx: AuthContext = Depends(require_permission("sales_orders.write")),
) -> dict:
    """Cancels an unfulfilled sales order and releases active stock reservations (Blueprint §3.3)."""
    rows = await supabase_client.select(
        "sales_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{order_id}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Sales order not found.", status_code=404)
    so = rows[0]
    if so.get("status") in {"fulfilled", "invoiced", "closed", "cancelled"}:
        raise DomainError("INVALID_STATE", f"Cannot cancel sales order in status '{so.get('status')}'.", status_code=409)

    await supabase_client.update(
        "stock_reservations",
        {"tenant_id": f"eq.{ctx.tenant_id}", "sales_order_id": f"eq.{order_id}", "status": "eq.active"},
        {"status": "released", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    updated = await supabase_client.update(
        "sales_orders",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{order_id}"},
        {"status": "cancelled", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="SALES_ORDER_CANCELLED", entity_type="sales_orders", entity_id=order_id, before_state={"status": so.get("status")}, after_state={"status": "cancelled"})
    return updated[0]
