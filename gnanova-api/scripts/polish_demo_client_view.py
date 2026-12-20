"""Polish the local demo tenant so a client sees company-like data.

DEV / STAGING ONLY. Never prints secrets.
"""

from __future__ import annotations

import asyncio
import sys
import uuid
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.config import get_settings
from app.core.supabase_client import supabase_client

DEMO_TENANT_ID = "11111111-1111-4111-8111-111111111111"

LEAD_NAMES = [
    "Aarohi Electricals",
    "Narmada Traders",
    "Konkan Switchgear",
    "Deccan Cable House",
    "Sahyadri Industrial",
    "Malabar Tools",
    "Godavari Controls",
    "Vindhya Hardware",
]
LEAVE_REASONS = ["Family function", "Medical appointment", "Personal work", "Festival travel"]
EXPENSE_DESCRIPTIONS = [
    "Warehouse freight",
    "Office rent",
    "Power and utilities",
    "ERP subscription",
    "Sales travel",
    "Equipment maintenance",
]
DOC_FILES = {
    "Employee Handbook 2026": [
        "Employee Handbook 2026",
        "Gnanova Demo Traders",
        "Working hours: 9:30 AM to 6:30 PM, Monday to Saturday.",
        "Leave requests must be submitted before the start date.",
        "Expense claims need bills and manager review.",
    ],
    "Leave & Attendance Policy": [
        "Leave & Attendance Policy",
        "Casual Leave: 12 days",
        "Sick Leave: 10 days",
        "Earned Leave: 15 days",
        "Attendance is marked daily. Late arrival after 10:00 AM is recorded.",
    ],
    "Travel & Expense Policy": [
        "Travel & Expense Policy",
        "Local travel is reimbursed against bills.",
        "Outstation travel needs prior manager approval.",
        "Claims above INR 10,000 go to Finance review.",
    ],
}


def _pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _simple_pdf(lines: list[str]) -> bytes:
    content_lines = ["BT", "/F1 12 Tf", "72 740 Td"]
    for idx, line in enumerate(lines):
        if idx:
            content_lines.append("0 -18 Td")
        content_lines.append(f"({_pdf_escape(line)}) Tj")
    content_lines.append("ET")
    stream = "\n".join(content_lines).encode("latin-1", "replace")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for idx, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out.extend(f"{idx} 0 obj\n".encode("ascii"))
        out.extend(obj)
        out.extend(b"\nendobj\n")
    xref_at = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        out.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n".encode("ascii")
    )
    return bytes(out)


def _clean_title(title: str) -> str:
    return title.replace(" (Synthetic)", "").replace("(Synthetic)", "").strip()


async def _owner_and_requester() -> tuple[str, str]:
    memberships = await supabase_client.select(
        "memberships",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "status": "eq.active", "select": "user_id,is_owner"},
        use_service_role=True,
    )
    owner_id = next((m["user_id"] for m in memberships if m.get("is_owner")), None)
    if not owner_id:
        raise SystemExit("Demo tenant owner membership was not found.")

    profiles = await supabase_client.select(
        "user_profiles",
        params={"email": "eq.demo.procurement@gnanova.app", "select": "id,email"},
        use_service_role=True,
    )
    requester_id = profiles[0]["id"] if profiles else owner_id
    if requester_id == owner_id:
        members = await supabase_client.select(
            "memberships",
            params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "status": "eq.active", "is_owner": "eq.false", "select": "user_id", "limit": "1"},
            use_service_role=True,
        )
        if members:
            requester_id = members[0]["user_id"]
    return str(owner_id), str(requester_id)


