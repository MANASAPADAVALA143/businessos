from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, Field

from app.core.audit import emit_outbox_event, write_audit_log
from app.core.csv_safety import build_safe_csv
from app.core.errors import DomainError
from app.core.idempotency import check_idempotency, store_idempotency
from app.core.invariants import enforce_maker_checker, validate_balanced_journal
from app.core.security import AuthContext, require_permission
from app.core.supabase_client import supabase_client
from app.services.agent_tools import payroll_period_bounds, validate_payroll_rows

router = APIRouter(prefix="/hr", tags=["HR Extensions: Attendance, Recruitment, Expenses & Payroll Handover"])


# ---------------------------------------------------------------------------
# Pure helper validators (unit-testable)
# ---------------------------------------------------------------------------
def preview_employee_csv(rows: list[dict[str, Any]], existing_codes: set[str]) -> dict[str, Any]:
    valid, dupes, invalid = [], [], []
    seen: set[str] = set()
    for idx, r in enumerate(rows, start=1):
        code = str(r.get("employee_code", "")).strip().upper()
        first = str(r.get("first_name", "")).strip()
        last = str(r.get("last_name", "")).strip()
        desig = str(r.get("designation", "")).strip()
        if not code or not first or not last or not desig:
            invalid.append({"row": idx, "reason": "Missing employee_code, first_name, last_name, or designation", "data": r})
            continue
        if code in existing_codes or code in seen:
            dupes.append({"row": idx, "reason": f"Duplicate employee_code '{code}'", "data": r})
            continue
        seen.add(code)
        valid.append({"row": idx, "data": {**r, "employee_code": code, "first_name": first, "last_name": last, "designation": desig}})
    return {
        "total": len(rows),
        "valid_count": len(valid),
        "duplicate_count": len(dupes),
        "invalid_count": len(invalid),
        "valid_rows": valid,
        "duplicate_rows": dupes,
        "invalid_rows": invalid,
    }


def validate_attendance_import(rows: list[dict[str, Any]], valid_emp_codes: set[str], existing_pairs: set[tuple[str, str]]) -> dict[str, Any]:
    valid, dupes, invalid = [], [], []
    allowed_status = {"present", "absent", "leave", "half_day", "late", "holiday", "weekend"}
    seen: set[tuple[str, str]] = set()
    for idx, r in enumerate(rows, start=1):
        code = str(r.get("employee_code", "")).strip().upper()
        att_date = str(r.get("attendance_date", "")).strip()
        st = str(r.get("status", "")).strip().lower()
        if code not in valid_emp_codes:
            invalid.append({"row": idx, "reason": f"Unknown employee_code '{code}'"})
            continue
        if st not in allowed_status or not att_date:
            invalid.append({"row": idx, "reason": f"Invalid status '{st}' or missing date"})
            continue
        pair = (code, att_date)
        if pair in existing_pairs or pair in seen:
            dupes.append({"row": idx, "reason": f"Duplicate attendance for {code} on {att_date}"})
            continue
        seen.add(pair)
        valid.append({"employee_code": code, "attendance_date": att_date, "status": st, "notes": r.get("notes")})
    return {
        "total": len(rows),
        "valid_count": len(valid),
        "duplicate_count": len(dupes),
        "invalid_count": len(invalid),
        "valid_rows": valid,
        "duplicate_rows": dupes,
        "invalid_rows": invalid,
    }


# ---------------------------------------------------------------------------
# Employee Export, Edit & Bulk Import
# ---------------------------------------------------------------------------
class UpdateEmployeePayload(BaseModel):
    designation: str | None = None
    department_id: str | None = None
    manager_id: str | None = None
    work_email: str | None = None
    work_phone: str | None = None
    status: Literal["active", "probation", "on_leave", "suspended", "exited"] | None = None


class EmployeeImportRow(BaseModel):
    employee_code: str = ""
    first_name: str = ""
    last_name: str = ""
    work_email: str = ""
    designation: str = ""
    joining_date: str = ""
    employment_type: Literal["full_time", "part_time", "contract", "intern"] = "full_time"


class EmployeeImportPayload(BaseModel):
    rows: list[EmployeeImportRow] = Field(min_length=1, max_length=200)
    commit: bool = False


