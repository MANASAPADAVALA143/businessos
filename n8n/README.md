# Gnanova n8n Workflows

Importable n8n workflow definitions calling the live Gnanova FastAPI backend (all tenant-scoped and RBAC-enforced).

## Workflows
- `workflows/hr-leave-approval-workflow.json` — Weekday 10:00 AM trigger checking `/api/v1/hr/attendance/summary` and drafting an HR exception digest via the HR AI Agent.
- `workflows/sales-lead-followup-workflow.json` — Webhook receiver that creates a deduplicated lead via `POST /api/v1/sales/leads` and queues a follow-up draft via the Sales AI Agent.

## Required Environment Variables in n8n
- `GNANOVA_API_URL` (e.g. `http://localhost:8000`)
- `GNANOVA_API_TOKEN` (valid Supabase JWT for a tenant member with the required permissions)
- `GNANOVA_TENANT_ID` (target workspace UUID)

## Note
All AI-drafted actions remain gated by Gnanova's human-in-the-loop review queue (`L0–L2`). Gnanova's built-in in-process asyncio engine continues to run without requiring n8n.
