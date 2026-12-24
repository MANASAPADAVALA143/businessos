from __future__ import annotations

import re
from datetime import date, timedelta
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core.errors import DomainError
from app.core.rbac_seed import ensure_role_permissions
from app.core.security import AuthContext, get_authenticated_user, get_tenant_context
from app.core.supabase_client import supabase_client

router = APIRouter(prefix="/auth", tags=["Auth & Tenancy"])


class CreateTenantInput(BaseModel):
    display_name: str = Field(min_length=2, max_length=120)
    legal_name: str | None = Field(default=None, max_length=160)
    base_currency: str = Field(default="INR", pattern="^[A-Z]{3}$")
    timezone: str = Field(default="Asia/Kolkata", max_length=60)


@router.get("/me")
async def get_me(auth: AuthContext = Depends(get_authenticated_user)) -> dict:
    """Returns verified Supabase user profile and active memberships."""
    memberships: list[dict] = []
    schema_missing = False
    try:
        memberships = await supabase_client.select(
            "memberships",
            params={
                "user_id": f"eq.{auth.user_id}",
                "status": "eq.active",
                "select": "id,tenant_id,is_owner,all_branches,status,tenants(id,slug,display_name,legal_name,base_currency,industry_pack,timezone)",
            },
            access_token=auth.access_token,
        )
    except DomainError as exc:
        if exc.code == "SCHEMA_NOT_APPLIED":
            schema_missing = True
        else:
            raise

    return {
        "user": {"id": auth.user_id, "email": auth.email},
        "memberships": memberships,
        "schema_ready": not schema_missing,
    }


@router.get("/context")
async def get_active_context(ctx: AuthContext = Depends(get_tenant_context)) -> dict:
    return {
        "user_id": ctx.user_id,
        "email": ctx.email,
        "tenant_id": ctx.tenant_id,
        "is_owner": ctx.is_owner,
        "all_branches": ctx.all_branches,
        "permissions": sorted(ctx.permissions),
        "role_codes": sorted(ctx.role_codes),
        "role_names": ctx.role_names,
    }


