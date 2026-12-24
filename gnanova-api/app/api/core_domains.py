from __future__ import annotations

from typing import Literal
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.errors import DomainError
from app.core.security import AuthContext, get_tenant_context, require_permission
from app.core.supabase_client import supabase_client

router = APIRouter(tags=["Core Operations"])


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------
@router.get("/dashboard/summary")
async def dashboard_summary(ctx: AuthContext = Depends(get_tenant_context)) -> dict:
    """Tenant-scoped live KPI rollup directly from Supabase tables under RLS."""
    t_filter = {"tenant_id": f"eq.{ctx.tenant_id}"}
    leads = await supabase_client.select("leads", params={**t_filter, "select": "id,status,estimated_value"}, access_token=ctx.access_token)
    invoices = await supabase_client.select("invoices", params={**t_filter, "select": "id,total_amount,paid_amount,status"}, access_token=ctx.access_token)
    orders = await supabase_client.select("sales_orders", params={**t_filter, "select": "id,total_amount,status"}, access_token=ctx.access_token)
    pos = await supabase_client.select("purchase_orders", params={**t_filter, "select": "id,total_amount,status"}, access_token=ctx.access_token)
    approvals = await supabase_client.select("approval_requests", params={**t_filter, "decision": "eq.pending", "select": "id"}, access_token=ctx.access_token)
    balances = await supabase_client.select("stock_balances", params={**t_filter, "select": "inventory_value"}, access_token=ctx.access_token)

    total_invoiced = sum(float(i.get("total_amount", 0)) for i in invoices)
    total_paid = sum(float(i.get("paid_amount", 0)) for i in invoices)
    inventory_value = sum(float(b.get("inventory_value", 0)) for b in balances)

    return {
        "tenant_id": ctx.tenant_id,
        "kpis": {
            "invoiced_revenue": total_invoiced,
            "collected_amount": total_paid,
            "outstanding_ar": max(0.0, total_invoiced - total_paid),
            "inventory_value": inventory_value,
            "leads_count": len(leads),
            "sales_orders_count": len(orders),
            "purchase_orders_count": len(pos),
            "pending_approvals_count": len(approvals),
            "overdue_invoices_count": sum(1 for i in invoices if i.get("status") == "overdue"),
        },
        "source": "supabase_live",
    }


