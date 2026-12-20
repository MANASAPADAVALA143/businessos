# 11. Delivery Plan, Governance and Definition of Done

## 11.1 Sprint 0 deliverables
- Repository and environment inventory.
- Existing module capability matrix.
- Existing schema/entity map.
- Architecture diagram and data-flow diagram.
- Product scope and exclusions approved.
- Logical ERD mapped to current schema.
- Permission matrix and tenant threat model.
- API/domain contracts.
- State machine definitions.
- Integration inventory and n8n decision.
- Dev/staging strategy and safe environment configuration.
- Initial test plan and risk register.

## 11.2 Implementation cadence
For each vertical slice:
1. Confirm user story and acceptance criteria.
2. Inspect existing reusable UI/service/entity.
3. Design schema/API/state transition.
4. Implement migration only after review.
5. Implement backend validation/authorization/transaction.
6. Implement UI and error states.
7. Add audit and observability.
8. Add unit/integration/API/E2E tests.
9. Demonstrate with synthetic data.
10. Record limitations and obtain review.

## 11.3 Definition of Ready
A story is ready only when it has:
- Actor and user problem.
- Preconditions and happy path.
- Alternate/failure paths.
- Data ownership and source of truth.
- Permission requirements.
- State transition and audit requirements.
- Acceptance criteria and tests.
- Dependencies and risk.
- Mock/live status for integrations.

## 11.4 Definition of Done
A feature is done only when:
- It uses a real backend service and persistent data.
- Server validates input and business rules.
- Tenant and permission checks are enforced.
- State transitions are legal and concurrency-safe.
- Duplicate execution is controlled where needed.
- Audit trail exists for consequential actions.
- Loading, empty, success and failure UI states exist.
- Tests cover success, failure, authorization and duplicate/race cases.
- Observability and useful error messages exist.
- Documentation and known limitations are updated.
- Demonstrated end-to-end using synthetic data.

## 11.5 Required reports from Antigravity
At the end of each milestone, provide:
- Files/components changed.
- Existing components reused.
- Database migrations and rollback plan.
- API endpoints/contracts added or changed.
- Tests run and results.
- Screens/workflows demonstrated.
- Simulated vs implemented functionality.
- Known bugs and risks.
- Decisions requiring product-owner approval.

## 11.6 Product-owner approval gates
Approval required before:
- New repo/database/Supabase project/storage bucket.
- Changing tech stack or major architecture.
- Destructive migration or data backfill.
- Production deployment, DNS or production configuration.
- Live customer/employee data.
- Paid API/cloud service use.
- Live messaging, payments, payroll or statutory submissions.
- Raising agent autonomy above approved level.
- Modifying another Gnanova product or shared infrastructure.

## 11.7 Operational readiness
Before production:
- Backup policy and restore drill.
- RPO/RTO targets approved by owner.
- Migration/rollback runbook.
- Incident response and access revocation.
- Monitoring and alert routing.
- Data retention/deletion policy.
- Support escalation and audit access.
