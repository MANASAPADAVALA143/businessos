from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

from fastapi import Depends, Header

from app.core.errors import DomainError
from app.core.supabase_client import supabase_client


@dataclass
class AuthContext:
    user_id: str
    email: str
    access_token: str
    tenant_id: str | None = None
    is_owner: bool = False
    all_branches: bool = False
    permissions: set[str] = field(default_factory=set)
    role_codes: set[str] = field(default_factory=set)
    role_names: list[str] = field(default_factory=list)
    system_service_role: bool = False

    def has_permission(self, key: str) -> bool:
        return self.is_owner or key in self.permissions


def _extract_bearer(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise DomainError("UNAUTHORIZED", "Missing Bearer Supabase access token.", status_code=401)
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise DomainError("UNAUTHORIZED", "Empty access token.", status_code=401)
    return token


async def get_authenticated_user(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> AuthContext:
    """Validates the Supabase JWT against Supabase Auth. Never trusts user_metadata for RBAC."""
    token = _extract_bearer(authorization)
    user = await supabase_client.get_auth_user(token)
    user_id = user.get("id")
    if not user_id:
        raise DomainError("UNAUTHORIZED", "Authenticated user ID missing.", status_code=401)
    return AuthContext(
        user_id=user_id,
        email=user.get("email", ""),
        access_token=token,
    )


async def get_tenant_context(
    auth: AuthContext = Depends(get_authenticated_user),
    x_tenant_id: str | None = Header(default=None, alias="X-Tenant-ID"),
) -> AuthContext:
    """
    Resolves tenant membership SERVER-SIDE from public.memberships.
    A client-supplied X-Tenant-ID is strictly a selector hint — NEVER proof of access.
    """
    params = {"user_id": f"eq.{auth.user_id}", "status": "eq.active", "select": "id,tenant_id,is_owner,all_branches"}
    if x_tenant_id:
        params["tenant_id"] = f"eq.{x_tenant_id}"

    memberships = await supabase_client.select("memberships", params=params, access_token=auth.access_token)
    if not memberships:
        raise DomainError(
            "TENANT_ACCESS_DENIED",
            "No active tenant membership found for this user. Create or join a workspace first.",
            status_code=403,
        )

    membership = memberships[0]
    auth.tenant_id = membership["tenant_id"]
    auth.is_owner = bool(membership.get("is_owner", False))
    auth.all_branches = bool(membership.get("all_branches", False))

    if auth.is_owner:
        auth.role_codes.add("owner")
        auth.role_names = ["Workspace Owner"]
    else:
        # Role maps are hidden from ordinary members by users.read / roles.read RLS.
        # Membership is already proven above, so resolve this member's keys server-side.
        role_links = await supabase_client.select(
            "membership_roles",
            params={
                "tenant_id": f"eq.{auth.tenant_id}",
                "membership_id": f"eq.{membership['id']}",
                "select": "role_id,roles(code,name)",
            },
            use_service_role=True,
        )
        role_ids = [r["role_id"] for r in role_links]
        for rl in role_links:
            role_obj = rl.get("roles")
            if isinstance(role_obj, dict):
                if role_obj.get("code"):
                    auth.role_codes.add(str(role_obj["code"]))
                if role_obj.get("name") and str(role_obj["name"]) not in auth.role_names:
                    auth.role_names.append(str(role_obj["name"]))
        if role_ids:
            in_list = ",".join(role_ids)
            rp_rows = await supabase_client.select(
                "role_permissions",
                params={
                    "tenant_id": f"eq.{auth.tenant_id}",
                    "role_id": f"in.({in_list})",
                    "select": "permissions(key)",
                },
                use_service_role=True,
            )
            for row in rp_rows:
                perm = row.get("permissions")
                if isinstance(perm, dict) and perm.get("key"):
                    auth.permissions.add(perm["key"])

    return auth


def require_permission(permission_key: str) -> Callable[..., Any]:
    async def _dependency(ctx: AuthContext = Depends(get_tenant_context)) -> AuthContext:
        if not ctx.has_permission(permission_key):
            raise DomainError(
                "PERMISSION_DENIED",
                f"Missing required permission: {permission_key}",
                status_code=403,
            )
        return ctx

    return _dependency
