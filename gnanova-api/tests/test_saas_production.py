from fastapi.testclient import TestClient

from app.api.team import hash_invite_token
from app.core.rate_limit import SlidingWindowRateLimiter
from app.main import app

client = TestClient(app)


def test_liveness_probe_and_security_headers():
    resp = client.get("/api/v1/health/live")
    assert resp.status_code == 200
    assert resp.json() == {"status": "alive"}
    assert resp.headers.get("X-Content-Type-Options") == "nosniff"
    assert resp.headers.get("X-Frame-Options") == "DENY"
    assert resp.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    assert resp.headers.get("Cache-Control") == "no-store"
    assert "X-Correlation-ID" in resp.headers


def test_rate_limiter_enforces_burst_limit():
    limiter = SlidingWindowRateLimiter()
    assert limiter.allow("ip-1:api", limit=2, window_seconds=60)[0] is True
    assert limiter.allow("ip-1:api", limit=2, window_seconds=60)[0] is True
    allowed, retry_after = limiter.allow("ip-1:api", limit=2, window_seconds=60)
    assert allowed is False
    assert retry_after >= 1


def test_invite_token_is_sha256_hashed_not_plaintext():
    raw = "secret-invite-token-value-123456"
    digest = hash_invite_token(raw)
    assert digest != raw
    assert len(digest) == 64
    assert digest == hash_invite_token(raw)


def test_team_endpoints_require_authentication():
    assert client.get("/api/v1/team/members").status_code == 401
    assert client.get("/api/v1/team/roles").status_code == 401
    assert client.get("/api/v1/team/invitations").status_code == 401
    assert client.post("/api/v1/team/invitations", json={"email": "new@company.com"}).status_code == 401
    assert client.post("/api/v1/team/invitations/accept", json={"token": "a" * 32}).status_code == 401


def test_master_crud_endpoints_require_authentication():
    assert client.post("/api/v1/master/customers", json={"customer_code": "C1", "name": "Acme"}).status_code == 401
    assert client.post("/api/v1/master/vendors", json={"vendor_code": "V1", "name": "Supply"}).status_code == 401
    assert client.post("/api/v1/master/products", json={"sku": "SKU-1", "name": "Widget"}).status_code == 401
    assert client.post(
        "/api/v1/hr/leave-requests",
        json={"employee_id": "00000000-0000-0000-0000-000000000001", "start_date": "2026-12-20", "end_date": "2026-12-21", "reason": "Personal"},
    ).status_code == 401
    assert client.post(
        "/api/v1/finance/journals",
        json={
            "journal_number": "JE-1",
            "posting_date": "2026-12-20",
            "description": "Test",
            "lines": [
                {"account_id": "00000000-0000-0000-0000-000000000001", "debit": 100, "credit": 0},
                {"account_id": "00000000-0000-0000-0000-000000000002", "debit": 0, "credit": 100},
            ],
        },
    ).status_code == 401
    assert client.post(
        "/api/v1/documents/register",
        json={
            "bucket_name": "business-documents",
            "storage_key": "tenant/business/documents/test.pdf",
            "title": "Test Doc",
            "original_filename": "test.pdf",
            "mime_type": "application/pdf",
            "file_size_bytes": 1200,
        },
    ).status_code == 401


def test_rate_limiter_prunes_overflow_buckets():
    limiter = SlidingWindowRateLimiter(max_buckets=3)
    for i in range(6):
        assert limiter.allow(f"ip-{i}:api", limit=5, window_seconds=60)[0] is True
    assert len(limiter._buckets) <= 4


def test_proxy_forwarded_ip_isolated_in_rate_limiter():
    from app.core.rate_limit import rate_limiter

    rate_limiter.reset()
    r1 = client.get("/api/v1/auth/me", headers={"X-Forwarded-For": "203.0.113.10, 10.0.0.1"})
    r2 = client.get("/api/v1/auth/me", headers={"X-Forwarded-For": "203.0.113.11, 10.0.0.1"})
    assert r1.status_code == 401
    assert r2.status_code == 401
    assert "203.0.113.10:api" in rate_limiter._buckets
    assert "203.0.113.11:api" in rate_limiter._buckets


def test_supabase_client_retries_transient_get_timeout():
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    import httpx
    from app.core.config import Settings
    from app.core.supabase_client import SupabaseRestClient

    async def _run():
        c = SupabaseRestClient()
        c.settings = Settings(_env_file=None, supabase_url="https://example.supabase.co", supabase_anon_key="anon-key")
        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.json.return_value = [{"id": "1"}]

        mock_http = AsyncMock()
        mock_http.is_closed = False
        mock_http.get = AsyncMock(side_effect=[httpx.ConnectTimeout("timeout"), ok_resp])
        c._clients[id(asyncio.get_running_loop())] = mock_http
        rows = await c.select("tenants")
        assert rows == [{"id": "1"}]
        assert mock_http.get.await_count == 2
        await c.aclose()

    asyncio.run(_run())
