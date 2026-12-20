from fastapi.testclient import TestClient

from app.core.security import AuthContext
from app.main import app

client = TestClient(app)

TENANT_A = "11111111-1111-4111-8111-111111111111"
TENANT_B = "22222222-2222-4222-8222-222222222222"


def test_workspace_snapshot_requires_auth_even_with_tenant_header():
    resp = client.get("/api/v1/workspace/snapshot", headers={"X-Tenant-ID": TENANT_A})
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "UNAUTHORIZED"


def test_forged_tenant_header_cannot_read_other_tenant_without_jwt():
    resp = client.get(
        "/api/v1/workspace/snapshot",
        headers={"X-Tenant-ID": TENANT_B, "Authorization": "Bearer forged-token"},
    )
    assert resp.status_code in {401, 403}


def test_payroll_import_requires_authentication():
    resp = client.post(
        "/api/v1/hr/payroll/import",
        headers={"X-Tenant-ID": TENANT_A},
        json={"period_label": "2026-12", "rows": [{"employee_code": "EMP-001", "gross_amount": 1000}]},
    )
    assert resp.status_code == 401


def test_leave_decide_requires_authentication():
    resp = client.post(
        "/api/v1/hr/leave-requests/00000000-0000-0000-0000-000000000001/decide",
        headers={"X-Tenant-ID": TENANT_B},
        json={"decision": "approved"},
    )
    assert resp.status_code == 401


def test_auth_context_requires_authentication():
    resp = client.get("/api/v1/auth/context", headers={"X-Tenant-ID": TENANT_A})
    assert resp.status_code == 401


def test_owner_bypass_does_not_leak_across_permission_helper():
    owner = AuthContext(
        user_id="user-a",
        email="owner@example.com",
        access_token="token",
        tenant_id=TENANT_A,
        is_owner=True,
        permissions=set(),
    )
    member = AuthContext(
        user_id="user-b",
        email="sales@example.com",
        access_token="token",
        tenant_id=TENANT_A,
        is_owner=False,
        permissions={"sales.read"},
    )
    other_tenant = AuthContext(
        user_id="user-c",
        email="other@example.com",
        access_token="token",
        tenant_id=TENANT_B,
        is_owner=False,
        permissions={"sales.read"},
    )
    assert owner.has_permission("finance.ap.write") is True
    assert member.has_permission("finance.ap.write") is False
    assert member.has_permission("sales.read") is True
    assert other_tenant.tenant_id != member.tenant_id
    assert other_tenant.has_permission("finance.read") is False


def test_docs_remain_available_outside_production():
    resp = client.get("/")
    assert resp.status_code == 200
    assert resp.json()["docs"] == "/docs"
