from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.errors import DomainError
from app.core.invariants import enforce_maker_checker, validate_balanced_journal
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client
from app.services.approval_workflow import apply_source_decision, close_related_approval, open_approval
from app.services.document_extractor import extract_document_fields, review_extraction_job

router = APIRouter(tags=["Finance, HR, Approvals, Documents, AI & Admin"])


# ---------------------------------------------------------------------------
# Finance (Double-Entry Validation)
# ---------------------------------------------------------------------------
@router.get("/finance/accounts")
async def list_coa(ctx: AuthContext = Depends(require_permission("finance.read"))) -> dict:
    rows = await supabase_client.select(
        "chart_of_accounts",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "code.asc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/finance/journals")
async def list_journals(ctx: AuthContext = Depends(require_permission("finance.journals.read"))) -> dict:
    rows = await supabase_client.select(
        "journal_entries",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*,journal_lines(*)", "order": "posting_date.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/finance/journals/{journal_id}/submit")
async def submit_journal(
    journal_id: str,
    ctx: AuthContext = Depends(require_permission("finance.journals.write")),
) -> dict:
    rows = await supabase_client.select(
        "journal_entries",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{journal_id}", "select": "id,status"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Journal entry not found.", status_code=404)
    if rows[0].get("status") != "draft":
        raise DomainError("INVALID_STATE", "Only draft journals can be submitted.", status_code=409)
    updated = await supabase_client.update(
        "journal_entries",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{journal_id}"},
        {"status": "submitted", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="JOURNAL_SUBMITTED", entity_type="journal_entries", entity_id=journal_id)
    await open_approval(ctx, "journal_entry", journal_id, "Journal submitted for approval")
    return updated[0]


@router.post("/finance/journals/{journal_id}/approve")
async def approve_journal(
    journal_id: str,
    ctx: AuthContext = Depends(require_permission("finance.journals.post")),
) -> dict:
    rows = await supabase_client.select(
        "journal_entries",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{journal_id}", "select": "id,status,created_by"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Journal entry not found.", status_code=404)
    je = rows[0]
    if je.get("status") not in {"draft", "submitted"}:
        raise DomainError("INVALID_STATE", "Only draft or submitted journals can be approved.", status_code=409)
    try:
        enforce_maker_checker(je.get("created_by") or "", ctx.user_id, not ctx.is_owner)
    except ValueError as exc:
        raise DomainError("MAKER_CHECKER_BLOCKED", str(exc), status_code=403)
    updated = await supabase_client.update(
        "journal_entries",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{journal_id}"},
        {
            "status": "approved",
            "approved_by": ctx.user_id,
            "approved_at": datetime.now(timezone.utc).isoformat(),
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await close_related_approval(ctx, "journal_entry", journal_id, "approved")
    await write_audit_log(ctx, action="JOURNAL_APPROVED", entity_type="journal_entries", entity_id=journal_id)
    return updated[0]


@router.get("/finance/cash-balances")
async def cash_balances(ctx: AuthContext = Depends(require_permission("finance.read"))) -> dict:
    accounts = await supabase_client.select(
        "chart_of_accounts",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,code,name,account_type"},
        access_token=ctx.access_token,
    )
    cash_accounts = [a for a in accounts if str(a.get("code", "")).startswith("11") or "cash" in str(a.get("name", "")).lower() or "bank" in str(a.get("name", "")).lower()]
    journals = await supabase_client.select(
        "journal_entries",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "status": "eq.posted", "select": "id,journal_lines(account_id,debit,credit)"},
        access_token=ctx.access_token,
    )
    totals: dict[str, float] = {a["id"]: 0.0 for a in cash_accounts}
    for journal in journals:
        for line in journal.get("journal_lines") or []:
            aid = line.get("account_id")
            if aid in totals:
                totals[aid] += float(line.get("debit") or 0) - float(line.get("credit") or 0)
    items = [
        {
            "id": a["id"],
            "code": a.get("code"),
            "name": a.get("name"),
            "account_type": a.get("account_type"),
            "balance": round(totals.get(a["id"], 0.0), 2),
        }
        for a in cash_accounts
    ]
    return {"items": items, "count": len(items)}


@router.post("/finance/journals/{journal_id}/post")
async def post_journal(
    journal_id: str,
    ctx: AuthContext = Depends(require_permission("finance.journals.post")),
) -> dict:
    rows = await supabase_client.select(
        "journal_entries",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{journal_id}", "select": "*,journal_lines(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Journal entry not found.", status_code=404)
    je = rows[0]
    if je.get("status") != "approved":
        raise DomainError("INVALID_STATE", "Only approved journals can be posted.", status_code=409)
    try:
        total_dr, total_cr = validate_balanced_journal(je.get("journal_lines", []))
    except ValueError as exc:
        raise DomainError("UNBALANCED_JOURNAL", str(exc), status_code=422)

    updated = await supabase_client.update(
        "journal_entries",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{journal_id}"},
        {
            "status": "posted",
            "total_debit": str(total_dr),
            "total_credit": str(total_cr),
            "posted_by": ctx.user_id,
            "posted_at": datetime.now(timezone.utc).isoformat(),
        },
        access_token=ctx.access_token,
    )
    return updated[0]


@router.post("/finance/journals/{journal_id}/reverse", status_code=201)
async def reverse_journal(
    journal_id: str,
    ctx: AuthContext = Depends(require_permission("finance.journals.post")),
) -> dict:
    """
    Creates a linked compensating reversal journal entry instead of modifying
    or deleting a posted journal. Swaps debit and credit on every line.
    """
    rows = await supabase_client.select(
        "journal_entries",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{journal_id}", "select": "*,journal_lines(*)"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Journal entry not found.", status_code=404)
    orig = rows[0]
    if orig.get("status") != "posted":
        raise DomainError("INVALID_STATE", "Only posted journals can be reversed.", status_code=409)

    reversal = await supabase_client.insert(
        "journal_entries",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": orig.get("branch_id"),
            "period_id": orig["period_id"],
            "journal_number": f"REV-{orig['journal_number']}",
            "posting_date": datetime.now(timezone.utc).date().isoformat(),
            "entry_kind": "reversal",
            "source_type": "journal_reversal",
            "source_id": orig["id"],
            "reverses_journal_id": orig["id"],
            "currency_code": orig.get("currency_code", "INR"),
            "description": f"Reversal of {orig['journal_number']}",
            "total_debit": orig["total_credit"],
            "total_credit": orig["total_debit"],
            "status": "draft",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for line in orig.get("journal_lines", []):
        await supabase_client.insert(
            "journal_lines",
            {
                "tenant_id": ctx.tenant_id,
                "journal_entry_id": reversal["id"],
                "line_no": line["line_no"],
                "account_id": line["account_id"],
                "cost_centre_id": line.get("cost_centre_id"),
                "party_type": line.get("party_type"),
                "party_id": line.get("party_id"),
                "description": f"Reversal: {line.get('description') or ''}".strip(),
                "debit": line["credit"],
                "credit": line["debit"],
                "currency_code": line.get("currency_code", "INR"),
                "fx_rate": line.get("fx_rate", "1"),
            },
            access_token=ctx.access_token,
        )
    posted_rev = await supabase_client.update(
        "journal_entries",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{reversal['id']}"},
        {"status": "posted", "posted_by": ctx.user_id, "posted_at": datetime.now(timezone.utc).isoformat()},
        access_token=ctx.access_token,
    )
    await supabase_client.update(
        "journal_entries",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{journal_id}"},
        {"status": "reversed", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="JOURNAL_REVERSED", entity_type="journal_entries", entity_id=journal_id, after_state={"reversal_id": reversal["id"]})
    return {"original_journal_id": journal_id, "reversal_journal": posted_rev[0]}


@router.get("/finance/ar")
async def list_ar(ctx: AuthContext = Depends(require_permission("finance.ar.read"))) -> dict:
    rows = await supabase_client.select(
        "accounts_receivable",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "due_date.asc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/finance/ap")
async def list_ap(ctx: AuthContext = Depends(require_permission("finance.ap.read"))) -> dict:
    rows = await supabase_client.select(
        "accounts_payable",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "due_date.asc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


# ---------------------------------------------------------------------------
# HR (Non-salary directory strictly separated from compensation!)
# ---------------------------------------------------------------------------
@router.get("/hr/employees")
async def list_employees(ctx: AuthContext = Depends(require_permission("hr.employees.read"))) -> dict:
    rows = await supabase_client.select(
        "employees",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "employee_code.asc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/hr/compensation")
async def list_compensation(ctx: AuthContext = Depends(require_permission("hr.compensation.read"))) -> dict:
    """Strictly requires hr.compensation.read — denied to standard HR directory readers."""
    rows = await supabase_client.select(
        "employee_compensation",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/hr/leave-requests")
async def list_leave_requests(ctx: AuthContext = Depends(require_permission("hr.leave.read"))) -> dict:
    rows = await supabase_client.select(
        "leave_requests",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


# ---------------------------------------------------------------------------
# Approvals (Maker-Checker enforced!)
# ---------------------------------------------------------------------------
class ApprovalDecisionPayload(BaseModel):
    decision: Literal["approved", "rejected", "returned"]
    comment: str = Field(default="", max_length=500)


@router.get("/approvals")
async def list_approvals(ctx: AuthContext = Depends(require_permission("workflows.read"))) -> dict:
    rows = await supabase_client.select(
        "approval_requests",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/approvals/{approval_id}/decide")
async def decide_approval(
    approval_id: str,
    payload: ApprovalDecisionPayload,
    ctx: AuthContext = Depends(require_permission("workflows.act")),
) -> dict:
    rows = await supabase_client.select(
        "approval_requests",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{approval_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Approval request not found.", status_code=404)
    req = rows[0]
    if req.get("decision") != "pending":
        raise DomainError("INVALID_STATE", "Approval request has already been decided.", status_code=409)
    try:
        enforce_maker_checker(
            req["requester_user_id"],
            ctx.user_id,
            bool(req.get("requires_maker_checker", True)),
        )
    except ValueError as exc:
        raise DomainError("MAKER_CHECKER_BLOCKED", str(exc), status_code=403)

    updated = await supabase_client.update(
        "approval_requests",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{approval_id}"},
        {
            "decision": payload.decision,
            "decided_by_user_id": ctx.user_id,
            "decision_comment": payload.comment,
            "decided_at": datetime.now(timezone.utc).isoformat(),
        },
        access_token=ctx.access_token,
    )
    await apply_source_decision(ctx, req, payload.decision, payload.comment)
    return updated[0]


class DelegateApprovalPayload(BaseModel):
    delegate_to_user_id: str
    comment: str = Field(default="", max_length=300)


class UpsertWorkflowPayload(BaseModel):
    workflow_key: str = Field(min_length=2, max_length=80)
    name: str = Field(min_length=2, max_length=120)
    entity_type: str = Field(min_length=2, max_length=60)
    requires_maker_checker: bool = True
    threshold_amount: float = Field(default=0, ge=0)
    approver_role: str = Field(default="approver", max_length=60)
    escalation_hours: int = Field(default=24, ge=1, le=720)


@router.get("/workflows")
async def list_workflow_definitions(ctx: AuthContext = Depends(require_permission("workflows.read"))) -> dict:
    rows = await supabase_client.select(
        "workflow_definitions",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "name.asc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/workflows", status_code=201)
async def create_workflow_definition(
    payload: UpsertWorkflowPayload,
    ctx: AuthContext = Depends(require_permission("workflows.act")),
) -> dict:
    rules = {
        "threshold_amount": payload.threshold_amount,
        "approver_role": payload.approver_role,
        "escalation_hours": payload.escalation_hours,
    }
    row = await supabase_client.insert(
        "workflow_definitions",
        {
            "tenant_id": ctx.tenant_id,
            "workflow_key": payload.workflow_key.strip().lower().replace(" ", "_"),
            "name": payload.name.strip(),
            "entity_type": payload.entity_type.strip(),
            "version_number": 1,
            "requires_maker_checker": payload.requires_maker_checker,
            "rules_config": rules,
            "status": "active",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="WORKFLOW_DEFINITION_CREATED", entity_type="workflow_definitions", entity_id=row["id"], after_state=rules)
    return row


@router.post("/approvals/{approval_id}/delegate")
async def delegate_approval(
    approval_id: str,
    payload: DelegateApprovalPayload,
    ctx: AuthContext = Depends(require_permission("workflows.act")),
) -> dict:
    rows = await supabase_client.select(
        "approval_requests",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{approval_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Approval request not found.", status_code=404)
    req = rows[0]
    if req.get("decision") != "pending":
        raise DomainError("INVALID_STATE", "Only pending approvals can be delegated.", status_code=409)
    if payload.delegate_to_user_id == req.get("requester_user_id"):
        raise DomainError("MAKER_CHECKER_BLOCKED", "Cannot delegate approval back to the original requester.", status_code=403)
    updated = await supabase_client.update(
        "approval_requests",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{approval_id}"},
        {
            "assigned_approver_id": payload.delegate_to_user_id,
            "delegated_from_user_id": ctx.user_id,
            "decision_comment": payload.comment or "Delegated for review",
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="APPROVAL_DELEGATED", entity_type="approval_requests", entity_id=approval_id, after_state={"delegate_to": payload.delegate_to_user_id})
    return updated[0]


# ---------------------------------------------------------------------------
# Private Documents (Short-lived signed URLs ONLY)
# ---------------------------------------------------------------------------
class SignedUrlRequest(BaseModel):
    bucket_name: Literal["business-documents", "employee-documents", "customer-attachments", "transaction-documents"]
    storage_key: str = Field(min_length=5, max_length=512)
    expires_in: int = Field(default=120, ge=30, le=600)


@router.post("/documents/signed-url")
async def get_signed_url(
    payload: SignedUrlRequest,
    ctx: AuthContext = Depends(require_permission("documents.read")),
) -> dict:
    # Enforce tenant prefix isolation before asking Storage to sign
    if not payload.storage_key.startswith(f"{ctx.tenant_id}/"):
        raise DomainError("CROSS_TENANT_STORAGE_BLOCKED", "Storage key does not belong to active tenant.", status_code=403)
    if payload.bucket_name == "employee-documents" and not ctx.has_permission("hr.documents.read"):
        raise DomainError("PERMISSION_DENIED", "Missing hr.documents.read for employee-documents bucket.", status_code=403)
    return await supabase_client.create_signed_url(
        payload.bucket_name,
        payload.storage_key,
        payload.expires_in,
        access_token=ctx.access_token,
    )


class ExtractDocumentPayload(BaseModel):
    inline_text: str | None = Field(default=None, max_length=20000)


class ReviewExtractionPayload(BaseModel):
    decision: Literal["approved", "rejected", "corrected"]
    edits_json: dict[str, Any] = Field(default_factory=dict)


@router.get("/documents/extraction-queue")
async def list_extraction_queue(ctx: AuthContext = Depends(require_permission("documents.read"))) -> dict:
    jobs = await supabase_client.select(
        "document_extraction_jobs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    docs = await supabase_client.select(
        "documents",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,title,document_type,classification", "limit": "500"},
        access_token=ctx.access_token,
    )
    dmap = {d["id"]: d for d in docs}
    items = [
        {
            **j,
            "document_title": (dmap.get(j.get("document_id") or "") or {}).get("title", ""),
            "document_type": (dmap.get(j.get("document_id") or "") or {}).get("document_type", ""),
        }
        for j in jobs
    ]
    return {"items": items, "count": len(items)}


@router.post("/documents/{document_id}/extract", status_code=201)
async def extract_document(
    document_id: str,
    payload: ExtractDocumentPayload | None = None,
    ctx: AuthContext = Depends(require_permission("documents.write")),
) -> dict:
    return await extract_document_fields(
        ctx=ctx,
        document_id=document_id,
        inline_text=payload.inline_text if payload else None,
    )


@router.post("/documents/extractions/{job_id}/review")
async def review_document_extraction(
    job_id: str,
    payload: ReviewExtractionPayload,
    ctx: AuthContext = Depends(require_permission("documents.write")),
) -> dict:
    return await review_extraction_job(
        ctx=ctx,
        job_id=job_id,
        decision=payload.decision,
        edits_json=payload.edits_json,
    )


# ---------------------------------------------------------------------------
# Admin & Audit (AI Agents moved to dedicated app/api/agents.py router)
# ---------------------------------------------------------------------------
@router.get("/admin/audit-logs")
async def list_audit_logs(ctx: AuthContext = Depends(require_permission("audit.read"))) -> dict:
    rows = await supabase_client.select(
        "audit_logs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc", "limit": "100"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.get("/admin/branches")
async def list_branches(ctx: AuthContext = Depends(require_permission("tenant.org.read"))) -> dict:
    rows = await supabase_client.select(
        "branches",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "code.asc"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


class UpdateTenantPayload(BaseModel):
    display_name: str | None = Field(default=None, min_length=2, max_length=120)
    legal_name: str | None = Field(default=None, min_length=2, max_length=160)
    timezone: str | None = Field(default=None, max_length=60)
    contact_email: str | None = None
    contact_phone: str | None = None


class CreateBranchPayload(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=120)
    is_headquarters: bool = False


class CreateWarehousePayload(BaseModel):
    branch_id: str
    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=120)
    warehouse_type: Literal["main", "transit", "quarantine", "scrap", "virtual"] = "main"


@router.patch("/admin/tenant")
async def update_tenant(
    payload: UpdateTenantPayload,
    ctx: AuthContext = Depends(require_permission("tenant.settings.manage")),
) -> dict:
    data = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not data:
        raise DomainError("EMPTY_UPDATE", "No tenant fields provided.", status_code=400)
    data["updated_by"] = ctx.user_id
    updated = await supabase_client.update(
        "tenants",
        {"id": f"eq.{ctx.tenant_id}"},
        data,
        access_token=ctx.access_token,
    )
    if not updated:
        raise DomainError("NOT_FOUND", "Tenant not found.", status_code=404)
    await write_audit_log(ctx, action="TENANT_UPDATED", entity_type="tenants", entity_id=ctx.tenant_id or "", after_state=data)
    return updated[0]


@router.post("/admin/branches", status_code=201)
async def create_branch(
    payload: CreateBranchPayload,
    ctx: AuthContext = Depends(require_permission("tenant.org.manage")),
) -> dict:
    row = await supabase_client.insert(
        "branches",
        {
            "tenant_id": ctx.tenant_id,
            "code": payload.code.strip().upper(),
            "name": payload.name.strip(),
            "is_headquarters": payload.is_headquarters,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="BRANCH_CREATED", entity_type="branches", entity_id=row["id"], after_state={"code": row.get("code")})
    return row


@router.post("/admin/warehouses", status_code=201)
async def create_warehouse(
    payload: CreateWarehousePayload,
    ctx: AuthContext = Depends(require_permission("warehouses.manage")),
) -> dict:
    row = await supabase_client.insert(
        "warehouses",
        {
            "tenant_id": ctx.tenant_id,
            "branch_id": payload.branch_id,
            "code": payload.code.strip().upper(),
            "name": payload.name.strip(),
            "warehouse_type": payload.warehouse_type,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="WAREHOUSE_CREATED", entity_type="warehouses", entity_id=row["id"], after_state={"code": row.get("code")})
    return row
