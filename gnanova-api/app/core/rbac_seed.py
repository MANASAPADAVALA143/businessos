from __future__ import annotations

from app.core.supabase_client import supabase_client

# Permission keys assigned to each starter role. Owners bypass via membership.is_owner.
ROLE_PERMISSION_KEYS: dict[str, set[str] | None] = {
    "owner": None,  # all permissions
    "sales_manager": {
        "sales.read", "sales.write", "sales.manage",
        "quotations.read", "quotations.write", "quotations.approve",
        "sales_orders.read", "sales_orders.write",
        "invoices.read", "customers.read", "customers.write",
        "products.read", "master.read",
        "documents.read", "agents.read",
    },
    "salesperson": {
        "sales.read", "sales.write",
        "quotations.read", "quotations.write",
        "customers.read", "products.read", "documents.read", "agents.read",
    },
    "procurement_manager": {
        "procurement.read", "procurement.request", "procurement.manage", "procurement.approve",
        "vendors.read", "vendors.write",
        "products.read", "inventory.read", "inventory.receive",
        "workflows.read", "documents.read", "master.read", "agents.read",
    },
    "warehouse_manager": {
        "inventory.read", "inventory.reserve", "inventory.transfer", "inventory.adjust",
        "inventory.count", "inventory.receive",
        "fulfilment.manage", "fulfilment.dispatch",
        "products.read", "warehouses.manage", "sales_orders.read", "customers.read", "documents.read", "agents.read",
    },
    "finance_manager": {
        "finance.read", "finance.journals.read", "finance.journals.write",
        "finance.ar.read", "finance.ar.write", "finance.ap.read", "finance.ap.write",
        "finance.expenses.write", "finance.bank.read",
        "invoices.read", "invoices.write", "customers.read", "vendors.read",
        "documents.read", "agents.read",
    },
    "hr_manager": {
        "hr.employees.read", "hr.employees.manage",
        "hr.compensation.read", "hr.compensation.manage",
        "hr.attendance.read", "hr.attendance.manage",
        "hr.leave.read", "hr.leave.manage",
        "hr.expenses.read", "hr.expenses.manage",
        "hr.recruitment.read", "hr.recruitment.manage",
        "hr.payroll.review", "hr.payroll.manage",
        "hr.documents.read", "hr.documents.write",
        "documents.read", "agents.read", "workflows.read",
    },
    "employee": {
        "hr.employees.read", "hr.leave.read", "hr.attendance.read", "hr.expenses.read", "documents.read",
    },
    "approver": {
        "workflows.read", "workflows.act", "agents.read", "agents.approve", "documents.read",
        "finance.read", "finance.journals.read", "finance.journals.post",
        "finance.ar.read", "finance.ap.read", "finance.bank.read",
        "invoices.read", "customers.read", "vendors.read",
    },
    "auditor": {
        "audit.read", "tenant.org.read", "master.read", "products.read", "customers.read",
        "vendors.read", "inventory.read", "sales.read", "quotations.read", "sales_orders.read",
        "invoices.read", "procurement.read", "finance.read", "finance.journals.read",
        "finance.ar.read", "finance.ap.read", "workflows.read", "documents.read",
        "agents.audit.read", "integrations.read",
    },
}


async def ensure_role_permissions(tenant_id: str) -> int:
    """
    Idempotently attaches the starter permission matrix to system roles.
    Safe to call on every new tenant and on existing workspaces that only seeded Owner/Auditor.
    """
    permissions = await supabase_client.select(
        "permissions",
        params={"select": "id,key", "limit": "500"},
        use_service_role=True,
    )
    perm_by_key = {p["key"]: p["id"] for p in permissions}
    roles = await supabase_client.select(
        "roles",
        params={"tenant_id": f"eq.{tenant_id}", "select": "id,code"},
        use_service_role=True,
    )
    existing = await supabase_client.select(
        "role_permissions",
        params={"tenant_id": f"eq.{tenant_id}", "select": "role_id,permission_id"},
        use_service_role=True,
    )
    have = {(row["role_id"], row["permission_id"]) for row in existing}
    inserted = 0
    for role in roles:
        code = role.get("code")
        if code not in ROLE_PERMISSION_KEYS:
            continue
        wanted_keys = ROLE_PERMISSION_KEYS[code]
        keys = list(perm_by_key) if wanted_keys is None else sorted(wanted_keys)
        wanted_perm_ids = {perm_by_key[k] for k in keys if k in perm_by_key}

        if wanted_keys is not None:
            stale_ids = [pid for (rid, pid) in have if rid == role["id"] and pid not in wanted_perm_ids]
            for stale_pid in stale_ids:
                await supabase_client.delete(
                    "role_permissions",
                    {"tenant_id": f"eq.{tenant_id}", "role_id": f"eq.{role['id']}", "permission_id": f"eq.{stale_pid}"},
                    use_service_role=True,
                )
                have.discard((role["id"], stale_pid))

        for permission_id in sorted(wanted_perm_ids):
            pair = (role["id"], permission_id)
            if pair in have:
                continue
            await supabase_client.insert(
                "role_permissions",
                {"tenant_id": tenant_id, "role_id": role["id"], "permission_id": permission_id},
                use_service_role=True,
            )
            have.add(pair)
            inserted += 1
    return inserted
