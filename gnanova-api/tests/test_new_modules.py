from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.api.hr_extensions import preview_employee_csv, validate_attendance_import
from app.api.intelligence_integrations import bucket_ageing, compute_campaign_roi
from app.api.operations import (
    compute_count_variances,
    validate_dispatch_eligibility,
    validate_invoice_eligibility,
    validate_transfer_warehouses,
)
from app.main import app
from app.services.agent_tools import TOOL_CATALOG

client = TestClient(app)


# ---------------------------------------------------------------------------
# Auth Guards on all new routers
# ---------------------------------------------------------------------------
def test_new_operations_endpoints_require_auth():
    assert client.get("/api/v1/inventory/adjustments").status_code == 401
    assert client.get("/api/v1/inventory/counts").status_code == 401
    assert client.get("/api/v1/inventory/transfers").status_code == 401
    assert client.get("/api/v1/operations/pick-lists").status_code == 401
    assert client.get("/api/v1/operations/dispatches").status_code == 401
    assert client.get("/api/v1/operations/returns").status_code == 401


def test_new_hr_and_intelligence_endpoints_require_auth():
    assert client.get("/api/v1/hr/attendance").status_code == 401
    assert client.get("/api/v1/hr/attendance/summary").status_code == 401
    assert client.get("/api/v1/hr/jobs").status_code == 401
    assert client.get("/api/v1/hr/candidates").status_code == 401
    assert client.get("/api/v1/hr/expenses").status_code == 401
    assert client.get("/api/v1/hr/employees/export").status_code == 401
    assert client.get("/api/v1/sales/intelligence/customers").status_code == 401
    assert client.get("/api/v1/sales/intelligence/campaigns").status_code == 401
    assert client.get("/api/v1/sales/follow-ups").status_code == 401
    assert client.get("/api/v1/integrations").status_code == 401
    assert client.get("/api/v1/finance/reports/summary").status_code == 401


def test_public_demo_request_validates_and_marks_simulated():
    resp = client.post(
        "/api/v1/public/demo-request",
        json={
            "full_name": "Aarav Mehta",
            "work_email": "aarav@example.com",
            "company_name": "Aster Trading Pvt Ltd",
            "industry": "Trading & Distribution",
        },
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["accepted"] is True
    assert body["simulated_delivery"] is True


# ---------------------------------------------------------------------------
# Operations & Fulfilment Invariants
# ---------------------------------------------------------------------------
def test_transfer_rejects_same_warehouse():
    with pytest.raises(ValueError, match="different"):
        validate_transfer_warehouses("wh-1", "wh-1")
    validate_transfer_warehouses("wh-1", "wh-2")


def test_dispatch_blocks_unpicked_list_and_overdispatch():
    with pytest.raises(ValueError, match="pick list"):
        validate_dispatch_eligibility("draft", Decimal("5"), Decimal("10"))
    with pytest.raises(ValueError, match="exceeds"):
        validate_dispatch_eligibility("picked", Decimal("11"), Decimal("10"))
    validate_dispatch_eligibility("picked", Decimal("5"), Decimal("10"))
    validate_dispatch_eligibility(None, Decimal("10"), Decimal("10"))


def test_invoice_blocks_billing_more_than_dispatched():
    with pytest.raises(ValueError, match="exceeds"):
        validate_invoice_eligibility(Decimal("4"), Decimal("6"), Decimal("3"))
    validate_invoice_eligibility(Decimal("4"), Decimal("6"), Decimal("2"))


def test_count_variances_computation():
    res = compute_count_variances([{"product_id": "p1", "system_qty": "10", "counted_qty": "7"}])
    assert res[0]["variance_qty"] == "-3"


# ---------------------------------------------------------------------------
# HR CSV Import Validators
# ---------------------------------------------------------------------------
def test_employee_csv_preview_catches_duplicates_and_missing():
    res = preview_employee_csv(
        [
            {"employee_code": "EMP-001", "first_name": "A", "last_name": "B", "designation": "Analyst"},
            {"employee_code": "EMP-002", "first_name": "C", "last_name": "D", "designation": "Manager"},
            {"employee_code": "EMP-002", "first_name": "E", "last_name": "F", "designation": "Lead"},
            {"employee_code": "", "first_name": "X", "last_name": "Y", "designation": "Intern"},
        ],
        existing_codes={"EMP-001"},
    )
    assert res["valid_count"] == 1
    assert res["duplicate_count"] == 2
    assert res["invalid_count"] == 1


def test_attendance_import_validator():
    res = validate_attendance_import(
        [
            {"employee_code": "EMP-001", "attendance_date": "2026-12-20", "status": "present"},
            {"employee_code": "EMP-001", "attendance_date": "2026-12-20", "status": "late"},
            {"employee_code": "UNKNOWN", "attendance_date": "2026-12-20", "status": "present"},
            {"employee_code": "EMP-002", "attendance_date": "2026-12-20", "status": "bogus"},
        ],
        valid_emp_codes={"EMP-001", "EMP-002"},
        existing_pairs=set(),
    )
    assert res["valid_count"] == 1
    assert res["duplicate_count"] == 1
    assert res["invalid_count"] == 2


# ---------------------------------------------------------------------------
# Campaign ROI, Ageing Buckets & Expanded AI Tool Governance
# ---------------------------------------------------------------------------
def test_campaign_roi_returns_none_without_spend():
    assert compute_campaign_roi(None, Decimal("100000")) is None
    assert compute_campaign_roi(Decimal("0"), Decimal("100000")) is None
    assert compute_campaign_roi(Decimal("50000"), Decimal("125000")) == Decimal("150.0")


def test_ageing_buckets_accurate():
    today = date(2026, 12, 20)
    buckets = bucket_ageing(
        [
            {"outstanding_amount": "100", "due_date": "2026-12-25"},  # current
            {"outstanding_amount": "200", "due_date": "2026-12-10"},  # 10d
            {"outstanding_amount": "300", "due_date": "2026-11-05"},  # 45d
            {"outstanding_amount": "400", "due_date": "2026-10-01"},  # 80d
            {"outstanding_amount": "500", "due_date": "2026-08-01"},  # 141d
        ],
        today=today,
    )
    assert buckets == {"current": "100.00", "1_30": "200.00", "31_60": "300.00", "61_90": "400.00", "90_plus": "500.00"}


def test_expanded_agent_tool_catalog_remains_safe():
    names = {t.name for t in TOOL_CATALOG}
    assert "hr.get_recruitment_summary" in names
    assert "hr.get_pending_expenses" in names
    assert "sales.get_customer_intelligence" in names
    assert "sales.get_campaign_attribution" in names
    assert "inventory.get_low_stock_replenishment" in names
    for t in TOOL_CATALOG:
        assert "sql" not in t.name.lower()
        assert "shell" not in t.name.lower()
        assert t.autonomy in {"L0", "L1"}
