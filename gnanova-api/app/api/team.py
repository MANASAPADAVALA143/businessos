from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import DomainError
from app.core.security import AuthContext, get_authenticated_user, require_permission
from app.core.supabase_client import supabase_client
from app.services.email_service import send_invitation_email

router = APIRouter(prefix="/team", tags=["Multi-User Team & Invitations"])


def hash_invite_token(raw_token: str) -> str:
    """Always store SHA-256 hash of invitation tokens — never store plaintext."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


async def _get_workspace_name(ctx: AuthContext) -> str:
    try:
        rows = await supabase_client.select(
            "tenants",
            params={"id": f"eq.{ctx.tenant_id}", "select": "display_name,legal_name", "limit": "1"},
            access_token=ctx.access_token,
        )
        if rows:
            return rows[0].get("display_name") or rows[0].get("legal_name") or "Gnanova Workspace"
    except Exception:
        pass
    return "Gnanova Workspace"


async def _dispatch_invite_email(
    *,
    ctx: AuthContext,
    to_email: str,
    invite_url: str,
    expires_at: str,
) -> dict:
    settings = get_settings()
    if not settings.email_configured:
        return {
            "email_sent": False,
            "email_message_id": None,
            "email_error": None,
            "delivery_mode": "manual_share",
            "note": "Share this one-time link securely. Automated email delivery is not configured yet.",
        }

    workspace_name = await _get_workspace_name(ctx)
    result = await send_invitation_email(
        to_email=to_email,
        invite_url=invite_url,
        inviter_email=ctx.email,
        workspace_name=workspace_name,
        expires_at=expires_at,
    )
    if result.sent:
        return {
            "email_sent": True,
            "email_message_id": result.message_id,
            "email_error": None,
            "delivery_mode": "resend_sent",
            "note": f"Invitation email sent via Resend to {to_email}. You can also copy the backup link below.",
        }
    return {
        "email_sent": False,
        "email_message_id": None,
        "email_error": result.error,
        "delivery_mode": "resend_failed",
        "note": f"Invite saved, but email delivery failed: {result.error}. Share the one-time link manually.",
    }


class InviteMemberPayload(BaseModel):
    email: str = Field(min_length=5, max_length=180)
    role_ids: list[str] = Field(default_factory=list)
    all_branches: bool = True
    branch_ids: list[str] = Field(default_factory=list)
    expires_days: int = Field(default=7, ge=1, le=30)


class AcceptInvitePayload(BaseModel):
    token: str = Field(min_length=16, max_length=256)


class UpdateMemberStatusPayload(BaseModel):
    status: Literal["active", "suspended", "revoked"]


class UpdateMemberRolesPayload(BaseModel):
    role_ids: list[str] = Field(default_factory=list)


@router.get("/members")
async def list_members(ctx: AuthContext = Depends(require_permission("users.read"))) -> dict:
    members = await supabase_client.select(
        "memberships",
        params={
            "tenant_id": f"eq.{ctx.tenant_id}",
            "select": "id,user_id,is_owner,all_branches,status,created_at,user_profiles(id,full_name,email,is_active)",
            "order": "created_at.asc",
        },
        access_token=ctx.access_token,
    )
    role_links = await supabase_client.select(
        "membership_roles",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "membership_id,role_id,roles(id,code,name)"},
        access_token=ctx.access_token,
    )
    roles_by_membership: dict[str, list[dict]] = {}
    for rl in role_links:
        mid = rl.get("membership_id")
        role_obj = rl.get("roles")
        if mid and isinstance(role_obj, dict):
            roles_by_membership.setdefault(mid, []).append(role_obj)

    items = []
    for m in members:
        profile = m.get("user_profiles") if isinstance(m.get("user_profiles"), dict) else {}
        items.append(
            {
                "id": m["id"],
                "user_id": m["user_id"],
                "full_name": profile.get("full_name") or profile.get("email", "Member"),
                "email": profile.get("email") or "",
                "is_owner": bool(m.get("is_owner")),
                "all_branches": bool(m.get("all_branches")),
                "status": m.get("status", "active"),
                "roles": roles_by_membership.get(m["id"], []),
                "created_at": m.get("created_at"),
            }
        )
    return {"items": items, "count": len(items)}


@router.get("/roles")
async def list_roles(ctx: AuthContext = Depends(require_permission("roles.read"))) -> dict:
    roles = await supabase_client.select(
        "roles",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,code,name,description,is_system,status", "order": "name.asc"},
        access_token=ctx.access_token,
    )
    return {"items": roles, "count": len(roles)}


@router.get("/invitations")
async def list_invitations(ctx: AuthContext = Depends(require_permission("users.read"))) -> dict:
    rows = await supabase_client.select(
        "user_invitations",
        params={
            "tenant_id": f"eq.{ctx.tenant_id}",
            "select": "id,email,role_ids,all_branches,status,expires_at,accepted_at,created_at",
            "order": "created_at.desc",
        },
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/invitations", status_code=201)
async def create_invitation(
    payload: InviteMemberPayload,
    ctx: AuthContext = Depends(require_permission("users.manage")),
) -> dict:
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise DomainError("INVALID_EMAIL", "Please provide a valid work email address.", status_code=400)

    raw_token = secrets.token_urlsafe(32)
    token_hash = hash_invite_token(raw_token)
    expires_at = (datetime.now(timezone.utc) + timedelta(days=payload.expires_days)).isoformat()

    inv = await supabase_client.insert(
        "user_invitations",
        {
            "tenant_id": ctx.tenant_id,
            "email": email,
            "role_ids": payload.role_ids,
            "branch_ids": payload.branch_ids,
            "all_branches": payload.all_branches,
            "token_hash": token_hash,
            "invited_by": ctx.user_id,
            "status": "pending",
            "expires_at": expires_at,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(
        ctx,
        action="USER_INVITED",
        entity_type="user_invitations",
        entity_id=inv["id"],
        after_state={"email": email, "role_count": len(payload.role_ids), "expires_at": expires_at},
    )
    settings = get_settings()
    invite_url = f"{settings.frontend_base_url.rstrip('/')}/invite?token={raw_token}"
    delivery = await _dispatch_invite_email(ctx=ctx, to_email=email, invite_url=invite_url, expires_at=expires_at)
    return {
        "invitation": {
            "id": inv["id"],
            "email": email,
            "status": inv["status"],
            "expires_at": expires_at,
        },
        "invite_url": invite_url,
        **delivery,
    }


@router.post("/invitations/{invitation_id}/resend")
async def resend_invitation(
    invitation_id: str,
    ctx: AuthContext = Depends(require_permission("users.manage")),
) -> dict:
    rows = await supabase_client.select(
        "user_invitations",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{invitation_id}", "status": "eq.pending", "select": "id,email,status", "limit": "1"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Pending invitation not found.", status_code=404)

    email = rows[0]["email"]
    raw_token = secrets.token_urlsafe(32)
    token_hash = hash_invite_token(raw_token)
    expires_at = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()

    await supabase_client.update(
        "user_invitations",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{invitation_id}", "status": "eq.pending"},
        {"token_hash": token_hash, "expires_at": expires_at},
        access_token=ctx.access_token,
    )
    await write_audit_log(
        ctx,
        action="INVITATION_RESENT",
        entity_type="user_invitations",
        entity_id=invitation_id,
        after_state={"email": email, "expires_at": expires_at},
    )

    settings = get_settings()
    invite_url = f"{settings.frontend_base_url.rstrip('/')}/invite?token={raw_token}"
    delivery = await _dispatch_invite_email(ctx=ctx, to_email=email, invite_url=invite_url, expires_at=expires_at)
    return {
        "invitation": {
            "id": invitation_id,
            "email": email,
            "status": "pending",
            "expires_at": expires_at,
        },
        "invite_url": invite_url,
        **delivery,
    }


@router.delete("/invitations/{invitation_id}")
async def revoke_invitation(
    invitation_id: str,
    ctx: AuthContext = Depends(require_permission("users.manage")),
) -> dict:
    rows = await supabase_client.update(
        "user_invitations",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{invitation_id}", "status": "eq.pending"},
        {"status": "revoked"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Pending invitation not found.", status_code=404)
    await write_audit_log(ctx, action="INVITATION_REVOKED", entity_type="user_invitations", entity_id=invitation_id)
    return {"revoked": True, "id": invitation_id}


@router.post("/invitations/accept")
async def accept_invitation(
    payload: AcceptInvitePayload,
    auth: AuthContext = Depends(get_authenticated_user),
) -> dict:
    """
    Allows a signed-in Supabase user to redeem a one-time invitation token.
    Enforces hash match, expiry, pending status, and email equality.
    """
    token_hash = hash_invite_token(payload.token.strip())
    rows = await supabase_client.select(
        "user_invitations",
        params={"token_hash": f"eq.{token_hash}", "select": "*", "limit": "1"},
        use_service_role=True,
    )
    if not rows:
        raise DomainError("INVALID_INVITE", "Invitation link is invalid or already used.", status_code=404)

    inv = rows[0]
    if inv.get("status") != "pending":
        raise DomainError("INVITE_NOT_PENDING", f"Invitation is already {inv.get('status')}.", status_code=409)
    expires_at = datetime.fromisoformat(str(inv["expires_at"]).replace("Z", "+00:00"))
    if expires_at < datetime.now(timezone.utc):
        raise DomainError("INVITE_EXPIRED", "This invitation link has expired.", status_code=410)
    if str(inv.get("email", "")).strip().lower() != auth.email.strip().lower():
        raise DomainError(
            "INVITE_EMAIL_MISMATCH",
            f"Sign in with the invited email address ({inv.get('email')}) to accept this invitation.",
            status_code=403,
        )

    tenant_id = inv["tenant_id"]

    # Ensure user_profiles row exists
    existing_profiles = await supabase_client.select(
        "user_profiles",
        params={"id": f"eq.{auth.user_id}", "select": "id", "limit": "1"},
        use_service_role=True,
    )
    if not existing_profiles:
        await supabase_client.insert(
            "user_profiles",
            {"id": auth.user_id, "full_name": auth.email.split("@")[0].replace(".", " ").title(), "email": auth.email},
            use_service_role=True,
        )

    existing_mem = await supabase_client.select(
        "memberships",
        params={"tenant_id": f"eq.{tenant_id}", "user_id": f"eq.{auth.user_id}", "select": "id,status", "limit": "1"},
        use_service_role=True,
    )
    if existing_mem:
        membership = existing_mem[0]
        await supabase_client.update(
            "memberships",
            {"id": f"eq.{membership['id']}"},
            {"status": "active", "joined_at": datetime.now(timezone.utc).isoformat()},
            use_service_role=True,
        )
    else:
        membership = await supabase_client.insert(
            "memberships",
            {
                "tenant_id": tenant_id,
                "user_id": auth.user_id,
                "all_branches": bool(inv.get("all_branches", True)),
                "is_owner": False,
                "status": "active",
                "joined_at": datetime.now(timezone.utc).isoformat(),
                "created_by": inv["invited_by"],
                "updated_by": auth.user_id,
            },
            use_service_role=True,
        )

    for role_id in inv.get("role_ids") or []:
        try:
            await supabase_client.insert(
                "membership_roles",
                {"tenant_id": tenant_id, "membership_id": membership["id"], "role_id": role_id, "created_by": inv["invited_by"]},
                use_service_role=True,
            )
        except Exception:
            pass

    await supabase_client.update(
        "user_invitations",
        {"id": f"eq.{inv['id']}"},
        {"status": "accepted", "accepted_at": datetime.now(timezone.utc).isoformat(), "accepted_by": auth.user_id},
        use_service_role=True,
    )

    auth.tenant_id = tenant_id
    await write_audit_log(auth, action="INVITATION_ACCEPTED", entity_type="memberships", entity_id=membership["id"])
    return {"accepted": True, "tenant_id": tenant_id, "membership_id": membership["id"]}


@router.patch("/members/{membership_id}/status")
async def update_member_status(
    membership_id: str,
    payload: UpdateMemberStatusPayload,
    ctx: AuthContext = Depends(require_permission("users.manage")),
) -> dict:
    rows = await supabase_client.select(
        "memberships",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{membership_id}", "select": "id,user_id,is_owner,status"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Member not found in active tenant.", status_code=404)
    target = rows[0]
    if target.get("is_owner") and target.get("user_id") == ctx.user_id and payload.status != "active":
        raise DomainError("CANNOT_SUSPEND_SELF_OWNER", "Workspace owner cannot suspend or revoke their own membership.", status_code=409)

    updated = await supabase_client.update(
        "memberships",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{membership_id}"},
        {
            "status": payload.status,
            "revoked_at": datetime.now(timezone.utc).isoformat() if payload.status == "revoked" else None,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(
        ctx,
        action="MEMBER_STATUS_CHANGED",
        entity_type="memberships",
        entity_id=membership_id,
        before_state={"status": target["status"]},
        after_state={"status": payload.status},
    )
    return updated[0]


@router.patch("/members/{membership_id}/roles")
async def update_member_roles(
    membership_id: str,
    payload: UpdateMemberRolesPayload,
    ctx: AuthContext = Depends(require_permission("users.manage")),
) -> dict:
    rows = await supabase_client.select(
        "memberships",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{membership_id}", "select": "id,user_id,is_owner,status"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Member not found in active tenant.", status_code=404)
    if rows[0].get("is_owner"):
        raise DomainError("OWNER_ROLE_LOCKED", "Owner membership roles are managed by ownership, not role reassignment.", status_code=409)

    existing = await supabase_client.select(
        "membership_roles",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "membership_id": f"eq.{membership_id}", "select": "id,role_id"},
        access_token=ctx.access_token,
    )
    wanted = set(payload.role_ids)
    have = {row["role_id"] for row in existing}
    for row in existing:
        if row["role_id"] not in wanted:
            await supabase_client.delete(
                "membership_roles",
                {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{row['id']}"},
                access_token=ctx.access_token,
            )
    for role_id in wanted - have:
        await supabase_client.insert(
            "membership_roles",
            {"tenant_id": ctx.tenant_id, "membership_id": membership_id, "role_id": role_id, "created_by": ctx.user_id},
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="MEMBER_ROLES_UPDATED", entity_type="memberships", entity_id=membership_id, after_state={"role_ids": payload.role_ids})
    return {"membership_id": membership_id, "role_ids": payload.role_ids}


@router.get("/permissions-matrix")
async def permissions_matrix(ctx: AuthContext = Depends(require_permission("roles.read"))) -> dict:
    roles = await supabase_client.select(
        "roles",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,code,name", "order": "name.asc"},
        access_token=ctx.access_token,
    )
    links = await supabase_client.select(
        "role_permissions",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "role_id,permissions(key,module)"},
        access_token=ctx.access_token,
    )
    by_role: dict[str, list[str]] = {r["id"]: [] for r in roles}
    for link in links:
        perm = link.get("permissions")
        if isinstance(perm, dict) and perm.get("key"):
            by_role.setdefault(link["role_id"], []).append(perm["key"])
    return {
        "roles": [
            {"id": r["id"], "code": r["code"], "name": r["name"], "permissions": sorted(by_role.get(r["id"], []))}
            for r in roles
        ]
    }
