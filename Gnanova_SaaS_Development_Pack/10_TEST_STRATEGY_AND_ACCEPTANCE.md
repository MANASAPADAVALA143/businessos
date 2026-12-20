# 10. Test Strategy and Acceptance Criteria

## 10.1 Test pyramid
- Unit: domain calculations, validators, state transitions, permission policy.
- Integration: database constraints, transactions, repositories, RLS/policies, event/outbox.
- API: auth, tenant scoping, validation, idempotency, error contracts.
- Workflow: full sales, procurement, inventory, finance and HR journeys.
- UI/E2E: real user journeys, role-specific screens, loading/error/empty states.
- Security: tenant isolation, object authorization, prompt injection, file access.
- Performance: realistic data volumes and concurrent stock/approval operations.
- Recovery: worker retry, event replay, backup restore, migration rollback.

## 10.2 Required business acceptance tests
### Sales
- Import 30+ synthetic leads.
- Assign lead and record activity.
- Qualify opportunity and prepare follow-up draft.
- Create quotation, apply discount threshold and route for approval.
- Approve quotation and convert exactly once to sales order.
- Check stock, reserve, pick, dispatch and invoice eligible quantities.
- Verify AR balance and receipt allocation.

### HR
- Seed 20–30 synthetic employee records.
- Import attendance and detect missing/duplicate/invalid rows.
- Submit and approve leave; verify balance updates exactly once.
- Import payroll register and detect unknown employee, duplicate, missing component, invalid amount, unusual variation and inactive employee.
- Produce department-wise cost and payroll journal draft.
- Verify Finance review/posting uses existing finance authority; no payment occurs.
- Ask HR policy question and verify answer cites source section.

### Cross-department
- Payroll flows HR → Finance.
- Approved expenses flow to Finance review.
- Sales order connects to Inventory.
- Dispatch updates stock ledger.
- Invoice updates AR.
- Receipt updates outstanding balance.
- Lead source/campaign attribution retained.
- Dashboard values reconcile with source records.

### AI
- HR Agent answers only from authorized records.
- Sales Agent identifies stale follow-ups from real records.
- Agent provides source record references.
- Agent prepares draft without sending.
- Unauthorized user cannot access compensation or invoke restricted tools.
- Prompt injection in a document cannot bypass policy.
- Tool timeout or failure is shown as incomplete, not success.

## 10.3 Data integrity tests
- Duplicate request with same idempotency key does not duplicate side effects.
- Concurrent reservations cannot oversell stock.
- Concurrent approvals cannot produce conflicting outcomes.
- Posted journal balances and cannot be edited/deleted.
- Reversal produces traceable compensating entry.
- Stock correction produces a new movement, never overwrites history.
- Receipt allocation cannot exceed receipt or invoice outstanding.

## 10.4 UI acceptance
Every screen has loading, empty, error and success states.
Every action has validation and appropriate confirmation.
Every KPI drills down to the filtered source records.
No dead buttons, fake counters or misleading mock integrations.
Responsive and keyboard-accessible critical flows.

## 10.5 Release gate
No release candidate if:
- Critical/high security defect remains.
- Cross-tenant test fails.
- Financial or inventory reconciliation fails.
- Core flow depends on static/mock data while presented as live.
- Backup restore or migration rollback has not been tested where applicable.
- Known limitations are hidden from product owner.