async def polish_labels() -> dict[str, int]:
    counts = {"leads": 0, "leaves": 0, "expenses": 0, "documents": 0, "quotations": 0}

    leads = await supabase_client.select(
        "leads",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,company_name,notes,email"},
        use_service_role=True,
    )
    for idx, lead in enumerate(leads, start=1):
        company = str(lead.get("company_name") or "")
        notes = str(lead.get("notes") or "")
        email = str(lead.get("email") or "")
        if "Synthetic" not in company and "[FULL_SEED]" not in notes and "synthetic-prospect" not in email:
            continue
        number = "".join(ch for ch in company if ch.isdigit()) or f"{idx:02d}"
        new_company = f"{LEAD_NAMES[(idx - 1) % len(LEAD_NAMES)]} #{number[-2:]}"
        await supabase_client.update(
            "leads",
            {"tenant_id": f"eq.{DEMO_TENANT_ID}", "id": f"eq.{lead['id']}"},
            {
                "company_name": new_company,
                "notes": notes.replace("[FULL_SEED]", "").replace("Seeded prospect for Sales Agent & Marketing attribution", "Inbound prospect for distributor follow-up").strip(),
                "email": email.replace("@synthetic-prospect.example", "@prospect.example"),
            },
            use_service_role=True,
        )
        counts["leads"] += 1

    leaves = await supabase_client.select(
        "leave_requests",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,reason"},
        use_service_role=True,
    )
    for idx, leave in enumerate(leaves, start=1):
        reason = str(leave.get("reason") or "")
        if "Synthetic" not in reason and "[FULL_SEED]" not in reason:
            continue
        await supabase_client.update(
            "leave_requests",
            {"tenant_id": f"eq.{DEMO_TENANT_ID}", "id": f"eq.{leave['id']}"},
            {"reason": LEAVE_REASONS[(idx - 1) % len(LEAVE_REASONS)]},
            use_service_role=True,
        )
        counts["leaves"] += 1

    expenses = await supabase_client.select(
        "expenses",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,description,expense_number"},
        use_service_role=True,
    )
    for expense in expenses:
        description = str(expense.get("description") or "")
        if "Synthetic" not in description:
            continue
        number = str(expense.get("expense_number") or "1")
        digits = "".join(ch for ch in number if ch.isdigit()) or "1"
        await supabase_client.update(
            "expenses",
            {"tenant_id": f"eq.{DEMO_TENANT_ID}", "id": f"eq.{expense['id']}"},
            {"description": EXPENSE_DESCRIPTIONS[(int(digits) - 1) % len(EXPENSE_DESCRIPTIONS)]},
            use_service_role=True,
        )
        counts["expenses"] += 1

    quotations = await supabase_client.select(
        "quotations",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,notes"},
        use_service_role=True,
    )
    for quote in quotations:
        notes = str(quote.get("notes") or "")
        if "Synthetic" not in notes and "[FULL_SEED]" not in notes:
            continue
        await supabase_client.update(
            "quotations",
            {"tenant_id": f"eq.{DEMO_TENANT_ID}", "id": f"eq.{quote['id']}"},
            {"notes": "Distributor quotation for review"},
            use_service_role=True,
        )
        counts["quotations"] += 1

    documents = await supabase_client.select(
        "documents",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,title"},
        use_service_role=True,
    )
    for doc in documents:
        title = str(doc.get("title") or "")
        cleaned = _clean_title(title)
        if cleaned == title:
            continue
        await supabase_client.update(
            "documents",
            {"tenant_id": f"eq.{DEMO_TENANT_ID}", "id": f"eq.{doc['id']}"},
            {"title": cleaned},
            use_service_role=True,
        )
        counts["documents"] += 1

    return counts


