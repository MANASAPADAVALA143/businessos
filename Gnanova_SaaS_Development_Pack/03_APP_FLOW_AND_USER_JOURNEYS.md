# 3. Application Flow and User Journeys

## 3.1 High-level app map
Public site → Demo/contact lead → Login → Tenant selection (only if user belongs to multiple tenants) → Business Command Centre → role-filtered navigation → module workspace → record detail → permitted action → approval/task → audit timeline.

## 3.2 Authentication and onboarding
1. User opens login.
2. Auth provider validates credentials/session.
3. Backend resolves active user and tenant memberships.
4. User selects an authorized tenant if needed.
5. Backend loads permissions, company configuration and navigation capabilities.
6. User lands on dashboard.
7. No tenant membership means deny access; never infer tenant from a client-provided ID.
8. Tenant admin invites user → invitation accepted → role assigned → access logged.

## 3.3 Sales-to-cash flow
Lead created/imported → duplicate check → salesperson assigned → qualification → opportunity → quotation draft → pricing/discount validation → approval if threshold exceeded → approved quotation → sales order → stock availability check → reservation → pick list → picked/packed → dispatch → invoice → AR open item → receipt allocation → balance updated.
Failure paths:
- Duplicate lead: show possible match; do not silently merge.
- Discount over threshold: block conversion until approval.
- Insufficient stock: show available/reserved quantities; allow backorder/partial fulfilment only if configured.
- Duplicate invoice/receipt: idempotency and unique source constraints prevent duplicate posting.
- Dispatch failure: retain order state and explain retry/reconciliation path.

## 3.4 Procure-to-stock flow
Purchase request → validation/budget/cost-centre check → approval → RFQ/vendor quote comparison (optional per policy) → PO → partial/full goods receipt → quality/quantity discrepancy → stock ledger receipt → supplier invoice matching → AP workflow.
Failure paths: over-receipt, duplicate receipt, inactive vendor, unapproved PO, price mismatch.

## 3.5 Inventory flow
Item/UOM setup → warehouse setup → opening balance via controlled import → stock movements → derived on-hand/reserved/available/in-transit → stock count → variance review → approved adjustment → audit event.
Never edit ledger rows to fix stock. Use reversal/correction movements with references.

## 3.6 Finance flow
Operational source document → finance mapping → journal draft → validation (balanced, open period, valid accounts, source reference) → approval → post through one authoritative finance service → ledger/report refresh. Corrections use reversal entries; posted journals are not silently edited/deleted.

## 3.7 HR workflows
### Leave
Employee request → policy validation → manager/HR approval → leave balance update transactionally → attendance calendar update → employee notification (mock unless approved) → audit event.
### Attendance
CSV/manual import → row validation → duplicate detection → exception queue → authorized correction request → approval if required → monthly summary.
### Payroll intelligence
Payroll CSV/XLSX import → employee ID mapping → duplicate/missing/invalid checks → inactive employee check → variance flags → HR review → payroll summary → journal draft → Finance approval/posting. No payment or statutory filing.
### Expense claim
Employee claim + receipt → manager approval → Finance review → expense record/handover → journal draft if applicable.

## 3.8 Agent interaction flow
User request → identity/tenant/permissions resolved by backend → intent classification → approved tool selection → scoped read queries → source record retrieval → answer/draft with citations → if write action: show preview + impact + required approver → explicit user confirmation → backend policy/permission recheck → execute idempotent command → return result → log full run and source references.
If agent lacks permission, data or confidence: refuse action or ask for human review; never fabricate.

## 3.9 Approval inbox
Task list → task detail with source transaction and policy reason → approve/reject/return/delegate if authorized → concurrency/version check → state transition → audit event → requester/next approver notified.
Approver cannot approve own transaction when maker-checker policy prohibits it.

## 3.10 Dashboard drill-down
Every KPI must have:
- Explicit metric definition and date range.
- Source query/service.
- Tenant and permission filters.
- Empty/loading/error states.
- Click-through to the filtered records used in the calculation.
- Reconciliation test against source data.
No hard-coded KPI numbers.

## 3.11 Navigation and UX requirements
- Hide or disable unavailable capabilities with a clear status; do not present dead links.
- Consistent list, detail, create/edit, filter, export and activity patterns.
- Every mutation has validation, confirmation where consequential, success/error feedback and audit trail.
- Forms preserve safe draft state on validation failure.
- Use accessible labels, keyboard focus, responsive layouts and readable data tables.
