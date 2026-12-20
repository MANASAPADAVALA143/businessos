# 5. Architecture and Technical Design

## 5.1 First action: repository audit
Before coding, report:
- Frontend framework, routing, state management, UI library and build commands.
- Backend framework, domain/service structure and API style.
- Database provider, migrations, extensions, RLS and schema.
- Authentication/session model.
- Storage buckets and access rules.
- Existing modules/entities/services and test coverage.
- Agent framework and current tool boundary.
- n8n usage and existing workflows.
- Deployment/CI/CD/environment configuration.
- Known bugs, incomplete features and dead code.
Do not replace the stack based on preference. Preserve the existing architecture unless an evidence-backed change is approved.

## 5.2 Recommended architecture shape
Use a **modular monolith** unless the existing product already has a sound service-oriented architecture. Avoid premature microservices.

Layers:
1. UI: pages, components, form validation, route guards for UX only.
2. API: authentication context, tenant resolution, request validation, authorization and response contracts.
3. Domain services: sales, procurement, inventory, finance, HR, workflow, documents, agents.
4. Persistence: repositories/query layer and migrations.
5. Async processing: durable job/event workers for long-running tasks.
6. External adapters: email, messaging, file parsing, n8n, third-party APIs.
7. Observability: logs, metrics, traces, audit events.

## 5.3 Ownership rules
- Backend services own business rules and state transitions.
- Database constraints protect invariants; transactions protect multi-row operations.
- UI never determines authorization.
- AI models never receive unrestricted database credentials or arbitrary SQL access.
- n8n is an integration/orchestration adapter, not the source of truth for business records.
- One finance posting service owns posted journals.
- One inventory movement service owns stock ledger writes.
- One approval service owns approval decisions and state transitions.

## 5.4 Domain boundaries
Each domain exposes commands and queries through services. Example:
- Sales: create quotation, submit quotation, approve quotation, convert quotation, reserve order, dispatch order, invoice eligible fulfilment.
- Inventory: check availability, reserve, release reservation, receive stock, transfer, adjust with approval, count.
- Finance: prepare journal draft, validate, approve, post, reverse.
- HR: import attendance, request leave, approve leave, import payroll, validate payroll, prepare journal draft.
- Workflow: start instance, assign task, decide task, escalate, cancel.
- Agent: plan, retrieve context, propose command, request approval, execute approved command.

## 5.5 Reliability patterns
- Use DB transactions for each business operation that must succeed/fail atomically.
- Use idempotency keys for create/submit/approve/post/dispatch/import endpoints.
- Use row locks or optimistic version checks for concurrent stock/approval changes.
- Use a transactional outbox for events emitted from committed transactions.
- Consumers must be idempotent; retries use bounded exponential backoff with jitter.
- Dead-letter failed events and provide replay/reconciliation tools.
- Use explicit state machines; reject illegal transitions.
- Never "fix" posted stock/finance history by overwriting it; create reversal/correction records.
- Add timeouts and circuit breakers to unreliable external services where appropriate.

## 5.6 State examples
Quotation: `draft → submitted → approved/rejected/returned → accepted/expired/cancelled`.
Sales order: `draft → confirmed → partially_fulfilled → fulfilled → invoiced/closed`; cancellation rules depend on reservations/dispatch.
Purchase order: `draft → submitted → approved → partially_received → received/closed`; cancellation rules depend on receipts.
Leave: `draft → submitted → approved/rejected/cancelled`.
Payroll batch: `uploaded → validating → needs_review/validated → journal_draft_created → handed_to_finance`.
Journal: `draft → submitted → approved → posted`; corrections use `reversed` with a linked reversal.
Dispatch: `draft → picked → packed → dispatched → delivered/exception`.

## 5.7 API and database performance
- Paginate all potentially large lists.
- Filter/sort server-side with allowlisted fields.
- Avoid N+1 queries; inspect query plans for expensive endpoints.
- Use aggregates/materialized projections only with refresh/reconciliation strategy.
- Add indexes from observed query patterns.
- Use caching only for data with a clear invalidation strategy; never let cache bypass tenant/permission checks.
- Upload large files directly to private object storage using short-lived signed URLs where supported.

## 5.8 Environments and deployment
- Separate local/dev, staging and production.
- Use isolated staging data and fictional/sanitized records.
- Keep secrets out of source control; `.env.example` contains placeholders only.
- CI: lint, type-check, unit, integration, security and build tests.
- PR review before protected branch merge.
- Staging acceptance before production deployment.
- No DNS, production deployment, paid API/cloud usage or live customer connections without approval.

## 5.9 Observability
Track:
- API latency/error rate and request correlation IDs.
- DB connection saturation, slow queries, locks and migration failures.
- Worker queue depth, retry counts and dead-letter events.
- Integration success/failure and external latency.
- Agent runs, tool calls, token/cost where measurable, approvals and denials.
- Security events and suspicious access.
- Stuck business workflows and reconciliation mismatches.
Logs must not contain passwords, tokens, full bank details or unnecessary personal data.