async def attach_document_files(owner_id: str) -> int:
    settings = get_settings()
    documents = await supabase_client.select(
        "documents",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,title,bucket_name,current_version_id"},
        use_service_role=True,
    )
    versions = await supabase_client.select(
        "document_versions",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,document_id,storage_key"},
        use_service_role=True,
    )
    versioned = {row["document_id"] for row in versions if row.get("storage_key")}
    attached = 0
    headers = {
        "apikey": settings.supabase_service_role_key,
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
        "Content-Type": "application/pdf",
        "x-upsert": "true",
    }

    async with httpx.AsyncClient(timeout=20.0) as client:
        for doc in documents:
            title = _clean_title(str(doc.get("title") or "Document"))
            if doc["id"] in versioned and doc.get("current_version_id"):
                continue
            lines = DOC_FILES.get(title) or [title, "Gnanova Demo Traders company document."]
            body = _simple_pdf(lines)
            filename = title.lower().replace(" & ", "-").replace(" ", "-") + ".pdf"
            storage_key = f"{DEMO_TENANT_ID}/employee-documents/{uuid.uuid4()}_{filename}"
            bucket = doc.get("bucket_name") or "employee-documents"
            resp = await client.post(
                f"{settings.supabase_url.rstrip('/')}/storage/v1/object/{bucket}/{storage_key}",
                headers=headers,
                content=body,
            )
            if resp.status_code >= 400:
                detail = (resp.text or "")[:240].replace("\n", " ")
                raise SystemExit(f"Could not upload demo document file ({resp.status_code}): {detail}")
            version = await supabase_client.insert(
                "document_versions",
                {
                    "tenant_id": DEMO_TENANT_ID,
                    "document_id": doc["id"],
                    "version_number": 1,
                    "storage_key": storage_key,
                    "original_filename": filename,
                    "mime_type": "application/pdf",
                    "file_size_bytes": len(body),
                    "uploaded_by": owner_id,
                    "scan_status": "skipped",
                },
                use_service_role=True,
            )
            await supabase_client.update(
                "documents",
                {"tenant_id": f"eq.{DEMO_TENANT_ID}", "id": f"eq.{doc['id']}"},
                {"current_version_id": version["id"], "title": title},
                use_service_role=True,
            )
            attached += 1
    return attached


async def ensure_pending_approval(requester_id: str) -> str:
    pending = await supabase_client.select(
        "approval_requests",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "decision": "eq.pending", "select": "id"},
        use_service_role=True,
    )
    if pending:
        return f"already_pending={len(pending)}"

    definitions = await supabase_client.select(
        "workflow_definitions",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,workflow_key,entity_type", "limit": "20"},
        use_service_role=True,
    )
    definition = next((d for d in definitions if d.get("workflow_key") == "purchase_order_approval"), None) or (definitions[0] if definitions else None)
    if not definition:
        definition = await supabase_client.insert(
            "workflow_definitions",
            {
                "tenant_id": DEMO_TENANT_ID,
                "workflow_key": "purchase_order_approval",
                "name": "Purchase Order Approval",
                "entity_type": "purchase_order",
                "requires_maker_checker": True,
                "status": "active",
            },
            use_service_role=True,
        )

    orders = await supabase_client.select(
        "purchase_orders",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "select": "id,po_number", "limit": "1"},
        use_service_role=True,
    )
    if not orders:
        return "no_purchase_order"
    entity_id = orders[0]["id"]

    roles = await supabase_client.select(
        "roles",
        params={"tenant_id": f"eq.{DEMO_TENANT_ID}", "code": "eq.finance_manager", "select": "id"},
        use_service_role=True,
    )
    role_id = roles[0]["id"] if roles else None

    instance = await supabase_client.insert(
        "workflow_instances",
        {
            "tenant_id": DEMO_TENANT_ID,
            "definition_id": definition["id"],
            "entity_type": definition.get("entity_type") or "purchase_order",
            "entity_id": entity_id,
            "requester_user_id": requester_id,
            "current_step_order": 1,
            "status": "pending",
        },
        use_service_role=True,
    )
    step = await supabase_client.insert(
        "approval_steps",
        {
            "tenant_id": DEMO_TENANT_ID,
            "workflow_instance_id": instance["id"],
            "step_order": 1,
            "step_name": "Finance Manager Review",
            "approver_role_id": role_id,
            "status": "active",
        },
        use_service_role=True,
    )
    approval = await supabase_client.insert(
        "approval_requests",
        {
            "tenant_id": DEMO_TENANT_ID,
            "workflow_instance_id": instance["id"],
            "approval_step_id": step["id"],
            "requester_user_id": requester_id,
            "assigned_role_id": role_id,
            "requires_maker_checker": True,
            "decision": "pending",
            "decision_comment": "Purchase order above INR 50,000 needs finance review.",
        },
        use_service_role=True,
    )
    return f"created={approval['id'][:8]}"


async def main() -> int:
    owner_id, requester_id = await _owner_and_requester()
    labels = await polish_labels()
    files = await attach_document_files(owner_id)
    approval = await ensure_pending_approval(requester_id)
    print(
        "POLISH "
        f"leads={labels['leads']} leaves={labels['leaves']} expenses={labels['expenses']} "
        f"quotations={labels['quotations']} documents={labels['documents']} "
        f"files={files} approval={approval}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
