# 2. Scope, Priorities and Release Plan

## Release 0 — Discovery / no-code-change gate
**Goal:** Know what exists before changing it.
- Inspect repo, branch, framework, packages, build scripts, backend, migrations, database schema, auth, storage, RLS, existing modules, agent framework, n8n workflows, CI/CD and deployments.
- Build module inventory: working / partial / mock / absent.
- Map current schema to logical data model.
- Identify duplicate entities and integration points.
- Identify repository/database instruction conflict and request product-owner decision.
- Deliver architecture proposal, change plan, risks and estimates.
**Exit:** Product owner accepts plan; no unresolved destructive decision.

## Release 1 — Foundation and existing-module hardening
- Auth/session lifecycle and tenant membership audit.
- Company/branch/department/warehouse configuration.
- RBAC and permission checks.
- Audit log, document access, numbering/configuration.
- Common list/detail/form patterns, error/loading/empty states.
- API error contract and correlation IDs.
**Exit:** tenant isolation and role tests pass.

## Release 2 — Trading & Distribution transaction spine
Build one process completely:
1. Item/customer/vendor masters.
2. Purchase requisition → approval → purchase order → goods receipt.
3. Stock ledger and availability.
4. Lead/opportunity → quotation → approval → sales order.
5. Reservation → pick → dispatch → invoice.
6. Receipt → AR outstanding update.
**Exit:** end-to-end demo with source references and reconciled quantities/balances.

## Release 3 — Procurement and finance foundation
- AP/supplier invoices and source linkage.
- Chart of accounts and accounting period.
- Journal draft/review/post/reversal using existing finance posting service.
- AR/AP ageing, trial balance and basic P&L.
**Exit:** balanced journal tests and source-to-ledger traceability.

## Release 4 — HR Assistant
- Employee directory and restricted compensation fields.
- Recruitment pipeline.
- Attendance and leave workflows.
- Expense claims.
- Payroll register import, validation, variance, journal draft.
- HR policy assistant with document citations.
- HR chat and activity history.
**Exit:** payroll-to-finance handoff tested; no payment execution.

## Release 5 — Sales Agent
- Lead/customer/opportunity workflows.
- Follow-up workspace and draft communications.
- Quotation assistant and approvals.
- Customer intelligence and forecast estimates.
- Sales chat with source records.
**Exit:** sales-to-inventory/finance connectivity tested.

## Release 6 — Cross-department integration and automation
- HR → Finance.
- Sales → Inventory → Delivery → Finance.
- Marketing attribution.
- HR → Operations.
- Integration registry, CSV adapters, sample API adapters, execution logs.
- n8n workflows only where useful and approved.
**Exit:** all cross-department acceptance scenarios pass.

## Release 7 — Hardening and release candidate
- Security review, tenant isolation, permission matrix tests.
- Performance/load test based on expected usage.
- Backup/restore drill and migration rollback rehearsal.
- Accessibility and responsive QA.
- Monitoring, alerting, support/admin runbooks.
- UAT and known-issues register.
**Exit:** release checklist approved.

## Priority labels
- P0: security, data integrity, transaction correctness, tenant isolation, auth, audit.
- P1: core sales/procurement/inventory/finance and HR/Sales workflows in approved release.
- P2: reporting enhancements, document extraction, integration breadth.
- P3: additional industry packs, advanced forecasting, broad autonomy.

## Scope control
A new feature requires: user problem, actor, workflow, data ownership, permission, state transitions, acceptance criteria, dependencies, risk, tests and release priority. Do not add a module because a navigation item exists.
