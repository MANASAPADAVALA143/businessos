from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.core.errors import DomainError
from app.core.supabase_client import supabase_client


def _dec(value: object) -> Decimal:
    return Decimal(str(value or 0))


async def load_balance(tenant_id: str, employee_id: str, leave_type_id: str, year: int, access_token: str) -> dict:
    rows = await supabase_client.select(
        "leave_balances",
        params={
            "tenant_id": f"eq.{tenant_id}",
            "employee_id": f"eq.{employee_id}",
            "leave_type_id": f"eq.{leave_type_id}",
            "period_year": f"eq.{year}",
            "select": "*",
            "limit": "1",
        },
        access_token=access_token,
    )
    if rows:
        return rows[0]
    created = await supabase_client.insert(
        "leave_balances",
        {
            "tenant_id": tenant_id,
            "employee_id": employee_id,
            "leave_type_id": leave_type_id,
            "period_year": year,
            "opening_days": "0",
            "accrued_days": "0",
            "used_days": "0",
            "pending_days": "0",
        },
        access_token=access_token,
    )
    return created


async def reserve_pending_days(
    *,
    tenant_id: str,
    employee_id: str,
    leave_type_id: str,
    start_date: date,
    days: Decimal,
    access_token: str,
) -> dict:
    balance = await load_balance(tenant_id, employee_id, leave_type_id, start_date.year, access_token)
    available = _dec(balance.get("available_days"))
    if available < days:
        raise DomainError(
            "INSUFFICIENT_LEAVE",
            f"Leave balance is {available} day(s); requested {days}.",
            status_code=409,
        )
    pending = _dec(balance.get("pending_days")) + days
    updated = await supabase_client.update(
        "leave_balances",
        {"tenant_id": f"eq.{tenant_id}", "id": f"eq.{balance['id']}"},
        {"pending_days": str(pending)},
        access_token=access_token,
    )
    return updated[0] if updated else balance


async def apply_leave_decision(
    *,
    tenant_id: str,
    employee_id: str,
    leave_type_id: str,
    start_date: date,
    days: Decimal,
    decision: str,
    access_token: str,
) -> None:
    balance = await load_balance(tenant_id, employee_id, leave_type_id, start_date.year, access_token)
    pending = _dec(balance.get("pending_days"))
    used = _dec(balance.get("used_days"))
    reserved = pending >= days
    next_pending = pending - days if reserved else pending
    next_used = used + days if decision == "approved" else used
    if next_pending < 0:
        next_pending = Decimal("0")
    await supabase_client.update(
        "leave_balances",
        {"tenant_id": f"eq.{tenant_id}", "id": f"eq.{balance['id']}"},
        {"pending_days": str(next_pending), "used_days": str(next_used)},
        access_token=access_token,
    )
