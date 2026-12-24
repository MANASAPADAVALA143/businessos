from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.errors import DomainError
from app.core.invariants import validate_balanced_journal
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client
from app.services.approval_workflow import open_approval
from app.services.leave_ledger import apply_leave_decision, reserve_pending_days

router = APIRouter(tags=["Master CRUD & Operational Writes"])


class CreateCustomerPayload(BaseModel):
    customer_code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=160)
    email: str | None = None
    phone: str | None = None
    tax_id: str | None = None
    credit_limit: Decimal = Field(default=Decimal("0"), ge=0)
    payment_terms_days: int = Field(default=30, ge=0, le=365)
    address_line1: str | None = None
    city: str | None = None
    state_region: str | None = None
    postal_code: str | None = None


class CreateVendorPayload(BaseModel):
    vendor_code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=160)
    email: str | None = None
    phone: str | None = None
    tax_id: str | None = None
    payment_terms_days: int = Field(default=30, ge=0, le=365)
    lead_time_days: int = Field(default=7, ge=0, le=365)


class CreateProductPayload(BaseModel):
    sku: str = Field(min_length=2, max_length=60)
    name: str = Field(min_length=2, max_length=160)
    base_uom_id: str | None = None
    standard_cost: Decimal = Field(default=Decimal("0"), ge=0)
    selling_price: Decimal = Field(default=Decimal("0"), ge=0)
    reorder_level: Decimal = Field(default=Decimal("0"), ge=0)
    opening_qty: Decimal = Field(default=Decimal("0"), ge=0)
    warehouse_id: str | None = None


class CreateLeaveRequestPayload(BaseModel):
    employee_id: str
    leave_type_id: str | None = None
    start_date: date
    end_date: date
    reason: str = Field(min_length=2, max_length=300)


class JournalLineInput(BaseModel):
    account_id: str
    description: str | None = None
    debit: Decimal = Field(default=Decimal("0"), ge=0)
    credit: Decimal = Field(default=Decimal("0"), ge=0)


class CreateJournalPayload(BaseModel):
    period_id: str | None = None
    journal_number: str = Field(min_length=2, max_length=60)
    posting_date: date
    description: str = Field(min_length=2, max_length=240)
    lines: list[JournalLineInput] = Field(min_length=2)


class RegisterDocumentPayload(BaseModel):
    bucket_name: Literal["business-documents", "employee-documents", "customer-attachments", "transaction-documents"]
    storage_key: str = Field(min_length=5, max_length=512)
    title: str = Field(min_length=2, max_length=180)
    original_filename: str = Field(min_length=1, max_length=240)
    mime_type: str = Field(min_length=3, max_length=120)
    file_size_bytes: int = Field(gt=0)
    document_type: str = "general"
    classification: Literal["public_internal", "internal", "confidential", "restricted_hr", "restricted_finance"] = "internal"


