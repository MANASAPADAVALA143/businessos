from datetime import date
from decimal import Decimal

import pytest

from app.core.errors import DomainError
from app.services import leave_ledger


@pytest.mark.asyncio
async def test_reserve_pending_days_rejects_insufficient_balance(monkeypatch):
    async def fake_load(*_args, **_kwargs):
        return {"id": "bal-1", "available_days": "1", "pending_days": "0", "used_days": "0"}

    monkeypatch.setattr(leave_ledger, "load_balance", fake_load)

    with pytest.raises(DomainError) as exc:
        await leave_ledger.reserve_pending_days(
            tenant_id="t1",
            employee_id="e1",
            leave_type_id="lt1",
            start_date=date(2026, 12, 20),
            days=Decimal("2"),
            access_token="token",
        )
    assert exc.value.code == "INSUFFICIENT_LEAVE"
    assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_apply_leave_decision_moves_pending_to_used(monkeypatch):
    updates: list[dict] = []

    async def fake_load(*_args, **_kwargs):
        return {"id": "bal-1", "available_days": "8", "pending_days": "2", "used_days": "1"}

    async def fake_update(_table, _filters, payload, **_kwargs):
        updates.append(payload)
        return [payload]

    monkeypatch.setattr(leave_ledger, "load_balance", fake_load)
    monkeypatch.setattr(leave_ledger.supabase_client, "update", fake_update)

    await leave_ledger.apply_leave_decision(
        tenant_id="t1",
        employee_id="e1",
        leave_type_id="lt1",
        start_date=date(2026, 12, 20),
        days=Decimal("2"),
        decision="approved",
        access_token="token",
    )
    assert updates[0]["pending_days"] == "0"
    assert updates[0]["used_days"] == "3"


@pytest.mark.asyncio
async def test_apply_leave_decision_releases_pending_on_reject(monkeypatch):
    updates: list[dict] = []

    async def fake_load(*_args, **_kwargs):
        return {"id": "bal-1", "available_days": "8", "pending_days": "2", "used_days": "1"}

    async def fake_update(_table, _filters, payload, **_kwargs):
        updates.append(payload)
        return [payload]

    monkeypatch.setattr(leave_ledger, "load_balance", fake_load)
    monkeypatch.setattr(leave_ledger.supabase_client, "update", fake_update)

    await leave_ledger.apply_leave_decision(
        tenant_id="t1",
        employee_id="e1",
        leave_type_id="lt1",
        start_date=date(2026, 12, 20),
        days=Decimal("2"),
        decision="rejected",
        access_token="token",
    )
    assert updates[0]["pending_days"] == "0"
    assert updates[0]["used_days"] == "1"
