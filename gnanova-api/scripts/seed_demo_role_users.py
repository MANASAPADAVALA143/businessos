"""Create confirmed demo Auth users for every starter role on the demo tenant.

DEV / STAGING ONLY.
Reads the shared demo password from gnanova-web/.env and never prints it.
"""

from __future__ import annotations

import asyncio
import sys
from datetime import datetime, timezone
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.config import get_settings
from app.core.rbac_seed import ensure_role_permissions
from app.core.supabase_client import supabase_client

DEMO_TENANT_ID = "11111111-1111-4111-8111-111111111111"
WEB_ENV = ROOT.parent / "gnanova-web" / ".env"

ROLE_DEMOS = [
    ("sales_manager", "Demo Sales Manager", "demo.sales.manager@gnanova.app"),
    ("salesperson", "Demo Salesperson", "demo.salesperson@gnanova.app"),
    ("procurement_manager", "Demo Procurement Manager", "demo.procurement@gnanova.app"),
    ("warehouse_manager", "Demo Warehouse Manager", "demo.warehouse@gnanova.app"),
    ("finance_manager", "Demo Finance Manager", "demo.finance@gnanova.app"),
    ("hr_manager", "Demo HR Manager", "demo.hr@gnanova.app"),
    ("employee", "Demo Employee", "demo.employee@gnanova.app"),
    ("approver", "Demo Approver", "demo.approver@gnanova.app"),
    ("auditor", "Demo Auditor", "demo.auditor@gnanova.app"),
]


def _read_web_env() -> dict[str, str]:
    values: dict[str, str] = {}
    if not WEB_ENV.exists():
        raise SystemExit("gnanova-web/.env is missing.")
    for raw in WEB_ENV.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip()
    return values


def _admin_headers() -> dict[str, str]:
    settings = get_settings()
    if not settings.has_service_role or not settings.supabase_url:
        raise SystemExit("Supabase service role is not configured in gnanova-api/.env.")
    key = settings.supabase_service_role_key
    return {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }


async def _list_auth_users(client: httpx.AsyncClient, base_url: str) -> dict[str, dict]:
    users: dict[str, dict] = {}
    page = 1
    while True:
        resp = await client.get(
            f"{base_url}/auth/v1/admin/users",
            params={"page": page, "per_page": 200},
            headers=_admin_headers(),
        )
        if resp.status_code >= 400:
            raise SystemExit(f"Could not list Auth users ({resp.status_code}).")
        payload = resp.json()
        batch = payload.get("users") if isinstance(payload, dict) else payload
        if not batch:
            break
        for user in batch:
            email = str(user.get("email") or "").strip().lower()
            if email:
                users[email] = user
        if len(batch) < 200:
            break
        page += 1
    return users


async def _ensure_auth_user(
    client: httpx.AsyncClient,
    base_url: str,
    existing: dict[str, dict],
    *,
    email: str,
    password: str,
    full_name: str,
) -> str:
    found = existing.get(email.lower())
    body = {
        "email": email,
        "password": password,
        "email_confirm": True,
        "user_metadata": {"full_name": full_name},
    }
    if found:
        resp = await client.put(
            f"{base_url}/auth/v1/admin/users/{found['id']}",
            json=body,
            headers=_admin_headers(),
        )
        if resp.status_code >= 400:
            raise SystemExit(f"Could not update demo user {email} ({resp.status_code}).")
        return str(found["id"])

    resp = await client.post(
        f"{base_url}/auth/v1/admin/users",
        json=body,
        headers=_admin_headers(),
    )
    if resp.status_code >= 400:
        raise SystemExit(f"Could not create demo user {email} ({resp.status_code}).")
    created = resp.json()
    user_id = created.get("id")
    if not user_id:
        raise SystemExit(f"Auth create for {email} returned no user id.")
    return str(user_id)