@router.post("/master/customers", status_code=201)
async def create_customer(
    payload: CreateCustomerPayload,
    ctx: AuthContext = Depends(require_permission("customers.write")),
) -> dict:
    row = await supabase_client.insert(
        "customers",
        {
            "tenant_id": ctx.tenant_id,
            "customer_code": payload.customer_code.strip().upper(),
            "name": payload.name.strip(),
            "email": payload.email,
            "phone": payload.phone,
            "tax_id": payload.tax_id,
            "credit_limit": str(payload.credit_limit),
            "payment_terms_days": payload.payment_terms_days,
            "owner_user_id": ctx.user_id,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    if payload.address_line1 or payload.city:
        await supabase_client.insert(
            "customer_addresses",
            {
                "tenant_id": ctx.tenant_id,
                "customer_id": row["id"],
                "address_type": "shipping",
                "label": "Primary Shipping",
                "line1": (payload.address_line1 or payload.city or "").strip(),
                "city": (payload.city or "Unknown").strip(),
                "state_region": (payload.state_region or "").strip() or None,
                "postal_code": (payload.postal_code or "").strip() or None,
                "is_default": True,
                "created_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="CUSTOMER_CREATED", entity_type="customers", entity_id=row["id"], after_state={"customer_code": row["customer_code"], "name": row["name"]})
    return row


@router.post("/master/vendors", status_code=201)
async def create_vendor(
    payload: CreateVendorPayload,
    ctx: AuthContext = Depends(require_permission("vendors.write")),
) -> dict:
    row = await supabase_client.insert(
        "vendors",
        {
            "tenant_id": ctx.tenant_id,
            "vendor_code": payload.vendor_code.strip().upper(),
            "name": payload.name.strip(),
            "email": payload.email,
            "phone": payload.phone,
            "tax_id": payload.tax_id,
            "payment_terms_days": payload.payment_terms_days,
            "lead_time_days": payload.lead_time_days,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="VENDOR_CREATED", entity_type="vendors", entity_id=row["id"], after_state={"vendor_code": row["vendor_code"], "name": row["name"]})
    return row


class UpdatePartyPayload(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    email: str | None = None
    phone: str | None = None
    tax_id: str | None = None
    payment_terms_days: int | None = Field(default=None, ge=0, le=365)
    credit_limit: Decimal | None = Field(default=None, ge=0)
    lead_time_days: int | None = Field(default=None, ge=0, le=365)
    address_line1: str | None = None
    city: str | None = None
    state_region: str | None = None
    postal_code: str | None = None


@router.patch("/master/customers/{customer_id}")
async def update_customer(
    customer_id: str,
    payload: UpdatePartyPayload,
    ctx: AuthContext = Depends(require_permission("customers.write")),
) -> dict:
    addr_keys = {"address_line1", "city", "state_region", "postal_code"}
    patch = {k: (str(v) if isinstance(v, Decimal) else v) for k, v in payload.model_dump().items() if v is not None and k != "lead_time_days" and k not in addr_keys}
    has_addr_update = bool(payload.address_line1 or payload.city)
    if not patch and not has_addr_update:
        raise DomainError("EMPTY_UPDATE", "No customer fields provided.", status_code=400)
    if patch:
        patch["updated_by"] = ctx.user_id
        updated = await supabase_client.update(
            "customers",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{customer_id}"},
            patch,
            access_token=ctx.access_token,
        )
        if not updated:
            raise DomainError("NOT_FOUND", "Customer not found.", status_code=404)
        row = updated[0]
    else:
        rows = await supabase_client.select(
            "customers",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{customer_id}", "select": "*", "limit": "1"},
            access_token=ctx.access_token,
        )
        if not rows:
            raise DomainError("NOT_FOUND", "Customer not found.", status_code=404)
        row = rows[0]

    if has_addr_update:
        existing_addrs = await supabase_client.select(
            "customer_addresses",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "customer_id": f"eq.{customer_id}", "address_type": "eq.shipping", "select": "id", "limit": "1"},
            access_token=ctx.access_token,
        )
        addr_body = {
            "line1": (payload.address_line1 or payload.city or "").strip(),
            "city": (payload.city or "Unknown").strip(),
            "state_region": (payload.state_region or "").strip() or None,
            "postal_code": (payload.postal_code or "").strip() or None,
        }
        if existing_addrs:
            await supabase_client.update(
                "customer_addresses",
                {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{existing_addrs[0]['id']}"},
                addr_body,
                access_token=ctx.access_token,
            )
        else:
            await supabase_client.insert(
                "customer_addresses",
                {
                    "tenant_id": ctx.tenant_id,
                    "customer_id": customer_id,
                    "address_type": "shipping",
                    "label": "Primary Shipping",
                    "is_default": True,
                    "created_by": ctx.user_id,
                    **addr_body,
                },
                access_token=ctx.access_token,
            )

    await write_audit_log(ctx, action="CUSTOMER_UPDATED", entity_type="customers", entity_id=customer_id, after_state={**patch, **({"shipping_updated": True} if has_addr_update else {})})
    return row


@router.post("/master/customers/{customer_id}/archive")
async def archive_customer(customer_id: str, ctx: AuthContext = Depends(require_permission("customers.write"))) -> dict:
    updated = await supabase_client.update(
        "customers",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{customer_id}"},
        {"status": "archived", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    if not updated:
        raise DomainError("NOT_FOUND", "Customer not found.", status_code=404)
    await write_audit_log(ctx, action="CUSTOMER_ARCHIVED", entity_type="customers", entity_id=customer_id)
    return updated[0]


@router.patch("/master/vendors/{vendor_id}")
async def update_vendor(
    vendor_id: str,
    payload: UpdatePartyPayload,
    ctx: AuthContext = Depends(require_permission("vendors.write")),
) -> dict:
    patch = {k: v for k, v in payload.model_dump().items() if v is not None and k != "credit_limit"}
    if not patch:
        raise DomainError("EMPTY_UPDATE", "No vendor fields provided.", status_code=400)
    patch["updated_by"] = ctx.user_id
    updated = await supabase_client.update(
        "vendors",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{vendor_id}"},
        patch,
        access_token=ctx.access_token,
    )
    if not updated:
        raise DomainError("NOT_FOUND", "Vendor not found.", status_code=404)
    await write_audit_log(ctx, action="VENDOR_UPDATED", entity_type="vendors", entity_id=vendor_id, after_state=patch)
    return updated[0]


@router.post("/master/vendors/{vendor_id}/archive")
async def archive_vendor(vendor_id: str, ctx: AuthContext = Depends(require_permission("vendors.write"))) -> dict:
    updated = await supabase_client.update(
        "vendors",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{vendor_id}"},
        {"status": "archived", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    if not updated:
        raise DomainError("NOT_FOUND", "Vendor not found.", status_code=404)
    await write_audit_log(ctx, action="VENDOR_ARCHIVED", entity_type="vendors", entity_id=vendor_id)
    return updated[0]


@router.post("/master/products", status_code=201)
async def create_product(
    payload: CreateProductPayload,
    ctx: AuthContext = Depends(require_permission("products.manage")),
) -> dict:
    uom_id = payload.base_uom_id
    if not uom_id:
        uoms = await supabase_client.select(
            "units_of_measure",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id", "limit": "1"},
            access_token=ctx.access_token,
        )
        if not uoms:
            raise DomainError("UOM_MISSING", "No unit of measure configured for this tenant.", status_code=400)
        uom_id = uoms[0]["id"]

    row = await supabase_client.insert(
        "products",
        {
            "tenant_id": ctx.tenant_id,
            "sku": payload.sku.strip().upper(),
            "name": payload.name.strip(),
            "base_uom_id": uom_id,
            "standard_cost": str(payload.standard_cost),
            "selling_price": str(payload.selling_price),
            "reorder_level": str(payload.reorder_level),
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )

    # Optionally post opening stock via authoritative weighted-average RPC
    if payload.opening_qty > 0:
        wh_id = payload.warehouse_id
        if not wh_id:
            whs = await supabase_client.select(
                "warehouses",
                params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id", "limit": "1"},
                access_token=ctx.access_token,
            )
            wh_id = whs[0]["id"] if whs else None
        if wh_id and supabase_client.settings.has_service_role:
            await supabase_client.rpc(
                "post_stock_movement",
                {
                    "p_tenant_id": ctx.tenant_id,
                    "p_warehouse_id": wh_id,
                    "p_product_id": row["id"],
                    "p_movement_type": "opening_balance",
                    "p_quantity_delta": float(payload.opening_qty),
                    "p_unit_cost": float(payload.standard_cost),
                    "p_source_type": "product_opening",
                    "p_source_id": row["id"],
                    "p_movement_line_key": "opening",
                    "p_actor_id": ctx.user_id,
                    "p_notes": "Initial opening stock",
                },
                use_service_role=True,
            )

    await write_audit_log(ctx, action="PRODUCT_CREATED", entity_type="products", entity_id=row["id"], after_state={"sku": row["sku"], "name": row["name"]})
    return row


@router.post("/hr/leave-requests", status_code=201)
async def create_leave_request(
    payload: CreateLeaveRequestPayload,
    ctx: AuthContext = Depends(require_permission("hr.leave.manage")),
) -> dict:
    if payload.end_date < payload.start_date:
        raise DomainError("INVALID_DATES", "end_date cannot be earlier than start_date.", status_code=400)
    days = (payload.end_date - payload.start_date).days + 1
    lt_id = payload.leave_type_id
    if not lt_id:
        lts = await supabase_client.select(
            "leave_types",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id", "limit": "1"},
            access_token=ctx.access_token,
        )
        if not lts:
            raise DomainError("LEAVE_TYPE_MISSING", "No leave type configured.", status_code=400)
        lt_id = lts[0]["id"]

    await reserve_pending_days(
        tenant_id=ctx.tenant_id or "",
        employee_id=payload.employee_id,
        leave_type_id=lt_id,
        start_date=payload.start_date,
        days=Decimal(days),
        access_token=ctx.access_token,
    )
    try:
        row = await supabase_client.insert(
            "leave_requests",
            {
                "tenant_id": ctx.tenant_id,
                "employee_id": payload.employee_id,
                "leave_type_id": lt_id,
                "start_date": payload.start_date.isoformat(),
                "end_date": payload.end_date.isoformat(),
                "days_count": days,
                "reason": payload.reason,
                "status": "submitted",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
    except Exception:
        await apply_leave_decision(
            tenant_id=ctx.tenant_id or "",
            employee_id=payload.employee_id,
            leave_type_id=lt_id,
            start_date=payload.start_date,
            days=Decimal(days),
            decision="rejected",
            access_token=ctx.access_token,
        )
        raise
    await write_audit_log(ctx, action="LEAVE_SUBMITTED", entity_type="leave_requests", entity_id=row["id"], after_state={"days": days})
    await open_approval(ctx, "leave_request", row["id"], payload.reason)
    return row


@router.post("/finance/journals", status_code=201)
async def create_journal_entry(
    payload: CreateJournalPayload,
    ctx: AuthContext = Depends(require_permission("finance.journals.write")),
) -> dict:
    try:
        total_dr, total_cr = validate_balanced_journal([l.model_dump() for l in payload.lines])
    except ValueError as exc:
        raise DomainError("UNBALANCED_JOURNAL", str(exc), status_code=422)

    period_id = payload.period_id
    if not period_id:
        periods = await supabase_client.select(
            "accounting_periods",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "status": "eq.open", "select": "id", "limit": "1"},
            access_token=ctx.access_token,
        )
        if not periods:
            raise DomainError("NO_OPEN_PERIOD", "No open accounting period found.", status_code=400)
        period_id = periods[0]["id"]

    je = await supabase_client.insert(
        "journal_entries",
        {
            "tenant_id": ctx.tenant_id,
            "period_id": period_id,
            "journal_number": payload.journal_number.strip().upper(),
            "posting_date": payload.posting_date.isoformat(),
            "description": payload.description,
            "total_debit": str(total_dr),
            "total_credit": str(total_cr),
            "status": "draft",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for idx, line in enumerate(payload.lines, start=1):
        await supabase_client.insert(
            "journal_lines",
            {
                "tenant_id": ctx.tenant_id,
                "journal_entry_id": je["id"],
                "line_no": idx,
                "account_id": line.account_id,
                "description": line.description,
                "debit": str(line.debit),
                "credit": str(line.credit),
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="JOURNAL_DRAFT_CREATED", entity_type="journal_entries", entity_id=je["id"], after_state={"total_debit": str(total_dr)})
    return je


@router.post("/documents/register", status_code=201)
async def register_uploaded_document(
    payload: RegisterDocumentPayload,
    ctx: AuthContext = Depends(require_permission("documents.write")),
) -> dict:
    """Records metadata for a file uploaded directly to private Supabase Storage."""
    if not payload.storage_key.startswith(f"{ctx.tenant_id}/"):
        raise DomainError("CROSS_TENANT_STORAGE_BLOCKED", "Storage key must start with the active tenant_id.", status_code=403)

    doc = await supabase_client.insert(
        "documents",
        {
            "tenant_id": ctx.tenant_id,
            "bucket_name": payload.bucket_name,
            "title": payload.title,
            "document_type": payload.document_type,
            "classification": payload.classification,
            "owner_user_id": ctx.user_id,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    ver = await supabase_client.insert(
        "document_versions",
        {
            "tenant_id": ctx.tenant_id,
            "document_id": doc["id"],
            "version_number": 1,
            "storage_key": payload.storage_key,
            "original_filename": payload.original_filename,
            "mime_type": payload.mime_type,
            "file_size_bytes": payload.file_size_bytes,
            "uploaded_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await supabase_client.update(
        "documents",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{doc['id']}"},
        {"current_version_id": ver["id"]},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="DOCUMENT_REGISTERED", entity_type="documents", entity_id=doc["id"], after_state={"bucket": payload.bucket_name, "filename": payload.original_filename})
    return {"document": doc, "version": ver}