@router.patch("/employees/{employee_id}")
async def update_employee(
    employee_id: str,
    payload: UpdateEmployeePayload,
    ctx: AuthContext = Depends(require_permission("hr.employees.manage")),
) -> dict:
    patch = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not patch:
        raise DomainError("EMPTY_UPDATE", "No fields provided to update.", status_code=400)
    patch["updated_by"] = ctx.user_id
    rows = await supabase_client.update(
        "employees",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{employee_id}"},
        patch,
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Employee not found.", status_code=404)
    await write_audit_log(ctx, action="EMPLOYEE_UPDATED", entity_type="employees", entity_id=employee_id, after_state=patch)
    return rows[0]


@router.post("/employees/import")
async def import_employees(
    payload: EmployeeImportPayload,
    ctx: AuthContext = Depends(require_permission("hr.employees.manage")),
) -> dict:
    existing = await supabase_client.select(
        "employees",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "employee_code"},
        access_token=ctx.access_token,
    )
    existing_codes = {str(e["employee_code"]).strip().upper() for e in existing if e.get("employee_code")}
    preview = preview_employee_csv([r.model_dump() for r in payload.rows], existing_codes)
    inserted_count = 0
    if payload.commit and preview["valid_rows"]:
        today_iso = date.today().isoformat()
        for item in preview["valid_rows"]:
            d = item["data"]
            await supabase_client.insert(
                "employees",
                {
                    "tenant_id": ctx.tenant_id,
                    "employee_code": d["employee_code"],
                    "first_name": d["first_name"],
                    "last_name": d["last_name"],
                    "work_email": d.get("work_email") or None,
                    "designation": d["designation"],
                    "joining_date": d.get("joining_date") or today_iso,
                    "employment_type": d.get("employment_type") or "full_time",
                    "created_by": ctx.user_id,
                    "updated_by": ctx.user_id,
                },
                access_token=ctx.access_token,
            )
            inserted_count += 1
        await write_audit_log(ctx, action="EMPLOYEES_IMPORTED", entity_type="employees", metadata={"inserted": inserted_count, "duplicates": preview["duplicate_count"]})
    return {**preview, "committed": payload.commit, "inserted_count": inserted_count}


@router.get("/employees/export")
async def export_employees_csv(ctx: AuthContext = Depends(require_permission("hr.employees.read"))) -> Response:
    rows = await supabase_client.select(
        "employees",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "employee_code,first_name,last_name,work_email,designation,joining_date,employment_type,status", "order": "employee_code.asc"},
        access_token=ctx.access_token,
    )
    csv_text = build_safe_csv(
        ["employee_code", "first_name", "last_name", "work_email", "designation", "joining_date", "employment_type", "status"],
        [[r.get(c, "") for c in ("employee_code", "first_name", "last_name", "work_email", "designation", "joining_date", "employment_type", "status")] for r in rows],
    )
    return Response(content=csv_text, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="gnanova-employees.csv"'})


# ---------------------------------------------------------------------------
# Attendance Register, CSV Import & Monthly Summary
# ---------------------------------------------------------------------------
class MarkAttendancePayload(BaseModel):
    employee_id: str
    attendance_date: date
    status: Literal["present", "absent", "leave", "half_day", "late", "holiday", "weekend"]
    notes: str | None = None


class AttendanceImportRow(BaseModel):
    employee_code: str = ""
    attendance_date: str = ""
    status: str = "present"
    notes: str = ""


class AttendanceImportPayload(BaseModel):
    rows: list[AttendanceImportRow] = Field(min_length=1, max_length=500)
    commit: bool = False


@router.get("/attendance")
async def list_attendance(ctx: AuthContext = Depends(require_permission("hr.attendance.read"))) -> dict:
    rows = await supabase_client.select(
        "attendance",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "attendance_date.desc", "limit": "300"},
        access_token=ctx.access_token,
    )
    return {"items": rows, "count": len(rows)}


