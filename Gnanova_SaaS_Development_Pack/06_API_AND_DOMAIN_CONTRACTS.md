# 6. API and Domain Contracts

This document defines contract expectations, not fixed URLs. Match the existing API conventions after repository inspection.

## 6.1 API conventions
- Version APIs where the existing architecture supports versioning.
- JSON request/response contracts with schema validation.
- Authenticated requests derive actor and tenant from trusted server context.
- Never trust a client-supplied `tenant_id`, `user_id`, role or permission.
- Use consistent error envelope:
  `{ "error": { "code": "VALIDATION_ERROR", "message": "Human-readable summary", "details": [], "correlation_id": "..." } }`
- Use pagination: `items`, `next_cursor` or `page/limit/total`; choose one consistent convention.
- Mutating commands accept an idempotency key where duplicate execution is harmful.
- Return current resource version/state to support optimistic concurrency.

## 6.2 Representative resource groups
- `/auth/*` — delegated to existing auth provider.
- `/companies`, `/branches`, `/departments`, `/warehouses`
- `/users`, `/roles`, `/permissions`, `/memberships`
- `/customers`, `/vendors`, `/items`
- `/leads`, `/opportunities`, `/follow-ups`
- `/quotations`, `/sales-orders`, `/dispatches`, `/sales-invoices`, `/receipts`
- `/purchase-requisitions`, `/purchase-orders`, `/goods-receipts`
- `/inventory/availability`, `/inventory/movements`, `/inventory/reservations`
- `/finance/journals`, `/finance/ar`, `/finance/ap`, `/finance/reports`
- `/hr/employees`, `/hr/attendance`, `/hr/leave`, `/hr/expenses`, `/hr/payroll-imports`
- `/workflows`, `/approvals`
- `/documents`, `/document-extractions`
- `/agents/runs`, `/agents/runs/{id}/approve`, `/agents/runs/{id}/execute`
- `/integrations`, `/integrations/{id}/runs`

## 6.3 Command/query separation
Queries read authorized state. Commands perform validated state transitions. Avoid generic endpoints that let clients patch arbitrary status fields.

Example command contracts:
- `POST /quotations/{id}/submit`
- `POST /quotations/{id}/approve`
- `POST /quotations/{id}/convert-to-order`
- `POST /sales-orders/{id}/reserve`
- `POST /dispatches/{id}/dispatch`
- `POST /hr/leave-requests/{id}/approve`
- `POST /hr/payroll-imports/{id}/validate`
- `POST /finance/journals/{id}/post`

## 6.4 Domain invariants
- Quotation conversion cannot create more than one active order from the same accepted quotation unless explicitly supported.
- Stock reservation cannot exceed available stock under the configured policy.
- Dispatch quantity cannot exceed picked/allocated quantity.
- Invoice quantity cannot exceed eligible fulfilled quantity unless policy explicitly permits.
- Receipt allocation cannot exceed receipt amount or invoice outstanding.
- Journal debits equal credits before posting.
- Posted journal belongs to an open accounting period and valid accounts.
- Approval decision is valid only for the current pending task/version and authorized approver.
- Payroll batch cannot hand off until required validation exceptions are resolved or explicitly waived by an authorized reviewer.
- HR agent cannot expose compensation to unauthorized roles.
- Agent action rechecks user permissions and business policy at execution time.

## 6.5 Events
Use versioned domain events, e.g.:
- `sales.quotation.approved.v1`
- `sales.order.confirmed.v1`
- `inventory.stock.received.v1`
- `inventory.stock.reserved.v1`
- `delivery.dispatch.completed.v1`
- `finance.invoice.posted.v1`
- `hr.leave.approved.v1`
- `hr.payroll.validated.v1`
- `workflow.approval.completed.v1`

Event envelope should include event ID, tenant ID, event type/version, aggregate ID, occurred-at, correlation ID and minimal payload. Do not publish secrets or unnecessary PII.

## 6.6 Import/export contracts
- CSV/XLSX import has preview, field mapping, validation report, duplicate detection and explicit commit.
- Invalid rows are not silently dropped.
- Store import batch, source file reference, actor, row outcomes and error details.
- Export is permission-checked, tenant-scoped, logged and protected against formula injection in spreadsheet cells.
