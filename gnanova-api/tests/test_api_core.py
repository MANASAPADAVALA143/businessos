from decimal import Decimal
import pytest
from fastapi.testclient import TestClient

from app.core.invariants import enforce_maker_checker, validate_balanced_journal
from app.main import app

client = TestClient(app)


def test_root_endpoint():
    resp = client.get("/")
    assert resp.status_code == 200
    body = resp.json()
    assert body["docs"] == "/docs"
    assert "X-Correlation-ID" in resp.headers


def test_protected_endpoint_requires_bearer_token():
    resp = client.get("/api/v1/sales/leads")
    assert resp.status_code == 401
    err = resp.json()["error"]
    assert err["code"] == "UNAUTHORIZED"
    assert err["correlation_id"]


def test_forged_tenant_header_without_auth_fails():
    resp = client.get("/api/v1/dashboard/summary", headers={"X-Tenant-ID": "11111111-1111-4111-8111-111111111111"})
    assert resp.status_code == 401


def test_double_entry_balanced_journal_passes():
    dr, cr = validate_balanced_journal([
        {"debit": "11800.00", "credit": "0"},
        {"debit": "0", "credit": "10000.00"},
        {"debit": "0", "credit": "1800.00"},
    ])
    assert dr == Decimal("11800.00")
    assert cr == Decimal("11800.00")


def test_double_entry_unbalanced_journal_raises():
    with pytest.raises(ValueError, match="Unbalanced journal"):
        validate_balanced_journal([
            {"debit": "100", "credit": "0"},
            {"debit": "0", "credit": "90"},
        ])


def test_double_entry_two_sided_line_raises():
    with pytest.raises(ValueError, match="strictly either"):
        validate_balanced_journal([
            {"debit": "100", "credit": "10"},
            {"debit": "0", "credit": "90"},
        ])


def test_maker_checker_blocks_self_approval():
    with pytest.raises(ValueError, match="Maker-Checker violation"):
        enforce_maker_checker("user-1", "user-1", True)


def test_maker_checker_allows_different_approver():
    enforce_maker_checker("user-1", "user-2", True)
