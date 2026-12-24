from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field

from app.core.audit import emit_outbox_event, write_audit_log
from app.core.errors import DomainError
from app.core.idempotency import check_idempotency, store_idempotency
from app.core.invariants import enforce_maker_checker
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client

router = APIRouter(tags=["Inventory Operations & Order Fulfilment"])


# ---------------------------------------------------------------------------
# Pure invariant helpers (unit-testable without DB)
# ---------------------------------------------------------------------------
def validate_transfer_warehouses(from_warehouse_id: str, to_warehouse_id: str) -> None:
    if from_warehouse_id == to_warehouse_id:
        raise ValueError("Source and destination warehouses must be different.")


async def _consume_reservations(
    *,
    tenant_id: str,
    warehouse_id: str,
    product_id: str,
    sales_order_id: str,
    qty: Decimal,
    user_id: str,
) -> None:
    remaining = qty
    reservations = await supabase_client.select(
        "stock_reservations",
        params={
            "tenant_id": f"eq.{tenant_id}",
            "warehouse_id": f"eq.{warehouse_id}",
            "product_id": f"eq.{product_id}",
            "source_id": f"eq.{sales_order_id}",
            "status": "in.(active,partially_consumed)",
            "select": "*",
        },
        use_service_role=True,
    )
    for reservation in reservations:
        if remaining <= 0:
            break
        reserved = Decimal(str(reservation.get("reserved_qty") or 0))
        consumed = Decimal(str(reservation.get("consumed_qty") or 0))
        open_qty = reserved - consumed
        if open_qty <= 0:
            continue
        take = min(open_qty, remaining)
        new_consumed = consumed + take
        status = "consumed" if new_consumed >= reserved else "partially_consumed"
        await supabase_client.update(
            "stock_reservations",
            {"tenant_id": f"eq.{tenant_id}", "id": f"eq.{reservation['id']}"},
            {"consumed_qty": str(new_consumed), "status": status, "updated_by": user_id},
            use_service_role=True,
        )
        remaining -= take
        bals = await supabase_client.select(
            "stock_balances",
            params={
                "tenant_id": f"eq.{tenant_id}",
                "warehouse_id": f"eq.{warehouse_id}",
                "product_id": f"eq.{product_id}",
                "select": "id,reserved_qty",
                "limit": "1",
            },
            use_service_role=True,
        )
        if bals:
            next_reserved = max(Decimal("0"), Decimal(str(bals[0].get("reserved_qty") or 0)) - take)
            await supabase_client.update(
                "stock_balances",
                {"tenant_id": f"eq.{tenant_id}", "id": f"eq.{bals[0]['id']}"},
                {"reserved_qty": str(next_reserved)},
                use_service_role=True,
            )


def validate_dispatch_eligibility(pick_list_status: str | None, requested_qty: Decimal, max_dispatchable_qty: Decimal) -> None:
    if pick_list_status is not None and pick_list_status not in {"picked", "packed"}:
        raise ValueError(f"Cannot dispatch while pick list status is '{pick_list_status}'. Pick and confirm items first.")
    if requested_qty <= 0:
        raise ValueError("Dispatch quantity must be greater than zero.")
    if requested_qty > max_dispatchable_qty:
        raise ValueError(f"Dispatch quantity ({requested_qty}) exceeds remaining eligible quantity ({max_dispatchable_qty}).")


def validate_invoice_eligibility(already_invoiced_qty: Decimal, dispatched_qty: Decimal, invoice_qty: Decimal) -> None:
    if invoice_qty <= 0:
        raise ValueError("Invoice quantity must be greater than zero.")
    eligible = dispatched_qty - already_invoiced_qty
    if invoice_qty > eligible:
        raise ValueError(f"Invoice quantity ({invoice_qty}) exceeds uninvoiced fulfilled quantity ({eligible}).")


