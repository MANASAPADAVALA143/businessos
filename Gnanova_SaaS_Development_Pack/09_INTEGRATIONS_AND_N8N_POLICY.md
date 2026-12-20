# 9. Integrations and n8n Policy

## 9.1 Core principle
n8n is **optional integration infrastructure**, not a required foundation for the SaaS and not the source of truth for business transactions.

The Master Development Prompt asks for at least one working n8n workflow for HR and one for Sales in its prototype context. This requirement should be assessed against the current application and product-owner approval. Do not introduce n8n into core domain logic simply to satisfy a tooling preference.

## 9.2 What belongs in application backend
Keep these inside authoritative backend/domain services:
- Sales order creation/conversion and pricing validation.
- Stock reservation, receipts, dispatch and stock ledger.
- Leave approval and leave balance updates.
- Payroll validation and journal draft handoff.
- Journal validation/posting.
- Approval decisions and permission checks.
- Idempotency and transactional state changes.

## 9.3 Appropriate n8n use cases
- Non-critical external notifications after a committed business event.
- Scheduled external data sync.
- Third-party CRM/HRMS/ERP adapter workflows.
- Approved email/WhatsApp delivery in test mode or later production mode.
- Simple integration glue where retry/status can be observed.
- Prototype workflow demonstrations requested by the Master Development Prompt.

## 9.4 Integration architecture
Application backend → transactional outbox → integration worker/adapter → optional n8n webhook/workflow → external system.
n8n result returns through authenticated callback or polling adapter. Backend validates the callback and records integration run. Never let a workflow directly mutate core tables without domain-service validation.

## 9.5 Required controls
- Per-tenant integration configuration and status.
- Secrets stored in approved secret store, never in workflow exports/source control.
- Authenticated webhook signatures or equivalent.
- Idempotency and event IDs.
- Retry with bounded policy; dead-letter and manual replay.
- Execution logs and correlation IDs.
- Rate limits and timeouts.
- Clear `Simulated` vs `Live` status.
- No live messaging, customer connection or paid API use without explicit approval.

## 9.6 Prototype acceptance
If approved and technically appropriate:
- One HR workflow triggered by a safe demo event.
- One Sales workflow triggered by a safe demo event.
- Demonstrate success, failure, retry and execution log.
- Use synthetic data and test delivery only.
- Confirm n8n is not needed for the core transaction to remain correct.