# ---------------------------------------------------------------------------
# Master Data
# ---------------------------------------------------------------------------
@router.get("/master/products")
async def list_products(ctx: AuthContext = Depends(require_permission("products.read"))) -> dict:
    rows = await supabase_client.select(
        "products",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/master/customers")
async def list_customers(ctx: AuthContext = Depends(require_permission("customers.read"))) -> dict:
    rows = await supabase_client.select(
        "customers",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/master/vendors")
async def list_vendors(ctx: AuthContext = Depends(require_permission("vendors.read"))) -> dict:
    rows = await supabase_client.select(
        "vendors",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/master/warehouses")
async def list_warehouses(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "warehouses",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "code.asc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


# ---------------------------------------------------------------------------
# Sales & CRM
# ---------------------------------------------------------------------------
class CreateLeadPayload(BaseModel):
    company_name: str = Field(min_length=2, max_length=160)
    contact_name: str = Field(min_length=2, max_length=120)
    email: str | None = None
    phone: str | None = None
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    estimated_value: float = Field(default=0, ge=0)
    notes: str | None = None


class UpdateLeadStagePayload(BaseModel):
    status: Literal["new", "contacted", "qualified", "disqualified", "converted"]


@router.get("/sales/leads")
async def list_leads(
    status: str | None = Query(default=None),
    ctx: AuthContext = Depends(require_permission("sales.read")),
) -> dict:
    params = {"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"}
    if status:
        params["status"] = f"eq.{status}"
    rows = await supabase_client.select("leads", params=params, access_token=ctx.access_token)
    return {"items": rows, "count": len(rows)}


@router.post("/sales/leads", status_code=201)
async def create_lead(
    payload: CreateLeadPayload,
    ctx: AuthContext = Depends(require_permission("sales.write")),
) -> dict:
    existing_leads = await supabase_client.select(
        "leads",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,company_name,email", "limit": "500"},
        access_token=ctx.access_token,
    )
    target_company = payload.company_name.strip().lower()
    target_email = (payload.email or "").strip().lower()
    for row in existing_leads:
        row_company = str(row.get("company_name") or "").strip().lower()
        row_email = str(row.get("email") or "").strip().lower()
        if row_company == target_company or (target_email and row_email == target_email):
            raise DomainError(
                "DUPLICATE_LEAD",
                f"Duplicate lead blocked: '{row.get('company_name') or payload.company_name}' already exists (matches company name or email).",
                status_code=409,
            )

    created = await supabase_client.insert(
        "leads",
        {
            "tenant_id": ctx.tenant_id,
            "owner_user_id": ctx.user_id,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
            **payload.model_dump(),
        },
        access_token=ctx.access_token,
    )
    return created


@router.post("/sales/leads/{lead_id}/stage")
async def update_lead_stage(
    lead_id: str,
    payload: UpdateLeadStagePayload,
    ctx: AuthContext = Depends(require_permission("sales.write")),
) -> dict:
    rows = await supabase_client.update(
        "leads",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{lead_id}"},
        {"status": payload.status, "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", f"Lead {lead_id} not found in active tenant.", status_code=404)
    return rows[0]


class UpdateLeadPayload(BaseModel):
    company_name: str | None = None
    contact_name: str | None = None
    email: str | None = None
    phone: str | None = None
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    estimated_value: float | None = Field(default=None, ge=0)
    owner_user_id: str | None = None
    source_id: str | None = None
    next_action_at: str | None = None
    notes: str | None = None


@router.patch("/sales/leads/{lead_id}")
async def update_lead(
    lead_id: str,
    payload: UpdateLeadPayload,
    ctx: AuthContext = Depends(require_permission("sales.write")),
) -> dict:
    patch = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not patch:
        raise DomainError("EMPTY_UPDATE", "No fields provided to update.", status_code=400)
    patch["updated_by"] = ctx.user_id
    rows = await supabase_client.update(
        "leads",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{lead_id}"},
        patch,
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", f"Lead {lead_id} not found.", status_code=404)
    await write_audit_log(ctx, action="LEAD_UPDATED", entity_type="leads", entity_id=lead_id, after_state=patch)
    return rows[0]


@router.get("/sales/lead-sources")
async def list_lead_sources(ctx: AuthContext = Depends(require_permission("sales.read"))) -> dict:
    rows = await supabase_client.select(
        "lead_sources",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "name.asc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


class CreateOpportunityPayload(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    customer_id: str | None = None
    lead_id: str | None = None
    source_id: str | None = None
    stage: Literal["new", "qualified", "proposal", "negotiation", "won", "lost"] = "new"
    amount: float = Field(default=0, ge=0)
    probability_pct: float = Field(default=10, ge=0, le=100)
    expected_close_date: str | None = None
    lost_reason: str | None = None


class UpdateOpportunityPayload(BaseModel):
    title: str | None = None
    stage: Literal["new", "qualified", "proposal", "negotiation", "won", "lost"] | None = None
    amount: float | None = Field(default=None, ge=0)
    probability_pct: float | None = Field(default=None, ge=0, le=100)
    expected_close_date: str | None = None
    lost_reason: str | None = None


@router.post("/sales/opportunities", status_code=201)
async def create_opportunity(
    payload: CreateOpportunityPayload,
    ctx: AuthContext = Depends(require_permission("sales.write")),
) -> dict:
    row = await supabase_client.insert(
        "opportunities",
        {
            "tenant_id": ctx.tenant_id,
            "owner_user_id": ctx.user_id,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
            **payload.model_dump(exclude_none=True),
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="OPPORTUNITY_CREATED", entity_type="opportunities", entity_id=row["id"], after_state={"title": row.get("title"), "stage": row.get("stage")})
    return row


@router.patch("/sales/opportunities/{opp_id}")
async def update_opportunity(
    opp_id: str,
    payload: UpdateOpportunityPayload,
    ctx: AuthContext = Depends(require_permission("sales.write")),
) -> dict:
    patch = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not patch:
        raise DomainError("EMPTY_UPDATE", "No fields provided to update.", status_code=400)
    patch["updated_by"] = ctx.user_id
    rows = await supabase_client.update(
        "opportunities",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{opp_id}"},
        patch,
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", f"Opportunity {opp_id} not found.", status_code=404)
    await write_audit_log(ctx, action="OPPORTUNITY_UPDATED", entity_type="opportunities", entity_id=opp_id, after_state=patch)
    return rows[0]


@router.post("/sales/leads/{lead_id}/convert")
async def convert_lead_to_customer(
    lead_id: str,
    ctx: AuthContext = Depends(require_permission("sales.write")),
) -> dict:
    """Converts a lead/opportunity into a customer without creating duplicate records (Blueprint §3.2)."""
    leads = await supabase_client.select(
        "leads",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{lead_id}", "select": "*", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not leads:
        raise DomainError("NOT_FOUND", f"Lead {lead_id} not found.", status_code=404)
    lead = leads[0]
    if lead.get("converted_customer_id"):
        custs = await supabase_client.select(
            "customers",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{lead['converted_customer_id']}", "select": "*", "limit": "1"},
            access_token=ctx.access_token,
        )
        return {"customer": custs[0] if custs else None, "lead": lead, "already_converted": True}

    target_name = str(lead.get("company_name") or lead.get("contact_name") or "Converted Account").strip()
    target_email = str(lead.get("email") or "").strip().lower()
    existing_custs = await supabase_client.select(
        "customers",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "limit": "300"},
        access_token=ctx.access_token,
    )
    matched = next(
        (
            c
            for c in existing_custs
            if (target_email and str(c.get("email") or "").strip().lower() == target_email)
            or str(c.get("name") or "").strip().lower() == target_name.lower()
        ),
        None,
    )
    if matched:
        customer = matched
    else:
        customer = await supabase_client.insert(
            "customers",
            {
                "tenant_id": ctx.tenant_id,
                "customer_code": f"CUST-{lead_id[:6].upper()}",
                "name": target_name,
                "email": lead.get("email"),
                "phone": lead.get("phone"),
                "owner_user_id": ctx.user_id,
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )

    existing_addrs = await supabase_client.select(
        "customer_addresses",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "customer_id": f"eq.{customer['id']}", "select": "id", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not existing_addrs:
        raw_notes = str(lead.get("notes") or "").strip()
        import re
        m = re.search(r"\[ADDR:\s*([^|]*)\|\s*City:\s*([^|]*)\|\s*State:\s*([^|]*)\|\s*PIN:\s*([^\]]*)\]", raw_notes)
        if m:
            line1 = m.group(1).strip()
            city_val = m.group(2).strip() or "Unknown"
            state_val = m.group(3).strip() or None
            pin_val = m.group(4).strip() or None
            if line1 or city_val != "Unknown":
                await supabase_client.insert(
                    "customer_addresses",
                    {
                        "tenant_id": ctx.tenant_id,
                        "customer_id": customer["id"],
                        "address_type": "shipping",
                        "label": "Primary Shipping",
                        "line1": line1 or city_val,
                        "city": city_val,
                        "state_region": state_val,
                        "postal_code": pin_val,
                        "is_default": True,
                        "created_by": ctx.user_id,
                    },
                    access_token=ctx.access_token,
                )
        else:
            city_guess = raw_notes.split("·")[0].strip() if "·" in raw_notes else ""
            if city_guess and len(city_guess) <= 60:
                await supabase_client.insert(
                    "customer_addresses",
                    {
                        "tenant_id": ctx.tenant_id,
                        "customer_id": customer["id"],
                        "address_type": "shipping",
                        "label": "Primary Shipping",
                        "line1": city_guess,
                        "city": city_guess,
                        "is_default": True,
                        "created_by": ctx.user_id,
                    },
                    access_token=ctx.access_token,
                )
    updated_lead = await supabase_client.update(
        "leads",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{lead_id}"},
        {"status": "converted", "converted_customer_id": customer["id"], "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="LEAD_CONVERTED", entity_type="leads", entity_id=lead_id, after_state={"customer_id": customer["id"], "reused_existing": bool(matched)})
    return {"customer": customer, "lead": updated_lead[0] if updated_lead else lead, "reused_existing": bool(matched)}


@router.get("/sales/quotations")
async def list_quotations(ctx: AuthContext = Depends(require_permission("quotations.read"))) -> dict:
    rows = await supabase_client.select(
        "quotations",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/sales/orders")
async def list_sales_orders(ctx: AuthContext = Depends(require_permission("sales_orders.read"))) -> dict:
    rows = await supabase_client.select(
        "sales_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*,sales_order_items(*,products(sku,name)),customers(name,phone,email,customer_addresses(address_type,line1,city,state_region,postal_code))", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/sales/invoices")
async def list_invoices(ctx: AuthContext = Depends(require_permission("invoices.read"))) -> dict:
    rows = await supabase_client.select(
        "invoices",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


# ---------------------------------------------------------------------------
# Inventory (Weighted Average Ledger)
# ---------------------------------------------------------------------------
class PostStockMovementPayload(BaseModel):
    warehouse_id: str
    product_id: str
    movement_type: Literal["adjustment_in", "adjustment_out", "goods_receipt", "sales_dispatch", "sales_return", "opening_balance"]
    quantity_delta: float
    unit_cost: float = Field(default=0, ge=0)
    source_type: str = "manual_adjustment"
    source_id: str
    movement_line_key: str = "default"
    notes: str | None = None


@router.get("/inventory/balances")
async def list_stock_balances(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "stock_balances",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "limit": "200"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/inventory/movements")
async def list_stock_movements(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "stock_movements",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "occurred_at.desc", "limit": "200"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/inventory/movements", status_code=201)
async def post_stock_movement(
    payload: PostStockMovementPayload,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    if payload.quantity_delta == 0:
        raise DomainError("INVALID_QUANTITY", "quantity_delta cannot be zero.", status_code=400)
    result = await supabase_client.rpc(
        "post_stock_movement",
        {
            "p_tenant_id": ctx.tenant_id,
            "p_warehouse_id": payload.warehouse_id,
            "p_product_id": payload.product_id,
            "p_movement_type": payload.movement_type,
            "p_quantity_delta": payload.quantity_delta,
            "p_unit_cost": payload.unit_cost,
            "p_source_type": payload.source_type,
            "p_source_id": payload.source_id,
            "p_movement_line_key": payload.movement_line_key,
            "p_actor_id": ctx.user_id,
            "p_notes": payload.notes,
        },
        use_service_role=True,
    )
    return {"movement": result}


# ---------------------------------------------------------------------------
# Procurement
# ---------------------------------------------------------------------------
@router.get("/procurement/requisitions")
async def list_requisitions(ctx: AuthContext = Depends(require_permission("procurement.read"))) -> dict:
    rows = await supabase_client.select(
        "purchase_requisitions",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/procurement/orders")
async def list_purchase_orders(ctx: AuthContext = Depends(require_permission("procurement.read"))) -> dict:
    rows = await supabase_client.select(
        "purchase_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/procurement/goods-receipts")
async def list_goods_receipts(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "goods_receipts",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "received_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}
