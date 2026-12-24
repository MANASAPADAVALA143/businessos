from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Literal
from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field

from app.core.audit import emit_outbox_event, write_audit_log
from app.core.errors import DomainError
from app.core.idempotency import check_idempotency, store_idempotency
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client
from app.services.agent_tools import payroll_period_bounds, validate_payroll_rows
from app.services.approval_workflow import close_related_approval
from app.services.leave_ledger import apply_leave_decision

router = APIRouter(prefix="/hr", tags=["HR-to-Finance"])


class CreateEmployeePayload(BaseModel):
    employee_code: str = Field(min_length=2, max_length=40)
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    work_email: str | None = None
    work_phone: str | None = None
    designation: str = Field(min_length=2, max_length=100)
    department_id: str | None = None
    branch_id: str | None = None
    manager_id: str | None = None
    joining_date: date
    employment_type: Literal["full_time", "part_time", "contract", "intern"] = "full_time"


class LeaveDecisionPayload(BaseModel):
    decision: Literal["approved", "rejected"]
    rejection_reason: str | None = None


class PayrollRowInput(BaseModel):
    employee_code: str
    gross_amount: Decimal
    deductions_amount: Decimal = Decimal("0")


class PayrollValidatePayload(BaseModel):
    period_label: str = Field(min_length=3, max_length=40)
    rows: list[PayrollRowInput] = Field(min_length=1)
    variance_threshold_pct: Decimal = Field(default=Decimal("25"), ge=1, le=200)


@router.post("/employees", status_code=201)
async def create_employee(
    payload: CreateEmployeePayload,
    ctx: AuthContext = Depends(require_permission("hr.employees.manage")),
) -> dict:
    """Creates non-salary directory record. Compensation lives strictly in employee_compensation."""
    emp = await supabase_client.insert(
        "employees",
        {
            "tenant_id": ctx.tenant_id,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
            **payload.model_dump(mode="json"),
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="EMPLOYEE_CREATED", entity_type="employees", entity_id=emp["id"], after_state={"employee_code": payload.employee_code, "designation": payload.designation})
    return emp


@router.post("/leave-requests/{leave_id}/decide")
async def decide_leave_request(
    leave_id: str,
    payload: LeaveDecisionPayload,
    ctx: AuthContext = Depends(require_permission("hr.leave.manage")),
) -> dict:
    rows = await supabase_client.select(
        "leave_requests",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{leave_id}", "select": "*"},
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Leave request not found.", status_code=404)
    lr = rows[0]
    if lr.get("status") not in {"draft", "submitted"}:
        raise DomainError("INVALID_STATE", f"Leave request already decided ({lr.get('status')}).", status_code=409)
    if payload.decision == "rejected" and not (payload.rejection_reason or "").strip():
        raise DomainError("REASON_REQUIRED", "rejection_reason is required when rejecting leave.", status_code=400)

    updated = await supabase_client.update(
        "leave_requests",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{leave_id}"},
        {
            "status": payload.decision,
            "rejection_reason": payload.rejection_reason,
            "approver_user_id": ctx.user_id,
            "decided_at": datetime.now(timezone.utc).isoformat(),
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await apply_leave_decision(
        tenant_id=ctx.tenant_id or "",
        employee_id=lr["employee_id"],
        leave_type_id=lr["leave_type_id"],
        start_date=date.fromisoformat(str(lr["start_date"])[:10]),
        days=Decimal(str(lr.get("days_count") or 0)),
        decision=payload.decision,
        access_token=ctx.access_token,
    )
    await close_related_approval(ctx, "leave_request", leave_id, payload.decision, payload.rejection_reason or "")
    await write_audit_log(ctx, action=f"LEAVE_{payload.decision.upper()}", entity_type="leave_requests", entity_id=leave_id, after_state={"status": payload.decision})
    await emit_outbox_event(ctx, event_type=f"hr.leave.{payload.decision}", aggregate_type="leave_requests", aggregate_id=leave_id, payload={"employee_id": lr["employee_id"]})
    return updated[0]


@router.post("/payroll/validate")
async def validate_payroll(
    payload: PayrollValidatePayload,
    ctx: AuthContext = Depends(require_permission("hr.payroll.review")),
) -> dict:
    """
    Validates payroll rows against the tenant's live employee master directory,
    flags exceptions, computes department cost summary, and produces a BALANCED
    Finance Journal Draft. NO salary disbursement or statutory filing occurs.
    """
    emps = await supabase_client.select(
        "employees",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,employee_code,status,department_id"},
        access_token=ctx.access_token,
    )
    depts = await supabase_client.select(
        "departments",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,name"},
        access_token=ctx.access_token,
    )
    dept_map = {d["id"]: d["name"] for d in depts}
    emp_master: dict[str, dict[str, Any]] = {
        e["employee_code"]: {
            "id": e["id"],
            "status": e["status"],
            "department": dept_map.get(e.get("department_id"), "Unassigned"),
        }
        for e in emps
    }

    report = validate_payroll_rows(
        [r.model_dump() for r in payload.rows],
        emp_master,
        variance_threshold_pct=payload.variance_threshold_pct,
    )
    await write_audit_log(
        ctx,
        action="PAYROLL_VALIDATION_RUN",
        entity_type="payroll_import_batches",
        metadata={"period_label": payload.period_label, "row_count": report["row_count"], "exception_count": report["exception_count"]},
    )
    return {"period_label": payload.period_label, **report}


@router.post("/payroll/import")
async def import_payroll_register(
    payload: PayrollValidatePayload,
    ctx: AuthContext = Depends(require_permission("hr.payroll.manage")),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict:
    """Persist a payroll CSV/JSON batch, then run the same validation used by /payroll/validate."""
    operation = f"hr.payroll.import:{payload.period_label.strip()}"
    cached = await check_idempotency(ctx, operation, idempotency_key)
    if cached is not None:
        return cached
    result = await validate_payroll(payload, ctx)
    period_start, period_end = payroll_period_bounds(payload.period_label)
    batch = await supabase_client.insert(
        "payroll_import_batches",
        {
            "tenant_id": ctx.tenant_id,
            "period_label": payload.period_label,
            "period_start": period_start,
            "period_end": period_end,
            "total_gross": str(result.get("summary", {}).get("total_gross") or result.get("total_gross") or 0),
            "total_deductions": str(result.get("summary", {}).get("total_deductions") or result.get("total_deductions") or 0),
            "total_net": str(result.get("summary", {}).get("total_net") or result.get("total_net") or 0),
            "row_count": result.get("row_count") or len(payload.rows),
            "error_count": result.get("exception_count") or 0,
            "status": "needs_review" if (result.get("exception_count") or 0) else "validated",
            "imported_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for idx, row in enumerate(payload.rows, start=1):
        await supabase_client.insert(
            "payroll_import_rows",
            {
                "tenant_id": ctx.tenant_id,
                "batch_id": batch["id"],
                "row_number": idx,
                "raw_employee_code": row.employee_code,
                "gross_amount": str(row.gross_amount),
                "deductions_amount": str(row.deductions_amount),
                "net_amount": str(row.gross_amount - row.deductions_amount),
                "validation_status": "error" if (result.get("exception_count") or 0) else "valid",
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="PAYROLL_IMPORTED", entity_type="payroll_import_batches", entity_id=batch["id"], after_state={"period_label": payload.period_label, "row_count": len(payload.rows)})
    response = {"batch_id": batch["id"], **result}
    await store_idempotency(
        ctx,
        operation,
        idempotency_key,
        payload.model_dump(mode="json"),
        response,
        resource_type="payroll_import_batches",
        resource_id=batch["id"],
    )
    return response
