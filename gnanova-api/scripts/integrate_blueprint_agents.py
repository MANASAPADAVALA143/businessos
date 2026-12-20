"""Integrate the full blueprint AI agent set for the local demo tenant.

Adds the CFO, Procurement, Inventory, Collections, and Document agents
(plus ensures Business Orchestrator / Sales / HR exist) with active L2
governance policies, and grants agents.read to the Procurement Manager,
Warehouse Manager, and Approver roles so those teams can use their agents.

DEV / DEMO ONLY. Idempotent. Never prints secrets.

NOTE: Collections runs under the finance DB domain because
ai_agents.agent_domain has no 'collections' CHECK value in the schema.
It is resolved by agent_key (collections_agent) in app/api/agents.py.
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.supabase_client import supabase_client

DEMO_TENANT_ID = "11111111-1111-4111-8111-111111111111"

AGENTS = [
    ("business_orchestrator", "Business Orchestrator", "orchestrator", "Cross-department planner: routes questions to specialist agents and ranks actions by urgency and money impact."),
    ("sales_agent", "Sales Agent", "sales", "Queries live leads, pipeline, follow-ups, and overdue AR."),
    ("hr_assistant", "HR Assistant", "hr", "Queries attendance, leave policies, and validates payroll drafts."),
    ("cfo_agent", "CFO Agent", "finance", "Cash position, payables/receivables pressure, expenses, and posted-journal profit summary."),
    ("procurement_agent", "Procurement Agent", "procurement", "Open requisitions, purchase orders, vendor concentration, and supplier-invoice match exceptions."),
    ("inventory_agent", "Inventory Agent", "inventory", "Available stock, low-stock replenishment, stock movements, slow-moving ageing, counts and adjustments."),
    ("collections_agent", "Collections Agent", "finance", "Ageing-bucketed overdue receivables worklist and payment-reminder drafts for human review."),
    ("document_agent", "Document Agent", "documents", "Document register, classification, versions, and missing-file exceptions. OCR text extraction is not enabled."),
]

AGENT_READ_ROLES = ("procurement_manager", "warehouse_manager", "approver")


async def main() -> None:
    created_agents = 0
    existing_agents = 0
    created_policies = 0

    for agent_key, name, domain, description in AGENTS:
        existing = await supabase_client.select(
            "ai_agents",
            params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "agent_key": f"eq.{agent_key}", "select": "id", "limit": "1"},
            use_service_role=True,
        )
        if existing:
            agent_id = existing[0]["id"]
            existing_agents += 1
        else:
            agent = await supabase_client.insert(
                "ai_agents",
                {
                    "tenant_id": DEMO_TENANT_ID,
                    "agent_key": agent_key,
                    "name": name,
                    "agent_domain": domain,
                    "description": description,
                },
                use_service_role=True,
            )
            agent_id = agent["id"]
            created_agents += 1

        policies = await supabase_client.select(
            "agent_policies",
            params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "agent_id": f"eq.{agent_id}", "is_active": "eq.true", "select": "id", "limit": "1"},
            use_service_role=True,
        )
        if not policies:
            await supabase_client.insert(
                "agent_policies",
                {
                    "tenant_id": DEMO_TENANT_ID,
                    "agent_id": agent_id,
                    "policy_version": 1,
                    "max_autonomy_level": "L2",
                    "kill_switch_enabled": False,
                },
                use_service_role=True,
            )
            created_policies += 1

    granted = 0
    permissions = await supabase_client.select(
        "permissions",
        params={"key": "eq.agents.read", "select": "id", "limit": "1"},
        use_service_role=True,
    )
    if permissions:
        permission_id = permissions[0]["id"]
        roles = await supabase_client.select(
            "roles",
            params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,code"},
            use_service_role=True,
        )
        roles_by_code = {r.get("code"): r["id"] for r in roles}
        for code in AGENT_READ_ROLES:
            role_id = roles_by_code.get(code)
            if not role_id:
                continue
            existing_links = await supabase_client.select(
                "role_permissions",
                params={
                    "tenant_id": f"eq.{DEMO_TENANT_ID}",
                    "role_id": f"eq.{role_id}",
                    "permission_id": f"eq.{permission_id}",
                    "select": "id",
                    "limit": "1",
                },
                use_service_role=True,
            )
            if not existing_links:
                await supabase_client.insert(
                    "role_permissions",
                    {"tenant_id": DEMO_TENANT_ID, "role_id": role_id, "permission_id": permission_id},
                    use_service_role=True,
                )
                granted += 1

    print(f"agents_created={created_agents} agents_existing={existing_agents} policies_created={created_policies} agents_read_granted={granted}")


if __name__ == "__main__":
    asyncio.run(main())