async def _ensure_profile(user_id: str, email: str, full_name: str) -> None:
    rows = await supabase_client.select(
        "user_profiles",
        params={"id": f"eq.{user_id}", "select": "id", "limit": "1"},
        use_service_role=True,
    )
    if rows:
        await supabase_client.update(
            "user_profiles",
            {"id": f"eq.{user_id}"},
            {"full_name": full_name, "email": email, "is_active": True},
            use_service_role=True,
        )
        return
    await supabase_client.insert(
        "user_profiles",
        {"id": user_id, "full_name": full_name, "email": email, "is_active": True},
        use_service_role=True,
    )


async def _ensure_membership(user_id: str, branch_id: str | None) -> str:
    rows = await supabase_client.select(
        "memberships",
        params={
            "tenant_id": f"eq.{DEMO_TENANT_ID}",
            "user_id": f"eq.{user_id}",
            "select": "id",
            "limit": "1",
        },
        use_service_role=True,
    )
    payload = {
        "all_branches": True,
        "is_owner": False,
        "status": "active",
        "joined_at": datetime.now(timezone.utc).isoformat(),
    }
    if branch_id:
        payload["default_branch_id"] = branch_id
    if rows:
        await supabase_client.update(
            "memberships",
            {"id": f"eq.{rows[0]['id']}"},
            payload,
            use_service_role=True,
        )
        return str(rows[0]["id"])
    created = await supabase_client.insert(
        "memberships",
        {
            "tenant_id": DEMO_TENANT_ID,
            "user_id": user_id,
            **payload,
        },
        use_service_role=True,
    )
    return str(created["id"])


async def _ensure_role_link(membership_id: str, role_id: str) -> None:
    existing = await supabase_client.select(
        "membership_roles",
        params={
            "tenant_id": f"eq.{DEMO_TENANT_ID}",
            "membership_id": f"eq.{membership_id}",
            "select": "id,role_id",
        },
        use_service_role=True,
    )
    keep = False
    for row in existing:
        if row.get("role_id") == role_id:
            keep = True
            continue
        await supabase_client.delete(
            "membership_roles",
            {"id": f"eq.{row['id']}"},
            use_service_role=True,
        )
    if keep:
        return
    await supabase_client.insert(
        "membership_roles",
        {
            "tenant_id": DEMO_TENANT_ID,
            "membership_id": membership_id,
            "role_id": role_id,
        },
        use_service_role=True,
    )


async def main() -> None:
    web_env = _read_web_env()
    password = web_env.get("VITE_DEMO_PASSWORD") or ""
    if not password:
        raise SystemExit("VITE_DEMO_PASSWORD is missing from gnanova-web/.env.")

    settings = get_settings()
    base_url = settings.supabase_url.rstrip("/")
    await ensure_role_permissions(DEMO_TENANT_ID)

    roles = await supabase_client.select(
        "roles",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,code"},
        use_service_role=True,
    )
    role_by_code = {row["code"]: row["id"] for row in roles}
    missing_roles = [code for code, _, _ in ROLE_DEMOS if code not in role_by_code]
    if missing_roles:
        raise SystemExit(f"Demo tenant is missing roles: {', '.join(missing_roles)}")

    branches = await supabase_client.select(
        "branches",
        params={
            "tenant_id": f"eq.{DEMO_TENANT_ID}",
            "select": "id,is_headquarters",
            "order": "is_headquarters.desc",
            "limit": "1",
        },
        use_service_role=True,
    )
    branch_id = branches[0]["id"] if branches else None

    async with httpx.AsyncClient(timeout=20.0) as client:
        existing = await _list_auth_users(client, base_url)
        for code, full_name, email in ROLE_DEMOS:
            user_id = await _ensure_auth_user(
                client,
                base_url,
                existing,
                email=email,
                password=password,
                full_name=full_name,
            )
            await _ensure_profile(user_id, email, full_name)
            membership_id = await _ensure_membership(user_id, branch_id)
            await _ensure_role_link(membership_id, role_by_code[code])
            print(f"ready {code} {email}")


if __name__ == "__main__":
    asyncio.run(main())
