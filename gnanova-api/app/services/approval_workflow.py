from __future__ import annotations

from datetime import datetime, timezone

from app.core.security import AuthContext
from app.core.supabase_client import supabase_client
from app.services.leave_ledger import apply_leave_decision
from datetime import date
from decimal import Decimal


WORKFLOWS = {
    "quotation": ("quotation_discount_approval", "Quotation Discount Approval"),
    "purchase_order": ("purchase_order_approval", "Purchase Order Approval"),
    "journal_entry": ("journal_posting_approval", "Journal Entry Posting Approval"),
    "leave_request": ("leave_request_approval", "Employee Leave Approval"),
}


async def _ensure_definition(tenant_id: str, entity_type: str) -> dict:
    key, name = WORKFLOWS[entity_type]
    rows = await supabase_client.select(
        "workflow_definitions",
        params={"tenant_id": f"eq.{tenant_id}", "workflow_key": f"eq.{key}", "select": "*", "limit": "1"},
        use_service_role=True,
    )
    if rows:
        return rows[0]
    return await supabase_client.insert(
        "workflow_definitions",
        {
            "tenant_id": tenant_id,
            "workflow_key": key,
            "name": name,
            "entity_type": entity_type,
            "version_number": 1,
            "requires_maker_checker": True,
            "status": "active",
        },
        use_service_role=True,
    )


async def open_approval(ctx: AuthContext, entity_type: str, entity_id: str, reason: str) -> dict | None:
    if entity_type not in WORKFLOWS or not ctx.tenant_id:
        return None
    try:
        return await _open_approval(ctx, entity_type, entity_id, reason)
    except Exception:
        return None


async def _open_approval(ctx: AuthContext, entity_type: str, entity_id: str, reason: str) -> dict | None:
    definition = await _ensure_definition(ctx.tenant_id or "", entity_type)
    instance = await supabase_client.insert(
        "workflow_instances",
        {
            "tenant_id": ctx.tenant_id,
            "definition_id": definition["id"],
            "entity_type": entity_type,
            "entity_id": entity_id,
            "requester_user_id": ctx.user_id,
            "status": "pending",
            "context_snapshot": {"reason": reason},
        },
        use_service_role=True,
    )
    step = await supabase_client.insert(
        "approval_steps",
        {
            "tenant_id": ctx.tenant_id,
            "workflow_instance_id": instance["id"],
            "step_order": 1,
            "step_name": "Manager review",
            "status": "active",
        },
        use_service_role=True,
    )
    return await supabase_client.insert(
        "approval_requests",
        {
            "tenant_id": ctx.tenant_id,
            "workflow_instance_id": instance["id"],
            "approval_step_id": step["id"],
            "requester_user_id": ctx.user_id,
            "requires_maker_checker": True,
            "decision": "pending",
            "decision_comment": reason,
        },
        use_service_role=True,
    )


async def close_related_approval(ctx: AuthContext, entity_type: str, entity_id: str, decision: str, comment: str = "") -> None:
    instances = await supabase_client.select(
        "workflow_instances",
        params={
            "tenant_id": f"eq.{ctx.tenant_id}",
            "entity_type": f"eq.{entity_type}",
            "entity_id": f"eq.{entity_id}",
            "status": "eq.pending",
            "select": "id",
        },
        use_service_role=True,
    )
    now = datetime.now(timezone.utc).isoformat()
    approved = decision == "approved"
    for instance in instances:
        requests = await supabase_client.select(
            "approval_requests",
            params={
                "tenant_id": f"eq.{ctx.tenant_id}",
                "workflow_instance_id": f"eq.{instance['id']}",
                "decision": "eq.pending",
                "select": "id,approval_step_id",
            },
            use_service_role=True,
        )
        for req in requests:
            await supabase_client.update(
                "approval_requests",
                {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{req['id']}"},
                {
                    "decision": "approved" if approved else "rejected",
                    "decided_by_user_id": ctx.user_id,
                    "decision_comment": comment or ("Approved from module page" if approved else "Rejected from module page"),
                    "decided_at": now,
                },
                use_service_role=True,
            )
            if req.get("approval_step_id"):
                await supabase_client.update(
                    "approval_steps",
                    {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{req['approval_step_id']}"},
                    {"status": "approved" if approved else "rejected", "completed_at": now},
                    use_service_role=True,
                )
        await supabase_client.update(
            "workflow_instances",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{instance['id']}"},
            {"status": "approved" if approved else "rejected", "completed_at": now},
            use_service_role=True,
        )


async def apply_source_decision(ctx: AuthContext, approval: dict, decision: str, comment: str) -> None:
    instances = await supabase_client.select(
        "workflow_instances",
        params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{approval['workflow_instance_id']}", "select": "*", "limit": "1"},
        use_service_role=True,
    )
    if not instances:
        return
    instance = instances[0]
    entity_type = instance.get("entity_type")
    entity_id = instance.get("entity_id")
    now = datetime.now(timezone.utc).isoformat()
    approved = decision == "approved"

    if entity_type == "leave_request":
        rows = await supabase_client.select(
            "leave_requests",
            params={"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{entity_id}", "select": "*", "limit": "1"},
            access_token=ctx.access_token,
        )
        if rows and rows[0].get("status") in {"draft", "submitted"}:
            lr = rows[0]
            await supabase_client.update(
                "leave_requests",
                {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{entity_id}"},
                {
                    "status": "approved" if approved else "rejected",
                    "rejection_reason": None if approved else (comment or "Rejected from approval inbox"),
                    "approver_user_id": ctx.user_id,
                    "decided_at": now,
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
                decision="approved" if approved else "rejected",
                access_token=ctx.access_token,
            )
    elif entity_type == "quotation":
        await supabase_client.update(
            "quotations",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{entity_id}"},
            {"status": "approved" if approved else "rejected", "updated_by": ctx.user_id},
            access_token=ctx.access_token,
        )
    elif entity_type == "purchase_order":
        await supabase_client.update(
            "purchase_orders",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{entity_id}"},
            {
                "status": "approved" if approved else "cancelled",
                "approved_by": ctx.user_id if approved else None,
                "approved_at": now if approved else None,
                "updated_by": ctx.user_id,
            },
            access_token=ctx.access_token,
        )
    elif entity_type == "journal_entry":
        await supabase_client.update(
            "journal_entries",
            {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{entity_id}"},
            {"status": "approved" if approved else "draft", "updated_by": ctx.user_id},
            access_token=ctx.access_token,
        )

    await supabase_client.update(
        "workflow_instances",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{instance['id']}"},
        {"status": "approved" if approved else "rejected", "completed_at": now},
        use_service_role=True,
    )
    await supabase_client.update(
        "approval_steps",
        {"tenant_id": f"eq.{ctx.tenant_id}", "id": f"eq.{approval['approval_step_id']}"},
        {"status": "approved" if approved else "rejected", "completed_at": now},
        use_service_role=True,
    )