def compute_count_variances(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for it in items:
        sys_q = Decimal(str(it.get("system_qty", 0) or 0))
        cnt_q = Decimal(str(it.get("counted_qty", 0) or 0))
        result.append({
            "product_id": it["product_id"],
            "system_qty": str(sys_q),
            "counted_qty": str(cnt_q),
            "variance_qty": str(cnt_q - sys_q),
        })
    return result


# ---------------------------------------------------------------------------
# Stock Adjustments (draft -> approved [Maker-Checker] -> posted via RPC)
# ---------------------------------------------------------------------------
class AdjustmentItemInput(BaseModel):
    product_id: str
    quantity_delta: Decimal
    unit_cost: Decimal = Field(default=Decimal("0"), ge=0)
    line_notes: str | None = None


class CreateAdjustmentPayload(BaseModel):
    warehouse_id: str
    adjustment_number: str = Field(min_length=2, max_length=60)
    reason_code: Literal["damage", "shrinkage", "expiry", "found", "opening", "count_variance", "other"] = "other"
    notes: str | None = None
    items: list[AdjustmentItemInput] = Field(min_length=1)


@router.get("/inventory/adjustments")
async def list_adjustments(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "stock_adjustments",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*,stock_adjustment_items(*)", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/inventory/adjustments", status_code=201)
async def create_adjustment(
    payload: CreateAdjustmentPayload,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    for item in payload.items:
        if item.quantity_delta == 0:
            raise DomainError("INVALID_QUANTITY", "Adjustment quantity_delta cannot be zero.", status_code=400)

    hdr = await supabase_client.insert(
        "stock_adjustments",
        {
            "tenant_id": ctx.tenant_id,
            "warehouse_id": payload.warehouse_id,
            "adjustment_number": payload.adjustment_number.strip().upper(),
            "reason_code": payload.reason_code,
            "status": "submitted",
            "adjustment_date": date.today().isoformat(),
            "notes": payload.notes,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for item in payload.items:
        await supabase_client.insert(
            "stock_adjustment_items",
            {
                "tenant_id": ctx.tenant_id,
                "adjustment_id": hdr["id"],
                "product_id": item.product_id,
                "quantity_delta": str(item.quantity_delta),
                "unit_cost": str(item.unit_cost),
                "line_notes": item.line_notes,
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="STOCK_ADJUSTMENT_CREATED", entity_type="stock_adjustments", entity_id=hdr["id"], after_state={"adjustment_number": hdr["adjustment_number"], "reason_code": payload.reason_code})
    return hdr


@router.post("/inventory/adjustments/{adjustment_id}/post")
async def approve_and_post_adjustment(
    adjustment_id: str,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    cached = await check_idempotency(ctx, f"inventory.post_adj:{adjustment_id}", idempotency_key)
    if cached:
        return cached

    rows = await supabase_client.select(
        "stock_adjustments",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{adjustment_id}", "select": "*,stock_adjustment_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Stock adjustment not found.", status_code=404)
    adj = rows[0]
    if adj.get("status") == "posted":
        raise DomainError("ALREADY_POSTED", "Stock adjustment is already posted.", status_code=409)
    if adj.get("status") not in {"draft", "submitted", "approved"}:
        raise DomainError("INVALID_STATE", f"Cannot post adjustment from status '{adj.get('status')}'.", status_code=409)

    try:
        # Owner bypass allowed only when single-user workspace; non-owners follow strict Maker-Checker
        enforce_maker_checker(adj.get("created_by") or "", ctx.user_id, not ctx.is_owner)
    except ValueError as exc:
        raise DomainError("MAKER_CHECKER_BLOCKED", str(exc), status_code=403)

    posted_movements = []
    for line in adj.get("stock_adjustment_items", []):
        delta = Decimal(str(line["quantity_delta"]))
        mtype = "adjustment_in" if delta > 0 else "adjustment_out"
        mv = await supabase_client.rpc(
            "post_stock_movement",
            {
                "p_tenant_id": ctx.tenant_id,
                "p_warehouse_id": adj["warehouse_id"],
                "p_product_id": line["product_id"],
                "p_movement_type": mtype,
                "p_quantity_delta": float(delta),
                "p_unit_cost": float(line.get("unit_cost") or 0),
                "p_source_type": "stock_adjustment",
                "p_source_id": adjustment_id,
                "p_movement_line_key": line["id"],
                "p_actor_id": ctx.user_id,
                "p_notes": line.get("line_notes") or adj.get("reason_code"),
            },
            use_service_role=True,
        )
        posted_movements.append(mv)

    now = datetime.now(timezone.utc).isoformat()
    updated = await supabase_client.update(
        "stock_adjustments",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{adjustment_id}"},
        {"status": "posted", "approved_by": ctx.user_id, "approved_at": now, "posted_at": now, "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="STOCK_ADJUSTMENT_POSTED", entity_type="stock_adjustments", entity_id=adjustment_id, after_state={"status": "posted", "movements_count": len(posted_movements)})
    result = {"adjustment": updated[0], "movements": posted_movements}
    await store_idempotency(ctx, f"inventory.post_adj:{adjustment_id}", idempotency_key, {"adjustment_id": adjustment_id}, result, resource_type="stock_adjustments", resource_id=adjustment_id)
    return result


# ---------------------------------------------------------------------------
# Physical Stock Counts (variance never overwrites ledger)
# ---------------------------------------------------------------------------
class CountItemInput(BaseModel):
    product_id: str
    counted_qty: Decimal = Field(ge=0)
    notes: str | None = None


class CreateStockCountPayload(BaseModel):
    warehouse_id: str
    count_number: str = Field(min_length=2, max_length=60)
    notes: str | None = None
    items: list[CountItemInput] = Field(min_length=1)


@router.get("/inventory/counts")
async def list_stock_counts(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "stock_counts",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*,stock_count_items(*)", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/inventory/counts", status_code=201)
async def create_stock_count(
    payload: CreateStockCountPayload,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    balances = await supabase_client.select(
        "stock_balances",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "warehouse_id": f"eq.{payload.warehouse_id}", "select": "product_id,on_hand_qty"},
        access_token=ctx.access_token,
    )
    sys_map = {b["product_id"]: Decimal(str(b.get("on_hand_qty") or 0)) for b in balances}

    cnt = await supabase_client.insert(
        "stock_counts",
        {
            "tenant_id": ctx.tenant_id,
            "warehouse_id": payload.warehouse_id,
            "count_number": payload.count_number.strip().upper(),
            "count_date": date.today().isoformat(),
            "status": "submitted",
            "notes": payload.notes,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for item in payload.items:
        sys_qty = sys_map.get(item.product_id, Decimal("0"))
        await supabase_client.insert(
            "stock_count_items",
            {
                "tenant_id": ctx.tenant_id,
                "stock_count_id": cnt["id"],
                "product_id": item.product_id,
                "system_qty": str(sys_qty),
                "counted_qty": str(item.counted_qty),
                "notes": item.notes,
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="STOCK_COUNT_CREATED", entity_type="stock_counts", entity_id=cnt["id"], after_state={"count_number": cnt["count_number"], "items": len(payload.items)})
    return cnt


@router.post("/inventory/counts/{count_id}/reconcile")
async def reconcile_stock_count(
    count_id: str,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    rows = await supabase_client.select(
        "stock_counts",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{count_id}", "select": "*,stock_count_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Stock count not found.", status_code=404)
    sc = rows[0]
    if sc.get("status") == "posted":
        raise DomainError("ALREADY_POSTED", "Stock count already reconciled.", status_code=409)

    variances = [
        line for line in sc.get("stock_count_items", [])
        if Decimal(str(line["counted_qty"])) - Decimal(str(line["system_qty"])) != 0
    ]
    adj_created = None
    if variances:
        adj_created = await supabase_client.insert(
            "stock_adjustments",
            {
                "tenant_id": ctx.tenant_id,
                "warehouse_id": sc["warehouse_id"],
                "adjustment_number": f"ADJ-FROM-{sc['count_number']}",
                "reason_code": "count_variance",
                "status": "submitted",
                "adjustment_date": date.today().isoformat(),
                "notes": f"Generated from physical stock count {sc['count_number']}",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
        for v in variances:
            delta = Decimal(str(v["counted_qty"])) - Decimal(str(v["system_qty"]))
            await supabase_client.insert(
                "stock_adjustment_items",
                {
                    "tenant_id": ctx.tenant_id,
                    "adjustment_id": adj_created["id"],
                    "product_id": v["product_id"],
                    "quantity_delta": str(delta),
                    "unit_cost": "0",
                    "line_notes": f"Variance from count {sc['count_number']}",
                },
                access_token=ctx.access_token,
            )

    updated = await supabase_client.update(
        "stock_counts",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{count_id}"},
        {"status": "posted", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="STOCK_COUNT_RECONCILED", entity_type="stock_counts", entity_id=count_id, after_state={"variances": len(variances), "adjustment_id": adj_created["id"] if adj_created else None})
    return {"stock_count": updated[0], "variance_count": len(variances), "generated_adjustment": adj_created}


# ---------------------------------------------------------------------------
# Inter-Warehouse Transfers
# ---------------------------------------------------------------------------
class TransferItemInput(BaseModel):
    product_id: str
    uom_id: str | None = None
    requested_qty: Decimal = Field(gt=0)
    unit_cost: Decimal = Field(default=Decimal("0"), ge=0)


class CreateTransferPayload(BaseModel):
    transfer_number: str = Field(min_length=2, max_length=60)
    from_warehouse_id: str
    to_warehouse_id: str
    notes: str | None = None
    items: list[TransferItemInput] = Field(min_length=1)


@router.get("/inventory/transfers")
async def list_transfers(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "stock_transfers",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*,stock_transfer_items(*)", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/inventory/transfers", status_code=201)
async def create_transfer(
    payload: CreateTransferPayload,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    try:
        validate_transfer_warehouses(payload.from_warehouse_id, payload.to_warehouse_id)
    except ValueError as exc:
        raise DomainError("INVALID_WAREHOUSE_PAIR", str(exc), status_code=400)

    default_uom_id = None
    uoms = await supabase_client.select(
        "units_of_measure",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id", "limit": "1"},
        access_token=ctx.access_token,
    )
    if uoms:
        default_uom_id = uoms[0]["id"]

    tr = await supabase_client.insert(
        "stock_transfers",
        {
            "tenant_id": ctx.tenant_id,
            "transfer_number": payload.transfer_number.strip().upper(),
            "from_warehouse_id": payload.from_warehouse_id,
            "to_warehouse_id": payload.to_warehouse_id,
            "status": "approved",
            "transfer_date": date.today().isoformat(),
            "notes": payload.notes,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for item in payload.items:
        uom_id = item.uom_id or default_uom_id
        if not uom_id:
            raise DomainError("UOM_MISSING", "No unit of measure configured for this tenant.", status_code=400)
        await supabase_client.insert(
            "stock_transfer_items",
            {
                "tenant_id": ctx.tenant_id,
                "transfer_id": tr["id"],
                "product_id": item.product_id,
                "uom_id": uom_id,
                "requested_qty": str(item.requested_qty),
                "unit_cost": str(item.unit_cost),
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="STOCK_TRANSFER_CREATED", entity_type="stock_transfers", entity_id=tr["id"], after_state={"transfer_number": tr["transfer_number"]})
    return tr


@router.post("/inventory/transfers/{transfer_id}/dispatch")
async def dispatch_transfer(
    transfer_id: str,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    rows = await supabase_client.select(
        "stock_transfers",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{transfer_id}", "select": "*,stock_transfer_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Transfer not found.", status_code=404)
    tr = rows[0]
    if tr.get("status") not in {"draft", "submitted", "approved"}:
        raise DomainError("INVALID_STATE", f"Cannot dispatch transfer in status '{tr.get('status')}'.", status_code=409)

    for line in tr.get("stock_transfer_items", []):
        qty = float(line["requested_qty"])
        await supabase_client.rpc(
            "post_stock_movement",
            {
                "p_tenant_id": ctx.tenant_id,
                "p_warehouse_id": tr["from_warehouse_id"],
                "p_product_id": line["product_id"],
                "p_movement_type": "transfer_out",
                "p_quantity_delta": -abs(qty),
                "p_unit_cost": float(line.get("unit_cost") or 0),
                "p_source_type": "stock_transfer",
                "p_source_id": transfer_id,
                "p_movement_line_key": f"out-{line['id']}",
                "p_actor_id": ctx.user_id,
                "p_notes": f"Transfer out {tr['transfer_number']}",
            },
            use_service_role=True,
        )
        await supabase_client.update(
            "stock_transfer_items",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{line['id']}"},
            {"dispatched_qty": str(line["requested_qty"])},
            access_token=ctx.access_token,
        )

    updated = await supabase_client.update(
        "stock_transfers",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{transfer_id}"},
        {"status": "in_transit", "dispatched_at": datetime.now(timezone.utc).isoformat(), "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="STOCK_TRANSFER_DISPATCHED", entity_type="stock_transfers", entity_id=transfer_id)
    return updated[0]


@router.post("/inventory/transfers/{transfer_id}/receive")
async def receive_transfer(
    transfer_id: str,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    rows = await supabase_client.select(
        "stock_transfers",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{transfer_id}", "select": "*,stock_transfer_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Transfer not found.", status_code=404)
    tr = rows[0]
    if tr.get("status") != "in_transit":
        raise DomainError("INVALID_STATE", "Only in-transit transfers can be received.", status_code=409)

    for line in tr.get("stock_transfer_items", []):
        qty = float(line.get("dispatched_qty") or line["requested_qty"])
        await supabase_client.rpc(
            "post_stock_movement",
            {
                "p_tenant_id": ctx.tenant_id,
                "p_warehouse_id": tr["to_warehouse_id"],
                "p_product_id": line["product_id"],
                "p_movement_type": "transfer_in",
                "p_quantity_delta": abs(qty),
                "p_unit_cost": float(line.get("unit_cost") or 0),
                "p_source_type": "stock_transfer",
                "p_source_id": transfer_id,
                "p_movement_line_key": f"in-{line['id']}",
                "p_actor_id": ctx.user_id,
                "p_notes": f"Transfer in {tr['transfer_number']}",
            },
            use_service_role=True,
        )
        await supabase_client.update(
            "stock_transfer_items",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{line['id']}"},
            {"received_qty": str(qty)},
            access_token=ctx.access_token,
        )

    updated = await supabase_client.update(
        "stock_transfers",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{transfer_id}"},
        {"status": "received", "received_at": datetime.now(timezone.utc).isoformat(), "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="STOCK_TRANSFER_RECEIVED", entity_type="stock_transfers", entity_id=transfer_id)
    return updated[0]


# ---------------------------------------------------------------------------
# Sales Order Stock Reservation, Pick Lists, Dispatches & Invoice Generation
# ---------------------------------------------------------------------------
class ReserveOrderPayload(BaseModel):
    warehouse_id: str


@router.post("/sales/orders/{order_id}/reserve")
async def reserve_sales_order_stock(
    order_id: str,
    payload: ReserveOrderPayload,
    ctx: AuthContext = Depends(require_permission("sales_orders.write")),
) -> dict:
    rows = await supabase_client.select(
        "sales_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{order_id}", "select": "*,sales_order_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Sales order not found.", status_code=404)
    so = rows[0]
    if so.get("status") not in {"draft", "confirmed", "partially_fulfilled"}:
        raise DomainError("INVALID_STATE", f"Cannot reserve stock when order status is '{so.get('status')}'.", status_code=409)

    balances = await supabase_client.select(
        "stock_balances",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "warehouse_id": f"eq.{payload.warehouse_id}", "select": "id,product_id,on_hand_qty,reserved_qty,available_qty"},
        access_token=ctx.access_token,
    )
    bal_map = {b["product_id"]: b for b in balances}

    reservations = []
    for line in so.get("sales_order_items", []):
        need = Decimal(str(line["ordered_qty"])) - Decimal(str(line.get("dispatched_qty") or 0))
        if need <= 0:
            continue
        bal = bal_map.get(line["product_id"])
        avail = Decimal(str(bal.get("available_qty") or 0)) if bal else Decimal("0")
        if avail < need:
            raise DomainError(
                "INSUFFICIENT_STOCK",
                f"Insufficient available stock for product {line['product_id']} (need {need}, available {avail}).",
                status_code=409,
            )
        res = await supabase_client.insert(
            "stock_reservations",
            {
                "tenant_id": ctx.tenant_id,
                "warehouse_id": payload.warehouse_id,
                "product_id": line["product_id"],
                "sales_order_item_id": line["id"],
                "source_type": "sales_order",
                "source_id": order_id,
                "reserved_qty": str(need),
                "consumed_qty": "0",
                "status": "active",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
        new_reserved = Decimal(str(bal.get("reserved_qty") or 0)) + need
        await supabase_client.update(
            "stock_balances",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{bal['id']}"},
            {"reserved_qty": str(new_reserved)},
            use_service_role=True,
        )
        reservations.append(res)

    await write_audit_log(ctx, action="STOCK_RESERVED", entity_type="sales_orders", entity_id=order_id, after_state={"warehouse_id": payload.warehouse_id, "count": len(reservations)})
    await emit_outbox_event(ctx, event_type="inventory.stock.reserved", aggregate_type="sales_orders", aggregate_id=order_id, payload={"warehouse_id": payload.warehouse_id})
    return {"order_id": order_id, "reservations": reservations}


class CreatePickListPayload(BaseModel):
    sales_order_id: str
    warehouse_id: str
    pick_number: str = Field(min_length=2, max_length=60)


@router.get("/operations/pick-lists")
async def list_pick_lists(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "pick_lists",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*,pick_list_items(*,products(sku,name))", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/operations/pick-lists", status_code=201)
async def create_pick_list(
    payload: CreatePickListPayload,
    ctx: AuthContext = Depends(require_permission("inventory.read")),
) -> dict:
    so_rows = await supabase_client.select(
        "sales_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{payload.sales_order_id}", "select": "*,sales_order_items(*)"},
        access_token=ctx.access_token,
    )
    if not so_rows:
        raise DomainError("NOT_FOUND", "Sales order not found.", status_code=404)
    so = so_rows[0]
    items = [l for l in so.get("sales_order_items", []) if Decimal(str(l["ordered_qty"])) > Decimal(str(l.get("dispatched_qty") or 0))]
    if not items:
        raise DomainError("NOTHING_TO_PICK", "All items on this sales order have already been dispatched.", status_code=409)

    pl = await supabase_client.insert(
        "pick_lists",
        {
            "tenant_id": ctx.tenant_id,
            "sales_order_id": payload.sales_order_id,
            "warehouse_id": payload.warehouse_id,
            "pick_number": payload.pick_number.strip().upper(),
            "assigned_to": ctx.user_id,
            "status": "draft",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for line in items:
        rem = Decimal(str(line["ordered_qty"])) - Decimal(str(line.get("dispatched_qty") or 0))
        await supabase_client.insert(
            "pick_list_items",
            {
                "tenant_id": ctx.tenant_id,
                "pick_list_id": pl["id"],
                "sales_order_item_id": line["id"],
                "product_id": line["product_id"],
                "requested_qty": str(rem),
                "picked_qty": "0",
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="PICK_LIST_CREATED", entity_type="pick_lists", entity_id=pl["id"], after_state={"pick_number": pl["pick_number"], "sales_order_id": payload.sales_order_id})
    return pl


@router.post("/operations/pick-lists/{pick_id}/complete")
async def complete_pick_list(
    pick_id: str,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    rows = await supabase_client.select(
        "pick_lists",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{pick_id}", "select": "*,pick_list_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Pick list not found.", status_code=404)
    pl = rows[0]
    if pl.get("status") in {"picked", "packed"}:
        return pl
    if pl.get("status") == "cancelled":
        raise DomainError("INVALID_STATE", "Cannot complete a cancelled pick list.", status_code=409)

    for line in pl.get("pick_list_items", []):
        await supabase_client.update(
            "pick_list_items",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{line['id']}"},
            {"picked_qty": str(line["requested_qty"])},
            access_token=ctx.access_token,
        )

    updated = await supabase_client.update(
        "pick_lists",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{pick_id}"},
        {"status": "picked", "picked_at": datetime.now(timezone.utc).isoformat(), "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="PICK_LIST_COMPLETED", entity_type="pick_lists", entity_id=pick_id)
    return updated[0]


class CreateDispatchPayload(BaseModel):
    sales_order_id: str
    warehouse_id: str
    branch_id: str
    pick_list_id: str | None = None
    dispatch_number: str = Field(min_length=2, max_length=60)
    carrier_name: str | None = None
    tracking_number: str | None = None
    notes: str | None = None


class DeliverDispatchPayload(BaseModel):
    proof_reference: str = Field(min_length=2, max_length=200)
    notes: str | None = None


@router.get("/operations/dispatches")
async def list_dispatches(ctx: AuthContext = Depends(require_permission("inventory.read"))) -> dict:
    rows = await supabase_client.select(
        "dispatches",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*,dispatch_items(*)", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/operations/dispatches", status_code=201)
async def create_dispatch(
    payload: CreateDispatchPayload,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    so_rows = await supabase_client.select(
        "sales_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{payload.sales_order_id}", "select": "*,sales_order_items(*)"},
        access_token=ctx.access_token,
    )
    if not so_rows:
        raise DomainError("NOT_FOUND", "Sales order not found.", status_code=404)
    so = so_rows[0]

    pick_status = None
    if payload.pick_list_id:
        pls = await supabase_client.select(
            "pick_lists",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{payload.pick_list_id}", "select": "status"},
            access_token=ctx.access_token,
        )
        if not pls:
            raise DomainError("NOT_FOUND", "Referenced pick list not found.", status_code=404)
        pick_status = pls[0].get("status")
        if pick_status not in {"picked", "packed"}:
            raise DomainError("PICK_NOT_READY", f"Cannot prepare dispatch while pick list status is '{pick_status}'.", status_code=409)

    items = [l for l in so.get("sales_order_items", []) if Decimal(str(l["ordered_qty"])) > Decimal(str(l.get("dispatched_qty") or 0))]
    if not items:
        raise DomainError("NOTHING_TO_DISPATCH", "No remaining quantities to dispatch on this order.", status_code=409)

    disp = await supabase_client.insert(
        "dispatches",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": payload.branch_id,
            "warehouse_id": payload.warehouse_id,
            "sales_order_id": payload.sales_order_id,
            "pick_list_id": payload.pick_list_id,
            "dispatch_number": payload.dispatch_number.strip().upper(),
            "carrier_name": payload.carrier_name,
            "tracking_number": payload.tracking_number,
            "status": "packed",
            "notes": payload.notes,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for line in items:
        rem = Decimal(str(line["ordered_qty"])) - Decimal(str(line.get("dispatched_qty") or 0))
        await supabase_client.insert(
            "dispatch_items",
            {
                "tenant_id": ctx.tenant_id,
                "dispatch_id": disp["id"],
                "sales_order_item_id": line["id"],
                "product_id": line["product_id"],
                "quantity": str(rem),
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="DISPATCH_CREATED", entity_type="dispatches", entity_id=disp["id"], after_state={"dispatch_number": disp["dispatch_number"]})
    return disp


@router.post("/operations/dispatches/{dispatch_id}/dispatch")
async def confirm_dispatch(
    dispatch_id: str,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    cached = await check_idempotency(ctx, f"ops.dispatch:{dispatch_id}", idempotency_key)
    if cached:
        return cached

    rows = await supabase_client.select(
        "dispatches",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{dispatch_id}", "select": "*,dispatch_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Dispatch not found.", status_code=404)
    disp = rows[0]
    if disp.get("status") in {"dispatched", "in_transit", "delivered"}:
        raise DomainError("ALREADY_DISPATCHED", "Dispatch has already been posted.", status_code=409)

    if disp.get("pick_list_id"):
        pls = await supabase_client.select(
            "pick_lists",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{disp['pick_list_id']}", "select": "status"},
            access_token=ctx.access_token,
        )
        if pls and pls[0].get("status") not in {"picked", "packed"}:
            raise DomainError("PICK_NOT_READY", "Pick list must be picked/packed before dispatching.", status_code=409)

    so_items_raw = await supabase_client.select(
        "sales_order_items",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "sales_order_id": f"eq.{disp['sales_order_id']}", "select": "*"},
        access_token=ctx.access_token,
    )
    so_item_map = {i["id"]: i for i in so_items_raw}

    for line in disp.get("dispatch_items", []):
        qty = Decimal(str(line["quantity"]))
        soi = so_item_map.get(line["sales_order_item_id"])
        if soi:
            rem = Decimal(str(soi["ordered_qty"])) - Decimal(str(soi.get("dispatched_qty") or 0))
            if qty > rem:
                raise DomainError("OVER_DISPATCH", f"Dispatch qty {qty} exceeds remaining order qty {rem}.", status_code=409)

        await supabase_client.rpc(
            "post_stock_movement",
            {
                "p_tenant_id": ctx.tenant_id,
                "p_warehouse_id": disp["warehouse_id"],
                "p_product_id": line["product_id"],
                "p_movement_type": "sales_dispatch",
                "p_quantity_delta": -float(qty),
                "p_unit_cost": 0,
                "p_source_type": "dispatch",
                "p_source_id": dispatch_id,
                "p_movement_line_key": line["id"],
                "p_actor_id": ctx.user_id,
                "p_notes": f"Dispatch {disp['dispatch_number']}",
            },
            use_service_role=True,
        )
        if soi:
            new_disp = Decimal(str(soi.get("dispatched_qty") or 0)) + qty
            await supabase_client.update(
                "sales_order_items",
                {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{soi['id']}"},
                {"dispatched_qty": str(new_disp)},
                access_token=ctx.access_token,
            )
        await _consume_reservations(
            tenant_id=ctx.tenant_id or "",
            warehouse_id=disp["warehouse_id"],
            product_id=line["product_id"],
            sales_order_id=disp["sales_order_id"],
            qty=qty,
            user_id=ctx.user_id,
        )

    # Update parent sales order fulfilment status
    refreshed_items = await supabase_client.select(
        "sales_order_items",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "sales_order_id": f"eq.{disp['sales_order_id']}", "select": "ordered_qty,dispatched_qty"},
        access_token=ctx.access_token,
    )
    all_fulfilled = all(Decimal(str(i.get("dispatched_qty") or 0)) >= Decimal(str(i["ordered_qty"])) for i in refreshed_items) if refreshed_items else False
    await supabase_client.update(
        "sales_orders",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{disp['sales_order_id']}"},
        {"status": "fulfilled" if all_fulfilled else "partially_fulfilled", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )

    updated = await supabase_client.update(
        "dispatches",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{dispatch_id}"},
        {"status": "dispatched", "dispatched_at": datetime.now(timezone.utc).isoformat(), "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="DISPATCH_POSTED", entity_type="dispatches", entity_id=dispatch_id, after_state={"status": "dispatched", "order_fulfilled": all_fulfilled})
    await emit_outbox_event(ctx, event_type="delivery.dispatch.completed", aggregate_type="dispatches", aggregate_id=dispatch_id, payload={"sales_order_id": disp["sales_order_id"]})
    await store_idempotency(ctx, f"ops.dispatch:{dispatch_id}", idempotency_key, {"dispatch_id": dispatch_id}, updated[0], resource_type="dispatches", resource_id=dispatch_id)
    return updated[0]


@router.post("/operations/dispatches/{dispatch_id}/deliver")
async def mark_delivered(
    dispatch_id: str,
    payload: DeliverDispatchPayload,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    rows = await supabase_client.select(
        "dispatches",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{dispatch_id}", "select": "id,status"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Dispatch not found.", status_code=404)
    if rows[0].get("status") not in {"dispatched", "in_transit"}:
        raise DomainError("INVALID_STATE", "Only dispatched shipments can be marked delivered.", status_code=409)

    updated = await supabase_client.update(
        "dispatches",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{dispatch_id}"},
        {"status": "delivered", "proof_reference": payload.proof_reference, "delivered_at": datetime.now(timezone.utc).isoformat(), "notes": payload.notes, "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="DISPATCH_DELIVERED", entity_type="dispatches", entity_id=dispatch_id, after_state={"proof_reference": payload.proof_reference})
    return updated[0]


@router.post("/sales/orders/{order_id}/generate-invoice", status_code=201)
async def generate_invoice_from_order(
    order_id: str,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(require_permission("invoices.write")),
) -> dict:
    cached = await check_idempotency(ctx, f"sales.gen_inv:{order_id}", idempotency_key)
    if cached:
        return cached

    rows = await supabase_client.select(
        "sales_orders",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{order_id}", "select": "*,sales_order_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Sales order not found.", status_code=404)
    so = rows[0]

    eligible_lines = []
    subtotal = Decimal("0")
    tax_total = Decimal("0")
    for line in so.get("sales_order_items", []):
        dispatched = Decimal(str(line.get("dispatched_qty") or 0))
        invoiced = Decimal(str(line.get("invoiced_qty") or 0))
        billable = dispatched - invoiced
        if billable > 0:
            unit_p = Decimal(str(line["unit_price"]))
            line_sub = (billable * unit_p).quantize(Decimal("0.01"))
            ratio = billable / Decimal(str(line["ordered_qty"])) if Decimal(str(line["ordered_qty"])) > 0 else Decimal("1")
            line_tax = (Decimal(str(line.get("tax_amount") or 0)) * ratio).quantize(Decimal("0.01"))
            subtotal += line_sub
            tax_total += line_tax
            eligible_lines.append((line, billable, line_sub, line_tax))

    if not eligible_lines:
        raise DomainError("NO_ELIGIBLE_FULFILMENT", "Dispatch items before generating an invoice (zero uninvoiced fulfilled quantity).", status_code=409)

    total = subtotal + tax_total
    today = date.today()
    inv_no = f"INV-{so['order_number']}-{datetime.now(timezone.utc).strftime('%H%M%S')}"
    inv = await supabase_client.insert(
        "invoices",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": so["branch_id"],
            "customer_id": so["customer_id"],
            "sales_order_id": order_id,
            "invoice_number": inv_no,
            "invoice_date": today.isoformat(),
            "due_date": today.isoformat(),
            "currency_code": so.get("currency_code", "INR"),
            "subtotal_amount": str(subtotal),
            "discount_amount": "0",
            "tax_amount": str(tax_total),
            "total_amount": str(total),
            "paid_amount": "0",
            "status": "posted",
            "posted_at": datetime.now(timezone.utc).isoformat(),
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for idx, (line, billable, line_sub, line_tax) in enumerate(eligible_lines, start=1):
        await supabase_client.insert(
            "invoice_items",
            {
                "tenant_id": ctx.tenant_id,
                "invoice_id": inv["id"],
                "sales_order_item_id": line["id"],
                "line_no": idx,
                "product_id": line["product_id"],
                "description": line["description"],
                "uom_id": line["uom_id"],
                "quantity": str(billable),
                "unit_price": str(line["unit_price"]),
                "discount_amount": "0",
                "tax_amount": str(line_tax),
                "line_total": str(line_sub + line_tax),
            },
            access_token=ctx.access_token,
        )
        new_inv_qty = Decimal(str(line.get("invoiced_qty") or 0)) + billable
        await supabase_client.update(
            "sales_order_items",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{line['id']}"},
            {"invoiced_qty": str(new_inv_qty)},
            access_token=ctx.access_token,
        )

    await supabase_client.insert(
        "accounts_receivable",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": so["branch_id"],
            "customer_id": so["customer_id"],
            "invoice_id": inv["id"],
            "invoice_date": today.isoformat(),
            "due_date": today.isoformat(),
            "currency_code": so.get("currency_code", "INR"),
            "original_amount": str(total),
            "settled_amount": "0",
            "status": "open",
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="INVOICE_GENERATED", entity_type="invoices", entity_id=inv["id"], after_state={"sales_order_id": order_id, "total": str(total)})
    await emit_outbox_event(ctx, event_type="finance.invoice.posted", aggregate_type="invoices", aggregate_id=inv["id"], payload={"total": str(total)})
    await store_idempotency(ctx, f"sales.gen_inv:{order_id}", idempotency_key, {"order_id": order_id}, inv, resource_type="invoices", resource_id=inv["id"])
    return inv


# ---------------------------------------------------------------------------
# Sales Returns
# ---------------------------------------------------------------------------
class ReturnItemInput(BaseModel):
    product_id: str
    sales_order_item_id: str | None = None
    quantity: Decimal = Field(gt=0)
    disposition: Literal["restock", "quarantine", "scrap"] = "restock"
    unit_refund_amount: Decimal = Field(default=Decimal("0"), ge=0)


class CreateReturnPayload(BaseModel):
    branch_id: str
    warehouse_id: str
    customer_id: str
    sales_order_id: str
    invoice_id: str | None = None
    return_number: str = Field(min_length=2, max_length=60)
    reason: str = Field(min_length=3, max_length=300)
    items: list[ReturnItemInput] = Field(min_length=1)


@router.get("/operations/returns")
async def list_returns(ctx: AuthContext = Depends(require_permission("sales_orders.read"))) -> dict:
    rows = await supabase_client.select(
        "sales_returns",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*,sales_return_items(*)", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/operations/returns", status_code=201)
async def create_return(
    payload: CreateReturnPayload,
    ctx: AuthContext = Depends(require_permission("sales_orders.write")),
) -> dict:
    ret = await supabase_client.insert(
        "sales_returns",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": payload.branch_id,
            "warehouse_id": payload.warehouse_id,
            "customer_id": payload.customer_id,
            "sales_order_id": payload.sales_order_id,
            "invoice_id": payload.invoice_id,
            "return_number": payload.return_number.strip().upper(),
            "return_date": date.today().isoformat(),
            "reason": payload.reason,
            "status": "submitted",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for item in payload.items:
        await supabase_client.insert(
            "sales_return_items",
            {
                "tenant_id": ctx.tenant_id,
                "sales_return_id": ret["id"],
                "sales_order_item_id": item.sales_order_item_id,
                "product_id": item.product_id,
                "quantity": str(item.quantity),
                "disposition": item.disposition,
                "unit_refund_amount": str(item.unit_refund_amount),
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="SALES_RETURN_CREATED", entity_type="sales_returns", entity_id=ret["id"], after_state={"return_number": ret["return_number"]})
    return ret


@router.post("/operations/returns/{return_id}/receive")
async def receive_return(
    return_id: str,
    ctx: AuthContext = Depends(require_permission("inventory.adjust")),
) -> dict:
    rows = await supabase_client.select(
        "sales_returns",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{return_id}", "select": "*,sales_return_items(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Sales return not found.", status_code=404)
    ret = rows[0]
    if ret.get("status") in {"received", "credited"}:
        raise DomainError("ALREADY_RECEIVED", "Sales return already received.", status_code=409)

    for line in ret.get("sales_return_items", []):
        if line.get("disposition") == "restock":
            await supabase_client.rpc(
                "post_stock_movement",
                {
                    "p_tenant_id": ctx.tenant_id,
                    "p_warehouse_id": ret["warehouse_id"],
                    "p_product_id": line["product_id"],
                    "p_movement_type": "sales_return",
                    "p_quantity_delta": float(line["quantity"]),
                    "p_unit_cost": 0,
                    "p_source_type": "sales_return",
                    "p_source_id": return_id,
                    "p_movement_line_key": line["id"],
                    "p_actor_id": ctx.user_id,
                    "p_notes": f"Restock return {ret['return_number']}",
                },
                use_service_role=True,
            )

    updated = await supabase_client.update(
        "sales_returns",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{return_id}"},
        {"status": "received", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="SALES_RETURN_RECEIVED", entity_type="sales_returns", entity_id=return_id)
    return updated[0]
