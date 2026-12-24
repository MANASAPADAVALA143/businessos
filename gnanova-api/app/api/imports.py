from __future__ import annotations

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field

from app.core.csv_safety import build_safe_csv
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client

router = APIRouter(prefix="/imports", tags=["CSV Import & Safe Export"])


class LeadImportRow(BaseModel):
    company_name: str = ""
    contact_name: str = ""
    email: str = ""
    phone: str = ""
    estimated_value: float = 0
    address_line1: str | None = None
    city: str | None = None
    state_region: str | None = None
    postal_code: str | None = None
    notes: str | None = None


class LeadImportPreviewPayload(BaseModel):
    rows: list[LeadImportRow] = Field(min_length=1, max_length=500)


def preview_lead_duplicates(
    incoming: list[dict],
    existing_emails: set[str],
    existing_companies: set[str],
) -> dict:
    """Duplicate-aware lead preview — never silently drops invalid or duplicate rows."""
    valid_rows = []
    duplicate_rows = []
    invalid_rows = []
    seen_emails: set[str] = set()

    for idx, row in enumerate(incoming, start=1):
        company = str(row.get("company_name", "")).strip()
        contact = str(row.get("contact_name", "")).strip()
        email = str(row.get("email", "")).strip().lower()
        value = float(row.get("estimated_value", 0) or 0)

        if not contact or value < 0:
            invalid_rows.append({"row": idx, "reason": "Missing contact_name or negative estimated_value", "data": row})
            continue
        if (email and (email in existing_emails or email in seen_emails)) or (company and company.lower() in existing_companies):
            duplicate_rows.append({"row": idx, "reason": "Potential duplicate by email or company_name", "data": row})
            continue
        if email:
            seen_emails.add(email)
        valid_rows.append({"row": idx, "data": row})

    return {
        "total": len(incoming),
        "valid_count": len(valid_rows),
        "duplicate_count": len(duplicate_rows),
        "invalid_count": len(invalid_rows),
        "valid_rows": valid_rows,
        "duplicate_rows": duplicate_rows,
        "invalid_rows": invalid_rows,
    }


@router.post("/leads/preview")
async def preview_leads_import(
    payload: LeadImportPreviewPayload,
    ctx: AuthContext = Depends(require_permission("sales.write")),
) -> dict:
    existing = await supabase_client.select(
        "leads",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "email,company_name"},
        access_token=ctx.access_token,
    )
    existing_emails = {str(r["email"]).strip().lower() for r in existing if r.get("email")}
    existing_companies = {str(r["company_name"]).strip().lower() for r in existing if r.get("company_name")}
    return preview_lead_duplicates([r.model_dump() for r in payload.rows], existing_emails, existing_companies)


@router.post("/leads/commit")
async def commit_leads_import(
    payload: LeadImportPreviewPayload,
    ctx: AuthContext = Depends(require_permission("sales.write")),
) -> dict:
    existing = await supabase_client.select(
        "leads",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "email,company_name"},
        access_token=ctx.access_token,
    )
    existing_emails = {str(r["email"]).strip().lower() for r in existing if r.get("email")}
    existing_companies = {str(r["company_name"]).strip().lower() for r in existing if r.get("company_name")}
    preview = preview_lead_duplicates([r.model_dump() for r in payload.rows], existing_emails, existing_companies)
    created = []
    for item in preview["valid_rows"]:
        row = item["data"]
        addr = str(row.get("address_line1") or "").strip()
        city = str(row.get("city") or "").strip()
        state = str(row.get("state_region") or "").strip()
        pin = str(row.get("postal_code") or "").strip()
        note_parts = [str(row.get("notes") or "").strip()]
        if addr or city or state or pin:
            note_parts.append(f"[ADDR: {addr} | City: {city} | State: {state} | PIN: {pin}]")
        notes_val = " · ".join(p for p in note_parts if p) or None
        inserted = await supabase_client.insert(
            "leads",
            {
                "tenant_id": ctx.tenant_id,
                "company_name": str(row.get("company_name") or "").strip() or None,
                "contact_name": str(row.get("contact_name") or "").strip(),
                "email": str(row.get("email") or "").strip() or None,
                "phone": str(row.get("phone") or "").strip() or None,
                "estimated_value": float(row.get("estimated_value") or 0),
                "notes": notes_val,
                "owner_user_id": ctx.user_id,
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
                "status": "new",
            },
            access_token=ctx.access_token,
        )
        created.append(inserted)
    return {
        "created_count": len(created),
        "skipped_duplicates": preview["duplicate_count"],
        "skipped_invalid": preview["invalid_count"],
        "items": created,
    }


@router.get("/leads/export")
async def export_leads_csv(ctx: AuthContext = Depends(require_permission("sales.read"))) -> Response:
    rows = await supabase_client.select(
        "leads",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,company_name,contact_name,email,phone,status,estimated_value", "order": "created_at.desc"},
        access_token=ctx.access_token,
    )
    csv_text = build_safe_csv(
        ["id", "company_name", "contact_name", "email", "phone", "status", "estimated_value"],
        [[r.get(c, "") for c in ("id", "company_name", "contact_name", "email", "phone", "status", "estimated_value")] for r in rows],
    )
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="gnanova-leads.csv"'},
    )
