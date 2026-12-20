from __future__ import annotations

import asyncio
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.errors import DomainError


class SupabaseRestClient:
    """
    Pooled async client for Supabase Auth, PostgREST, RPC, and private Storage.
    Reuses HTTP keep-alive connections per event loop and retries transient
    network faults on idempotent GET reads.
    """

    def __init__(self) -> None:
        self.settings = get_settings()
        self._clients: dict[int, httpx.AsyncClient] = {}

    def _get_client(self) -> httpx.AsyncClient:
        loop_id = id(asyncio.get_running_loop())
        client = self._clients.get(loop_id)
        if client is None or client.is_closed:
            client = httpx.AsyncClient(
                timeout=httpx.Timeout(12.0, connect=5.0),
                limits=httpx.Limits(max_connections=100, max_keepalive_connections=20, keepalive_expiry=30.0),
            )
            self._clients[loop_id] = client
        return client

    async def aclose(self) -> None:
        for client in list(self._clients.values()):
            if not client.is_closed:
                await client.aclose()
        self._clients.clear()

    async def _get_with_retry(self, url: str, *, headers: dict[str, str], params: dict[str, str] | None = None, timeout: float = 10.0) -> httpx.Response:
        client = self._get_client()
        last_exc: Exception | None = None
        for attempt in range(2):
            try:
                return await client.get(url, params=params, headers=headers, timeout=timeout)
            except (httpx.ConnectTimeout, httpx.ReadTimeout, httpx.ConnectError, httpx.RemoteProtocolError) as exc:
                last_exc = exc
                if attempt == 0:
                    await asyncio.sleep(0.12)
        assert last_exc is not None
        raise last_exc

    @property
    def base_url(self) -> str:
        return self.settings.supabase_url.strip().rstrip("/")

    def _ensure_configured(self) -> None:
        if not self.base_url or not self.settings.supabase_anon_key.strip():
            raise DomainError(
                "SUPABASE_NOT_CONFIGURED",
                "Supabase URL or anon key is not configured in gnanova-api/.env.",
                status_code=503,
            )

    def _headers(self, access_token: str | None = None, use_service_role: bool = False) -> dict[str, str]:
        if use_service_role:
            if not self.settings.has_service_role:
                raise DomainError(
                    "SERVICE_ROLE_MISSING",
                    "SUPABASE_SERVICE_ROLE_KEY is not configured in gnanova-api/.env.",
                    status_code=503,
                )
            api_key = self.settings.supabase_service_role_key
            bearer = api_key
        else:
            api_key = self.settings.supabase_anon_key
            bearer = access_token or api_key

        headers = {
            "apikey": api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        # Supabase publishable keys (sb_publishable_*) use apikey header for anon;
        # real user JWTs are sent as Bearer token.
        if access_token or use_service_role:
            headers["Authorization"] = f"Bearer {bearer}"
        elif api_key.startswith("eyJ"):
            headers["Authorization"] = f"Bearer {api_key}"
        return headers

    async def health(self) -> dict[str, Any]:
        if not self.base_url:
            return {"reachable": False, "reason": "SUPABASE_URL missing"}
        try:
            resp = await self._get_with_retry(f"{self.base_url}/auth/v1/health", headers=self._headers(), timeout=6.0)
            return {
                "reachable": resp.status_code == 200,
                "auth_status": resp.status_code,
                "auth_body": resp.json() if resp.headers.get("content-type", "").startswith("application/json") else None,
            }
        except Exception as exc:
            return {"reachable": False, "reason": str(exc)}

    async def schema_ready(self) -> dict[str, Any]:
        """Checks whether Phase 1+ tables from SUPABASE_SCHEMA.sql exist in public schema."""
        if not self.base_url:
            return {"ready": False, "tables_checked": 0}
        try:
            resp = await self._get_with_retry(
                f"{self.base_url}/rest/v1/permissions?select=key&limit=1",
                headers=self._headers(),
                timeout=6.0,
            )
            # 200 (even empty with RLS) or 401/403 means PostgREST sees the table.
            # PGRST205 / 404 means SUPABASE_SCHEMA.sql has not been applied yet.
            if resp.status_code == 200:
                return {"ready": True, "status": 200, "note": "Schema reachable"}
            body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
            code = body.get("code", "")
            if resp.status_code == 404 or code in {"PGRST205", "42P01"}:
                return {"ready": False, "status": resp.status_code, "note": "Run database/*.sql migrations in Supabase SQL Editor"}
            return {"ready": True, "status": resp.status_code, "note": "Table exists (RLS active)"}
        except Exception as exc:
            return {"ready": False, "note": str(exc)}

    async def get_auth_user(self, access_token: str) -> dict[str, Any]:
        self._ensure_configured()
        try:
            resp = await self._get_with_retry(
                f"{self.base_url}/auth/v1/user",
                headers=self._headers(access_token=access_token),
                timeout=8.0,
            )
        except httpx.RequestError as exc:
            raise DomainError(
                "DATABASE_UNREACHABLE",
                f"Unable to reach Supabase Auth ({exc.__class__.__name__}).",
                status_code=503,
            ) from exc
        if resp.status_code != 200:
            raise DomainError("INVALID_TOKEN", "Invalid or expired Supabase session token.", status_code=401)
        return resp.json()

    async def select(
        self,
        table: str,
        *,
        params: dict[str, str] | None = None,
        access_token: str | None = None,
        use_service_role: bool = False,
    ) -> list[dict[str, Any]]:
        self._ensure_configured()
        try:
            resp = await self._get_with_retry(
                f"{self.base_url}/rest/v1/{table}",
                params=params,
                headers=self._headers(access_token=access_token, use_service_role=use_service_role),
                timeout=10.0,
            )
        except httpx.RequestError as exc:
            raise DomainError(
                "DATABASE_UNREACHABLE",
                f"Unable to reach Supabase database ({exc.__class__.__name__}).",
                status_code=503,
            ) from exc
        if resp.status_code >= 400:
            self._raise_postgrest(resp)
        return resp.json()

    async def insert(
        self,
        table: str,
        payload: dict[str, Any],
        *,
        access_token: str | None = None,
        use_service_role: bool = False,
    ) -> dict[str, Any]:
        self._ensure_configured()
        headers = self._headers(access_token=access_token, use_service_role=use_service_role)
        headers["Prefer"] = "return=representation"
        try:
            resp = await self._get_client().post(f"{self.base_url}/rest/v1/{table}", json=payload, headers=headers)
        except httpx.RequestError as exc:
            raise DomainError(
                "DATABASE_UNREACHABLE",
                f"Unable to reach Supabase database ({exc.__class__.__name__}).",
                status_code=503,
            ) from exc
        if resp.status_code >= 400:
            self._raise_postgrest(resp)
        rows = resp.json()
        return rows[0] if isinstance(rows, list) and rows else rows

    async def update(
        self,
        table: str,
        match_params: dict[str, str],
        payload: dict[str, Any],
        *,
        access_token: str | None = None,
        use_service_role: bool = False,
    ) -> list[dict[str, Any]]:
        self._ensure_configured()
        headers = self._headers(access_token=access_token, use_service_role=use_service_role)
        headers["Prefer"] = "return=representation"
        try:
            resp = await self._get_client().patch(
                f"{self.base_url}/rest/v1/{table}",
                params=match_params,
                json=payload,
                headers=headers,
            )
        except httpx.RequestError as exc:
            raise DomainError(
                "DATABASE_UNREACHABLE",
                f"Unable to reach Supabase database ({exc.__class__.__name__}).",
                status_code=503,
            ) from exc
        if resp.status_code >= 400:
            self._raise_postgrest(resp)
        return resp.json()

    async def delete(
        self,
        table: str,
        match_params: dict[str, str],
        *,
        access_token: str | None = None,
        use_service_role: bool = False,
    ) -> list[dict[str, Any]]:
        self._ensure_configured()
        headers = self._headers(access_token=access_token, use_service_role=use_service_role)
        headers["Prefer"] = "return=representation"
        try:
            resp = await self._get_client().delete(
                f"{self.base_url}/rest/v1/{table}",
                params=match_params,
                headers=headers,
            )
        except httpx.RequestError as exc:
            raise DomainError(
                "DATABASE_UNREACHABLE",
                f"Unable to reach Supabase database ({exc.__class__.__name__}).",
                status_code=503,
            ) from exc
        if resp.status_code >= 400:
            self._raise_postgrest(resp)
        if not resp.content:
            return []
        data = resp.json()
        return data if isinstance(data, list) else [data]

    async def rpc(
        self,
        fn_name: str,
        args: dict[str, Any],
        *,
        access_token: str | None = None,
        use_service_role: bool = False,
        schema: str = "public",
    ) -> Any:
        self._ensure_configured()
        headers = self._headers(access_token=access_token, use_service_role=use_service_role)
        # Supabase exposes `public` by default. The app schema is not in the Data API
        # schema list, so stock writes go through the public SECURITY DEFINER wrapper.
        if schema and schema != "public":
            headers["Content-Profile"] = schema
        try:
            resp = await self._get_client().post(f"{self.base_url}/rest/v1/rpc/{fn_name}", json=args, headers=headers)
        except httpx.RequestError as exc:
            raise DomainError(
                "DATABASE_UNREACHABLE",
                f"Unable to reach Supabase database ({exc.__class__.__name__}).",
                status_code=503,
            ) from exc
        if resp.status_code >= 400:
            self._raise_postgrest(resp)
        return resp.json()

    async def create_signed_url(
        self,
        bucket: str,
        storage_path: str,
        expires_in: int = 120,
        *,
        access_token: str | None = None,
    ) -> dict[str, Any]:
        self._ensure_configured()
        try:
            resp = await self._get_client().post(
                f"{self.base_url}/storage/v1/object/sign/{bucket}/{storage_path}",
                json={"expiresIn": max(30, min(expires_in, 600))},
                headers=self._headers(access_token=access_token),
            )
        except httpx.RequestError as exc:
            raise DomainError(
                "DATABASE_UNREACHABLE",
                f"Unable to reach Supabase Storage ({exc.__class__.__name__}).",
                status_code=503,
            ) from exc
        if resp.status_code >= 400:
            raise DomainError("STORAGE_SIGN_FAILED", f"Could not sign URL for {bucket}/{storage_path}.", status_code=resp.status_code)
        data = resp.json()
        signed_path = data.get("signedURL", "")
        return {"signed_url": f"{self.base_url}/storage/v1{signed_path}" if signed_path.startswith("/") else signed_path, "expires_in": expires_in}

    async def download_object(
        self,
        bucket: str,
        storage_path: str,
        *,
        access_token: str | None = None,
        use_service_role: bool = False,
    ) -> tuple[bytes, str]:
        self._ensure_configured()
        try:
            resp = await self._get_client().get(
                f"{self.base_url}/storage/v1/object/{bucket}/{storage_path}",
                headers=self._headers(access_token=access_token, use_service_role=use_service_role),
                timeout=20.0,
            )
        except httpx.RequestError as exc:
            raise DomainError(
                "DATABASE_UNREACHABLE",
                f"Unable to reach Supabase Storage ({exc.__class__.__name__}).",
                status_code=503,
            ) from exc
        if resp.status_code >= 400:
            raise DomainError("STORAGE_DOWNLOAD_FAILED", f"Could not download {bucket}/{storage_path}.", status_code=resp.status_code)
        return resp.content, resp.headers.get("content-type", "application/octet-stream")

    @staticmethod
    def _raise_postgrest(resp: httpx.Response) -> None:
        try:
            body = resp.json()
        except Exception:
            body = {}
        code = body.get("code", "DATABASE_ERROR")
        msg = body.get("message", "Database operation failed.")
        if code in {"PGRST205", "42P01"}:
            raise DomainError(
                "SCHEMA_NOT_APPLIED",
                "Database schema not found in Supabase. Apply database/SUPABASE_SCHEMA.sql first.",
                status_code=503,
            )
        if code == "23505":
            raise DomainError("DUPLICATE_RECORD", msg, status_code=409)
        if code in {"23514", "23503"}:
            raise DomainError("CONSTRAINT_VIOLATION", msg, status_code=400)
        raise DomainError(str(code), msg, status_code=resp.status_code if 400 <= resp.status_code < 500 else 502)


supabase_client = SupabaseRestClient()