@router.post("/attendance", status_code=201)
async def mark_attendance(
    payload: MarkAttendancePayload,
    ctx: AuthContext = Depends(require_permission("hr.attendance.manage")),
) -> dict:
    row = await supabase_client.insert(
        "attendance",
        {
            "tenant_id": ctx.tenant_id,
            "employee_id": payload.employee_id,
            "attendance_date": payload.attendance_date.isoformat(),
            "status": payload.status,
            "source": "manual",
            "notes": payload.notes,
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="ATTENDANCE_RECORDED", entity_type="attendance", entity_id=row["id"], after_state={"status": payload.status, "date": payload.attendance_date.isoformat()})
    return row


@router.post("/attendance/import")
async def import_attendance(
    payload: AttendanceImportPayload,
    ctx: AuthContext = Depends(require_permission("hr.attendance.manage")),
) -> dict:
    emps = await supabase_client.select(
        "employees",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,employee_code"},
        access_token=ctx.access_token,
    )
    code_to_id = {str(e["employee_code"]).strip().upper(): e["id"] for e in emps if e.get("employee_code")}
    id_to_code = {v: k for k, v in code_to_id.items()}
    existing = await supabase_client.select(
        "attendance",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "employee_id,attendance_date", "limit": "1000"},
        access_token=ctx.access_token,
    )
    existing_pairs = {(id_to_code.get(r["employee_id"], ""), str(r["attendance_date"])[:10]) for r in existing}
    preview = validate_attendance_import([r.model_dump() for r in payload.rows], set(code_to_id.keys()), existing_pairs)

    inserted = 0
    if payload.commit and preview["valid_rows"]:
        for r in preview["valid_rows"]:
            await supabase_client.insert(
                "attendance",
                {
                    "tenant_id": ctx.tenant_id,
                    "employee_id": code_to_id[r["employee_code"]],
                    "attendance_date": r["attendance_date"],
                    "status": r["status"],
                    "source": "csv_import",
                    "notes": r.get("notes") or None,
                    "created_by": ctx.user_id,
                    "updated_by": ctx.user_id,
                },
                access_token=ctx.access_token,
            )
            inserted += 1
        await write_audit_log(ctx, action="ATTENDANCE_IMPORTED", entity_type="attendance", metadata={"inserted": inserted})
    return {**preview, "committed": payload.commit, "inserted_count": inserted}