@router.post("/onboarding/tenant", status_code=201)
async def onboard_tenant(payload: CreateTenantInput, auth: AuthContext = Depends(get_authenticated_user)) -> dict:
    """
    Bootstraps a brand-new real SaaS tenant in Supabase with clean starter configuration:
    - Ensures user_profiles exists (safe even if auth.users trigger isn't attached yet)
    - Creates tenant, tenant_settings, HQ branch, Main warehouse
    - Creates owner membership (is_owner=true, all_branches=true)
    - Seeds essential master config (UOMs, tax codes, COA, leave types, AI agents, FY periods)
    - Inserts ZERO fake transactions, customers, leads, or employees.
    """
    # Ensure user_profiles row exists before memberships FK
    existing_profiles = await supabase_client.select(
        "user_profiles",
        params={"id": f"eq.{auth.user_id}", "select": "id", "limit": "1"},
        use_service_role=True,
    )
    if not existing_profiles:
        await supabase_client.insert(
            "user_profiles",
            {
                "id": auth.user_id,
                "full_name": auth.email.split("@")[0].replace(".", " ").title(),
                "email": auth.email,
                "timezone": payload.timezone,
            },
            use_service_role=True,
        )

    slug = re.sub(r"[^a-z0-9]+", "-", payload.display_name.lower()).strip("-")[:48] or "workspace"
    tenant = await supabase_client.insert(
        "tenants",
        {
            "slug": f"{slug}-{auth.user_id[:6]}",
            "legal_name": payload.legal_name or payload.display_name,
            "display_name": payload.display_name,
            "base_currency": payload.base_currency,
            "timezone": payload.timezone,
            "created_by": auth.user_id,
            "updated_by": auth.user_id,
        },
        use_service_role=True,
    )
    tenant_id = tenant["id"]

    await supabase_client.insert(
        "tenant_settings",
        {"tenant_id": tenant_id, "created_by": auth.user_id, "updated_by": auth.user_id},
        use_service_role=True,
    )
    hq = await supabase_client.insert(
        "branches",
        {
            "tenant_id": tenant_id,
            "code": "HQ-01",
            "name": "Headquarters",
            "is_headquarters": True,
            "created_by": auth.user_id,
            "updated_by": auth.user_id,
        },
        use_service_role=True,
    )
    warehouse = await supabase_client.insert(
        "warehouses",
        {
            "tenant_id": tenant_id,
            "branch_id": hq["id"],
            "code": "WH-01",
            "name": "Main Warehouse",
            "warehouse_type": "main",
            "is_default": True,
            "created_by": auth.user_id,
            "updated_by": auth.user_id,
        },
        use_service_role=True,
    )
    membership = await supabase_client.insert(
        "memberships",
        {
            "tenant_id": tenant_id,
            "user_id": auth.user_id,
            "default_branch_id": hq["id"],
            "all_branches": True,
            "is_owner": True,
            "status": "active",
            "created_by": auth.user_id,
            "updated_by": auth.user_id,
        },
        use_service_role=True,
    )

    # Starter units of measure & tax codes
    for code, name, cat, prec in (
        ("PCS", "Pieces", "quantity", 0),
        ("BOX", "Boxes", "package", 0),
        ("KG", "Kilogram", "weight", 3),
    ):
        await supabase_client.insert(
            "units_of_measure",
            {"tenant_id": tenant_id, "code": code, "name": name, "category": cat, "decimal_precision": prec, "is_system": True},
            use_service_role=True,
        )

    for code, name, rate in (("GST18", "GST 18%", 18), ("GST12", "GST 12%", 12), ("GST5", "GST 5%", 5), ("EXEMPT", "Tax Exempt", 0)):
        await supabase_client.insert(
            "tax_codes",
            {"tenant_id": tenant_id, "code": code, "name": name, "jurisdiction": "IN", "rate_percent": rate},
            use_service_role=True,
        )

    # Starter leave types
    for code, name, quota, is_paid in (
        ("CL", "Casual Leave", 12, True),
        ("SL", "Sick Leave", 10, True),
        ("EL", "Earned Leave", 15, True),
        ("LOP", "Loss of Pay", 0, False),
    ):
        await supabase_client.insert(
            "leave_types",
            {"tenant_id": tenant_id, "code": code, "name": name, "annual_quota_days": quota, "is_paid": is_paid},
            use_service_role=True,
        )

    # Starter open accounting period (current month)
    today = date.today()
    month_start = today.replace(day=1)
    next_month = (month_start + timedelta(days=32)).replace(day=1)
    month_end = next_month - timedelta(days=1)
    await supabase_client.insert(
        "accounting_periods",
        {
            "tenant_id": tenant_id,
            "fiscal_year": f"FY{today.year}",
            "period_name": month_start.strftime("%b-%Y"),
            "start_date": month_start.isoformat(),
            "end_date": month_end.isoformat(),
            "status": "open",
        },
        use_service_role=True,
    )

    # Starter Chart of Accounts
    for code, name, acc_type, normal in (
        ("1100", "Cash & Bank", "asset", "debit"),
        ("1200", "Accounts Receivable", "asset", "debit"),
        ("1300", "Inventory Asset", "asset", "debit"),
        ("2100", "Accounts Payable", "liability", "credit"),
        ("2300", "Salaries Payable", "liability", "credit"),
        ("3100", "Owner Capital", "equity", "credit"),
        ("4100", "Sales Revenue", "revenue", "credit"),
        ("5100", "Cost of Goods Sold", "expense", "debit"),
        ("5200", "Payroll & Salaries", "expense", "debit"),
    ):
        await supabase_client.insert(
            "chart_of_accounts",
            {
                "tenant_id": tenant_id,
                "code": code,
                "name": name,
                "account_type": acc_type,
                "normal_balance": normal,
                "is_group": False,
                "is_system": True,
            },
            use_service_role=True,
        )

    # Starter RBAC roles for multi-user invitations
    standard_roles = (
        ("owner", "Owner / Admin", "Full workspace administration"),
        ("sales_manager", "Sales Manager", "Leads, pipeline, quotations, and orders"),
        ("salesperson", "Salesperson", "Leads, follow-ups, and draft quotations"),
        ("procurement_manager", "Procurement Manager", "PRs, vendors, POs, and GRNs"),
        ("warehouse_manager", "Warehouse Manager", "Inventory balances, transfers, fulfilment"),
        ("finance_manager", "Finance Manager", "AR, AP, journals, and reporting"),
        ("hr_manager", "HR Manager", "Employees, leave, attendance, payroll review"),
        ("employee", "Employee", "Self-service leave and expenses"),
        ("approver", "Approver", "Assigned approval queue decisions"),
        ("auditor", "Auditor", "Read-only audit and history access"),
    )
    for code, name, desc in standard_roles:
        try:
            await supabase_client.insert(
                "roles",
                {"tenant_id": tenant_id, "code": code, "name": name, "description": desc, "is_system": True},
                use_service_role=True,
            )
        except Exception:
            pass

    await ensure_role_permissions(tenant_id)

    # Starter AI Agents & L2 governance policies (blueprint agent set)
    # NOTE: Collections runs under the finance DB domain because
    # ai_agents.agent_domain has no 'collections' CHECK value; it is resolved
    # by agent_key in app/api/agents.py.
    for key, name, domain, desc in (
        ("business_orchestrator", "Business Orchestrator", "orchestrator", "Cross-department planner: routes questions to specialist agents and ranks actions by urgency and money impact."),
        ("sales_agent", "Sales Agent", "sales", "Queries live leads, pipeline, follow-ups, and overdue AR."),
        ("hr_assistant", "HR Assistant", "hr", "Queries attendance, leave policies, and validates payroll drafts."),
        ("cfo_agent", "CFO Agent", "finance", "Cash position, payables/receivables pressure, expenses, and posted-journal profit summary."),
        ("procurement_agent", "Procurement Agent", "procurement", "Open requisitions, purchase orders, vendor concentration, and supplier-invoice match exceptions."),
        ("inventory_agent", "Inventory Agent", "inventory", "Available stock, low-stock replenishment, stock movements, slow-moving ageing, counts and adjustments."),
        ("collections_agent", "Collections Agent", "finance", "Ageing-bucketed overdue receivables worklist and payment-reminder drafts for human review."),
        ("document_agent", "Document Agent", "documents", "Document register, classification, versions, and missing-file exceptions. OCR text extraction is not enabled."),
    ):
        agent = await supabase_client.insert(
            "ai_agents",
            {"tenant_id": tenant_id, "agent_key": key, "name": name, "agent_domain": domain, "description": desc},
            use_service_role=True,
        )
        await supabase_client.insert(
            "agent_policies",
            {"tenant_id": tenant_id, "agent_id": agent["id"], "policy_version": 1, "max_autonomy_level": "L2", "kill_switch_enabled": False},
            use_service_role=True,
        )

    await supabase_client.insert(
        "audit_logs",
        {
            "tenant_id": tenant_id,
            "actor_id": auth.user_id,
            "actor_type": "user",
            "action": "TENANT_CREATED",
            "entity_type": "tenants",
            "entity_id": tenant_id,
            "after_state": {"display_name": payload.display_name, "base_currency": payload.base_currency},
        },
        use_service_role=True,
    )
    return {"tenant": tenant, "hq_branch": hq, "warehouse": warehouse, "membership": membership}
