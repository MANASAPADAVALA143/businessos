# 8. AI Agent Design and Governance

## 8.1 Agent roles
- Business Orchestrator: understands intent, routes to specialist agents and consolidates results.
- HR Assistant: employee/attendance/leave/expense/payroll intelligence and policy-document Q&A.
- Sales Agent: lead/opportunity/customer/follow-up/quotation/revenue intelligence.
- CFO, Procurement, Inventory, Collections and Document agents are future/optional roles unless already present and approved.

## 8.2 Operating cycle
1. Trigger: user request, scheduled check or business event.
2. Resolve actor, tenant, permissions and agent policy.
3. Retrieve only relevant authorized records through domain services.
4. Plan the task and identify read vs write operations.
5. Execute read-only tools and collect source record IDs.
6. Produce answer, report or draft with clear evidence.
7. For a write: show exact action, affected records and impact.
8. Obtain user confirmation and required approval.
9. Revalidate permission, policy, record state and idempotency.
10. Execute through the owning domain service.
11. Record run, tool calls, sources, approval, outcome and errors.

## 8.3 Autonomy levels
- L0: answer questions using authorized read-only data.
- L1: analyse, identify exceptions and recommend.
- L2: prepare drafts (quotation, follow-up, journal, purchase request) but do not commit.
- L3: execute narrowly scoped low-risk actions under explicit tenant policy and monitoring.
- L4: autonomous high-impact decisions are out of scope.

MVP target: L0–L2. Any L3 requires a separately reviewed policy. No L4.

## 8.4 Approval-required actions
Always require explicit human review in MVP:
- Journal posting.
- Payroll approval/handoff where it affects finance.
- Payments or bank actions.
- Supplier commitments/purchase orders.
- High-discount quotations.
- Stock adjustments/write-offs.
- Tax/statutory submissions.
- External email/WhatsApp or bulk communication.
- Employment decisions or changes to compensation.
- Bulk updates/deletes/exports of sensitive data.

## 8.5 Tool design
Tools should be narrow and typed:
- `sales.find_overdue_followups`
- `sales.get_customer_summary`
- `sales.prepare_quotation_draft`
- `inventory.check_available_stock`
- `hr.get_attendance_exceptions`
- `hr.validate_payroll_batch`
- `hr.get_leave_policy_answer`
- `finance.prepare_payroll_journal_draft`
- `workflow.request_approval`

Do not provide `execute_sql`, arbitrary database query, unrestricted shell, or general-purpose write tools.

## 8.6 Evidence and answer format
Agent responses should distinguish:
- Observed facts from source records.
- Calculated metrics and calculation period.
- Model-generated interpretation or estimate.
- Missing/ambiguous data.
- Recommended next step.
For document Q&A, identify document name and section/page when available. For business analytics, show filters/date range and source record drill-down.

## 8.7 Agent run audit
Retain actor, tenant, agent/policy version, user request, tool names, source record references, summarized inputs/outputs, approvals, result, errors, timestamps and correlation ID. Avoid storing unnecessary secrets or full sensitive payloads.

## 8.8 Failure behaviour
- If source data is missing: say so.
- If permissions are insufficient: deny and explain required permission.
- If tool times out: show incomplete status; do not claim completion.
- If duplicate event/request: return prior result or safe conflict.
- If confidence is insufficient: ask for review.
- Never invent employee attendance, payroll figures, policy clauses, stock availability or sales forecasts.