@router.get("/attendance/summary")
async def attendance_summary(ctx: AuthContext = Depends(require_permission("hr.attendance.read"))) -> dict:
    emps = await supabase_client.select("employees", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,employee_code,first_name,last_name,department_id,status"}, access_token=ctx.access_token)
    depts = await supabase_client.select("departments", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,name"}, access_token=ctx.access_token)
    att = await supabase_client.select("attendance", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "employee_id,attendance_date,status", "limit": "1000"}, access_token=ctx.access_token)
    dept_map = {d["id"]: d["name"] for d in depts}
    emp_map = {e["id"]: e for e in emps}

    by_status: dict[str, int] = {}
    late_counts: dict[str, int] = {}
    dept_absent: dict[str, int] = {}
    seen_today: set[str] = set()
    today_iso = date.today().isoformat()

    for r in att:
        st = str(r.get("status", "unknown"))
        by_status[st] = by_status.get(st, 0) + 1
        eid = r["employee_id"]
        if str(r.get("attendance_date", ""))[:10] == today_iso:
            seen_today.add(eid)
        if st == "late":
            late_counts[eid] = late_counts.get(eid, 0) + 1
        if st == "absent":
            e = emp_map.get(eid, {})
            dn = dept_map.get(e.get("department_id"), "Unassigned")
            dept_absent[dn] = dept_absent.get(dn, 0) + 1

    missing_today = [
        {"employee_id": e["id"], "employee_code": e["employee_code"], "name": f"{e['first_name']} {e['last_name']}".strip()}
        for e in emps if e.get("status") == "active" and e["id"] not in seen_today
    ]
    repeated_late = [
        {"employee_id": eid, "employee_code": emp_map.get(eid, {}).get("employee_code", ""), "name": f"{emp_map.get(eid, {}).get('first_name', '')} {emp_map.get(eid, {}).get('last_name', '')}".strip(), "late_count": cnt}
        for eid, cnt in sorted(late_counts.items(), key=lambda x: -x[1]) if cnt >= 2
    ]
    return {
        "total_records": len(att),
        "by_status": by_status,
        "department_absenteeism": dept_absent,
        "missing_attendance_today": missing_today,
        "repeated_late_employees": repeated_late,
    }


# ---------------------------------------------------------------------------
# Recruitment Management
# ---------------------------------------------------------------------------
class CreateJobPayload(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    title: str = Field(min_length=2, max_length=140)
    department_id: str | None = None
    openings_count: int = Field(default=1, ge=1)
    description: str | None = None


class CreateCandidatePayload(BaseModel):
    full_name: str = Field(min_length=2, max_length=140)
    email: str = Field(min_length=4, max_length=160)
    phone: str | None = None
    source: str | None = None
    job_opening_id: str | None = None


class UpdateApplicationStagePayload(BaseModel):
    stage: Literal["applied", "screening", "interview", "offer", "hired", "rejected", "withdrawn"]
    offer_status: Literal["draft", "extended", "accepted", "declined"] | None = None


@router.get("/jobs")
async def list_jobs(ctx: AuthContext = Depends(require_permission("hr.employees.read"))) -> dict:
    rows = await supabase_client.select("job_openings", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc"}, access_token=ctx.access_token)
    return {"items": rows, "count": len(rows)}


@router.post("/jobs", status_code=201)
async def create_job(payload: CreateJobPayload, ctx: AuthContext = Depends(require_permission("hr.employees.manage"))) -> dict:
    row = await supabase_client.insert(
        "job_openings",
        {
            "tenant_id": ctx.tenant_id,
            "code": payload.code.strip().upper(),
            "title": payload.title.strip(),
            "department_id": payload.department_id,
            "openings_count": payload.openings_count,
            "description": payload.description,
            "status": "open",
            "opened_at": date.today().isoformat(),
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="JOB_OPENING_CREATED", entity_type="job_openings", entity_id=row["id"], after_state={"code": row["code"], "title": row["title"]})
    return row


@router.get("/candidates")
async def list_candidates(ctx: AuthContext = Depends(require_permission("hr.employees.read"))) -> dict:
    cands = await supabase_client.select("candidates", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc"}, access_token=ctx.access_token)
    apps = await supabase_client.select("job_applications", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*"}, access_token=ctx.access_token)
    return {"items": cands, "applications": apps, "count": len(cands)}


@router.post("/candidates", status_code=201)
async def create_candidate(payload: CreateCandidatePayload, ctx: AuthContext = Depends(require_permission("hr.employees.manage"))) -> dict:
    cand = await supabase_client.insert(
        "candidates",
        {
            "tenant_id": ctx.tenant_id,
            "full_name": payload.full_name.strip(),
            "email": payload.email.strip().lower(),
            "phone": payload.phone,
            "source": payload.source or "Direct",
            "created_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    app_row = None
    if payload.job_opening_id:
        app_row = await supabase_client.insert(
            "job_applications",
            {
                "tenant_id": ctx.tenant_id,
                "job_opening_id": payload.job_opening_id,
                "candidate_id": cand["id"],
                "stage": "applied",
                "created_by": ctx.user_id,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
    await write_audit_log(ctx, action="CANDIDATE_CREATED", entity_type="candidates", entity_id=cand["id"])
    return {"candidate": cand, "application": app_row}


@router.post("/applications/{app_id}/stage")
async def update_application_stage(app_id: str, payload: UpdateApplicationStagePayload, ctx: AuthContext = Depends(require_permission("hr.employees.manage"))) -> dict:
    patch: dict[str, Any] = {"stage": payload.stage, "updated_by": ctx.user_id}
    if payload.offer_status:
        patch["offer_status"] = payload.offer_status
    rows = await supabase_client.update("job_applications", {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{app_id}"}, patch, access_token=ctx.access_token)
    if not rows:
        raise DomainError("NOT_FOUND", "Job application not found.", status_code=404)
    await write_audit_log(ctx, action="APPLICATION_STAGE_UPDATED", entity_type="job_applications", entity_id=app_id, after_state=patch)
    return rows[0]


# ---------------------------------------------------------------------------
# Interviews Scheduling & Feedback
# ---------------------------------------------------------------------------
class CreateInterviewPayload(BaseModel):
    job_application_id: str
    round_name: str = Field(min_length=2, max_length=120)
    interviewer_id: str | None = None
    scheduled_at: datetime
    duration_minutes: int = Field(default=45, ge=15, le=240)


class UpdateInterviewPayload(BaseModel):
    status: Literal["scheduled", "completed", "cancelled", "no_show"] | None = None
    recommendation: Literal["strong_hire", "hire", "hold", "no_hire"] | None = None
    feedback: str | None = Field(default=None, max_length=2000)


@router.get("/interviews")
async def list_interviews(
    job_application_id: str | None = None,
    ctx: AuthContext = Depends(require_permission("hr.employees.read")),
) -> dict:
    params: dict[str, Any] = {
        "tenant_id": f"eq.{ctx.tenant_id}",
        "select": "*",
        "order": "scheduled_at.desc",
        "limit": "200",
    }
    if job_application_id:
        params["job_application_id"] = f"eq.{job_application_id}"
    rows = await supabase_client.select("interviews", params=params, access_token=ctx.access_token)
    return {"items": rows, "count": len(rows)}


@router.post("/interviews", status_code=201)
async def schedule_interview(
    payload: CreateInterviewPayload,
    ctx: AuthContext = Depends(require_permission("hr.employees.manage")),
) -> dict:
    row = await supabase_client.insert(
        "interviews",
        {
            "tenant_id": ctx.tenant_id,
            "job_application_id": payload.job_application_id,
            "round_name": payload.round_name.strip(),
            "interviewer_id": payload.interviewer_id,
            "scheduled_at": payload.scheduled_at.isoformat(),
            "duration_minutes": payload.duration_minutes,
            "status": "scheduled",
            "created_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(
        ctx,
        action="INTERVIEW_SCHEDULED",
        entity_type="interviews",
        entity_id=row["id"],
        after_state={"job_application_id": payload.job_application_id, "round_name": payload.round_name},
    )
    return row


@router.patch("/interviews/{interview_id}")
async def update_interview(
    interview_id: str,
    payload: UpdateInterviewPayload,
    ctx: AuthContext = Depends(require_permission("hr.employees.manage")),
) -> dict:
    patch = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not patch:
        raise DomainError("EMPTY_UPDATE", "No fields provided to update.", status_code=400)
    rows = await supabase_client.update(
        "interviews",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{interview_id}"},
        patch,
        access_token=ctx.access_token,
    )
    if not rows:
        raise DomainError("NOT_FOUND", "Interview not found.", status_code=404)
    await write_audit_log(
        ctx,
        action="INTERVIEW_UPDATED",
        entity_type="interviews",
        entity_id=interview_id,
        after_state=patch,
    )
    return rows[0]


# ---------------------------------------------------------------------------
# Employee Expense Claims -> Finance Handover
# ---------------------------------------------------------------------------
class CreateEmployeeExpensePayload(BaseModel):
    employee_id: str
    claim_number: str = Field(min_length=2, max_length=60)
    expense_date: date
    category: str = Field(min_length=2, max_length=80)
    description: str = Field(min_length=3, max_length=240)
    amount: Decimal = Field(gt=0)


class ExpenseDecisionPayload(BaseModel):
    decision: Literal["approved", "rejected"]


@router.get("/expenses")
async def list_employee_expenses(ctx: AuthContext = Depends(require_permission("hr.employees.read"))) -> dict:
    rows = await supabase_client.select("employee_expenses", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "*", "order": "created_at.desc"}, access_token=ctx.access_token)
    return {"items": rows, "count": len(rows)}


@router.post("/expenses", status_code=201)
async def create_employee_expense(payload: CreateEmployeeExpensePayload, ctx: AuthContext = Depends(require_permission("hr.employees.read"))) -> dict:
    row = await supabase_client.insert(
        "employee_expenses",
        {
            "tenant_id": ctx.tenant_id,
            "employee_id": payload.employee_id,
            "claim_number": payload.claim_number.strip().upper(),
            "expense_date": payload.expense_date.isoformat(),
            "category": payload.category.strip(),
            "description": payload.description.strip(),
            "amount": str(payload.amount),
            "status": "submitted",
            "finance_handover_status": "not_started",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="EXPENSE_CLAIM_SUBMITTED", entity_type="employee_expenses", entity_id=row["id"], after_state={"amount": str(payload.amount)})
    return row


@router.post("/expenses/{claim_id}/decide")
async def decide_employee_expense(claim_id: str, payload: ExpenseDecisionPayload, ctx: AuthContext = Depends(require_permission("hr.employees.manage"))) -> dict:
    rows = await supabase_client.select("employee_expenses", params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{claim_id}", "select": "*"}, access_token=ctx.access_token)
    if not rows:
        raise DomainError("NOT_FOUND", "Expense claim not found.", status_code=404)
    cl = rows[0]
    if cl.get("status") != "submitted":
        raise DomainError("INVALID_STATE", f"Expense claim already {cl.get('status')}.", status_code=409)
    try:
        enforce_maker_checker(cl.get("created_by") or "", ctx.user_id, not ctx.is_owner)
    except ValueError as exc:
        raise DomainError("MAKER_CHECKER_BLOCKED", str(exc), status_code=403)
    updated = await supabase_client.update(
        "employee_expenses",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{claim_id}"},
        {"status": payload.decision, "finance_handover_status": "pending" if payload.decision == "approved" else "not_started", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action=f"EXPENSE_CLAIM_{payload.decision.upper()}", entity_type="employee_expenses", entity_id=claim_id)
    return updated[0]


@router.post("/expenses/{claim_id}/handover-to-finance")
async def handover_expense_to_finance(claim_id: str, ctx: AuthContext = Depends(require_permission("finance.journals.write"))) -> dict:
    rows = await supabase_client.select("employee_expenses", params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{claim_id}", "select": "*"}, access_token=ctx.access_token)
    if not rows:
        raise DomainError("NOT_FOUND", "Expense claim not found.", status_code=404)
    cl = rows[0]
    if cl.get("status") != "approved":
        raise DomainError("INVALID_STATE", "Only approved expense claims can be handed over to Finance.", status_code=409)
    if cl.get("finance_expense_id"):
        raise DomainError("ALREADY_HANDED_OVER", "Expense claim already linked to Finance.", status_code=409)

    accts = await supabase_client.select("chart_of_accounts", params={"tenant_id": f"eq.{ctx.tenant_id}", "account_type": "eq.expense", "is_group": "eq.false", "is_active": "eq.true", "select": "id", "limit": "1"}, access_token=ctx.access_token)
    if not accts:
        raise DomainError("COA_MISSING", "No expense account configured in chart_of_accounts.", status_code=400)

    fin_exp = await supabase_client.insert(
        "expenses",
        {
            "tenant_id": ctx.tenant_id,
            "account_id": accts[0]["id"],
            "expense_number": f"EXP-{cl['claim_number']}",
            "expense_date": cl["expense_date"],
            "category": cl["category"],
            "source_claim_id": claim_id,
            "description": cl["description"],
            "amount": str(cl["amount"]),
            "tax_amount": "0",
            "total_amount": str(cl["amount"]),
            "status": "draft",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    updated = await supabase_client.update(
        "employee_expenses",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{claim_id}"},
        {"finance_expense_id": fin_exp["id"], "finance_handover_status": "handed_over", "updated_by": ctx.user_id},
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="EXPENSE_HANDED_TO_FINANCE", entity_type="employee_expenses", entity_id=claim_id, after_state={"finance_expense_id": fin_exp["id"]})
    return {"claim": updated[0], "finance_expense": fin_exp}


# ---------------------------------------------------------------------------
# Payroll Handover -> Finance Balanced Draft Journal (NO payout execution!)
# ---------------------------------------------------------------------------
class PayrollHandoverRow(BaseModel):
    employee_code: str
    gross_amount: Decimal
    deductions_amount: Decimal = Decimal("0")


class PayrollHandoverPayload(BaseModel):
    period_label: str = Field(min_length=3, max_length=40)
    period_start: date | None = None
    period_end: date | None = None
    rows: list[PayrollHandoverRow] = Field(min_length=1)


@router.post("/payroll/handover", status_code=201)
async def handover_payroll_to_finance(
    payload: PayrollHandoverPayload,
    ctx: AuthContext = Depends(require_permission("hr.payroll.review")),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict:
    operation = f"hr.payroll.handover:{payload.period_label.strip()}"
    cached = await check_idempotency(ctx, operation, idempotency_key)
    if cached is not None:
        return cached

    # One handover per payroll period: block duplicate batch/journal drafts.
    existing = await supabase_client.select(
        "payroll_import_batches",
        params={
            "tenant_id": f"eq.{ctx.tenant_id}",
            "period_label": f"eq.{payload.period_label.strip()}",
            "status": "eq.handed_to_finance",
            "select": "id,period_label",
            "limit": "1",
        },
        access_token=ctx.access_token,
    )
    if existing:
        raise DomainError(
            "PAYROLL_ALREADY_HANDED_OVER",
            f"Payroll for period '{payload.period_label.strip()}' was already handed over to Finance.",
            status_code=409,
        )

    emps = await supabase_client.select("employees", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,employee_code,status,department_id"}, access_token=ctx.access_token)
    depts = await supabase_client.select("departments", params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,name"}, access_token=ctx.access_token)
    dept_map = {d["id"]: d["name"] for d in depts}
    emp_master = {e["employee_code"]: {"id": e["id"], "status": e["status"], "department": dept_map.get(e.get("department_id"), "Unassigned")} for e in emps}

    report = validate_payroll_rows([r.model_dump() for r in payload.rows], emp_master)
    if not report["can_hand_off_to_finance"]:
        raise DomainError("PAYROLL_EXCEPTIONS_EXIST", f"Cannot hand off payroll with {report['exception_count']} unresolved exception(s).", status_code=422, details=report["exceptions"])

    periods = await supabase_client.select("accounting_periods", params={"tenant_id": f"eq.{ctx.tenant_id}", "status": "eq.open", "select": "id", "limit": "1"}, access_token=ctx.access_token)
    coas = await supabase_client.select("chart_of_accounts", params={"tenant_id": f"eq.{ctx.tenant_id}", "is_group": "eq.false", "is_active": "eq.true", "select": "id,code,account_type"}, access_token=ctx.access_token)
    if not periods or not coas:
        raise DomainError("FINANCE_CONFIG_MISSING", "Open accounting period and chart_of_accounts required for journal draft.", status_code=400)

    exp_acct = next((a["id"] for a in coas if a["code"] == "5200"), next((a["id"] for a in coas if a["account_type"] == "expense"), coas[0]["id"]))
    liab_acct = next((a["id"] for a in coas if a["code"] == "2300"), next((a["id"] for a in coas if a["account_type"] == "liability"), coas[0]["id"]))
    ded_acct = next((a["id"] for a in coas if a["code"] == "2310"), liab_acct)

    today = date.today().isoformat()
    default_start, default_end = payroll_period_bounds(payload.period_label)
    period_start = payload.period_start.isoformat() if payload.period_start else default_start
    period_end = payload.period_end.isoformat() if payload.period_end else default_end
    batch = await supabase_client.insert(
        "payroll_import_batches",
        {
            "tenant_id": ctx.tenant_id,
            "period_label": payload.period_label.strip(),
            "period_start": period_start,
            "period_end": period_end,
            "total_gross": report["summary"]["total_gross"],
            "total_deductions": report["summary"]["total_deductions"],
            "total_net": report["summary"]["total_net"],
            "row_count": report["row_count"],
            "error_count": 0,
            "status": "handed_to_finance",
            "imported_by": ctx.user_id,
            "reviewed_by": ctx.user_id,
            "reviewed_at": datetime.now(timezone.utc).isoformat(),
        },
        access_token=ctx.access_token,
    )

    lines_in = [
        {"account_id": exp_acct, "description": f"Payroll Gross {payload.period_label}", "debit": report["summary"]["total_gross"], "credit": "0"},
    ]
    if Decimal(report["summary"]["total_net"]) > 0:
        lines_in.append({"account_id": liab_acct, "description": f"Salaries Payable {payload.period_label}", "debit": "0", "credit": report["summary"]["total_net"]})
    if Decimal(report["summary"]["total_deductions"]) > 0:
        lines_in.append({"account_id": ded_acct, "description": f"Payroll Deductions {payload.period_label}", "debit": "0", "credit": report["summary"]["total_deductions"]})

    total_dr, total_cr = validate_balanced_journal(lines_in)
    je = await supabase_client.insert(
        "journal_entries",
        {
            "tenant_id": ctx.tenant_id,
            "period_id": periods[0]["id"],
            "journal_number": f"PRJ-{payload.period_label}-{datetime.now(timezone.utc).strftime('%H%M%S')}",
            "posting_date": today,
            "source_type": "payroll_import_batch",
            "source_id": batch["id"],
            "description": f"Payroll Journal Draft ({payload.period_label}) — no payment executed",
            "total_debit": str(total_dr),
            "total_credit": str(total_cr),
            "status": "draft",
            "created_by": ctx.user_id,
            "updated_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    for idx, line in enumerate(lines_in, start=1):
        await supabase_client.insert(
            "journal_lines",
            {"tenant_id": ctx.tenant_id, "journal_entry_id": je["id"], "line_no": idx, **line},
            access_token=ctx.access_token,
        )
    draft_link = await supabase_client.insert(
        "payroll_journal_drafts",
        {
            "tenant_id": ctx.tenant_id,
            "batch_id": batch["id"],
            "journal_entry_id": je["id"],
            "status": "handed_to_finance",
            "handed_off_at": datetime.now(timezone.utc).isoformat(),
            "handed_off_by": ctx.user_id,
        },
        access_token=ctx.access_token,
    )
    await write_audit_log(ctx, action="PAYROLL_HANDED_TO_FINANCE", entity_type="payroll_import_batches", entity_id=batch["id"], after_state={"journal_entry_id": je["id"], "payment_executed": False})
    await emit_outbox_event(ctx, event_type="hr.payroll.handed_off", aggregate_type="payroll_import_batches", aggregate_id=batch["id"], payload={"journal_entry_id": je["id"]})
    result = {"batch": batch, "journal_draft": je, "handoff": draft_link, "payment_executed": False}
    await store_idempotency(
        ctx,
        operation,
        idempotency_key,
        payload.model_dump(mode="json"),
        result,
        resource_type="payroll_import_batches",
        resource_id=batch["id"],
    )
    return result


# ---------------------------------------------------------------------------
# HR Policy & Document Q&A (strict citation, zero fabrication)
# ---------------------------------------------------------------------------
class PolicyQuestionPayload(BaseModel):
    question: str = Field(min_length=2, max_length=500)


@router.post("/policy/ask")
async def ask_hr_policy(payload: PolicyQuestionPayload, ctx: AuthContext = Depends(require_permission("hr.leave.read"))) -> dict:
    q = payload.question.lower()
    citations: list[dict[str, Any]] = []
    answer_parts: list[str] = []

    if any(k in q for k in ("leave", "annual", "sick", "casual", "entitlement", "carry", "policy")):
        leave_types = await supabase_client.select(
            "leave_types",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "status": "eq.active", "select": "code,name,annual_quota_days,is_paid,carry_forward_allowed,max_carry_forward_days"},
            access_token=ctx.access_token,
        )
        if leave_types:
            lines = [
                f"{lt['name']} ({lt['code']}): {lt.get('annual_quota_days', 0)} days/year, "
                f"{'Paid' if lt.get('is_paid') else 'Unpaid'}, "
                f"Carry-forward: {'Yes (max ' + str(lt.get('max_carry_forward_days', 0)) + 'd)' if lt.get('carry_forward_allowed') else 'No'}"
                for lt in leave_types
            ]
            answer_parts.append("Active leave entitlements from tenant policy:\n- " + "\n- ".join(lines))
            citations.append({"source_type": "table", "source": "public.leave_types", "section": "Active Leave Entitlements"})

    docs = await supabase_client.select(
        "documents",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "id,title,document_type,classification"},
        access_token=ctx.access_token,
    )
    jobs = await supabase_client.select(
        "document_extraction_jobs",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "select": "document_id,extracted_json", "limit": "100"},
        access_token=ctx.access_token,
    )
    extracted_by_doc: dict[str, str] = {}
    for job in jobs:
        did = str(job.get("document_id") or "")
        ext = job.get("extracted_json") or {}
        if did and isinstance(ext, dict):
            extracted_by_doc[did] = (extracted_by_doc.get(did, "") + " " + " ".join(f"{k}: {v}" for k, v in ext.items() if v)).strip()

    keywords = [w for w in q.split() if len(w) >= 3]
    matched_docs: list[dict[str, Any]] = []
    content_snippets: list[str] = []
    for d in docs:
        hay_meta = f"{d.get('title', '')} {d.get('document_type', '')}".lower()
        hay_body = extracted_by_doc.get(str(d.get("id", "")), "")
        if any(w in hay_meta or w in hay_body.lower() for w in keywords):
            matched_docs.append(d)
            if hay_body:
                snippet = hay_body[:240] + ("..." if len(hay_body) > 240 else "")
                content_snippets.append(f"[{d['title']}] {snippet}")

    for d in matched_docs[:5]:
        citations.append({
            "source_type": "document",
            "source": d["title"],
            "document_id": d["id"],
            "section": "Extracted content" if extracted_by_doc.get(str(d.get("id", ""))) else d.get("document_type", "general"),
        })

    if not answer_parts and not matched_docs:
        return {
            "question": payload.question,
            "answer": "No matching authorized HR policy records or documents were found for your question. Upload the relevant handbook/policy in Documents or configure leave types — rules are never fabricated.",
            "citations": [],
            "fabricated": False,
        }

    if content_snippets:
        answer_parts.append("Relevant policy extracts:\n- " + "\n- ".join(content_snippets[:3]))
    if matched_docs:
        answer_parts.append("Supporting documents found: " + ", ".join(d["title"] for d in matched_docs[:5]) + ".")

    return {
        "question": payload.question,
        "answer": "\n\n".join(answer_parts),
        "citations": citations,
        "fabricated": False,
    }
