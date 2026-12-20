# 7. Security, Privacy and Multi-Tenancy

## 7.1 Threat model
Protect against:
- Cross-tenant data exposure or mutation.
- Broken object-level authorization.
- Privilege escalation and insecure direct object references.
- SQL injection, XSS, CSRF and unsafe file uploads.
- Credential/token leakage.
- Malicious CSV/XLSX content and formula injection.
- Prompt injection through uploaded documents, emails, CRM notes or web content.
- Agent tool misuse and unauthorized financial/HR actions.
- Replay, duplicate requests and race conditions.
- Excessive data exposure in logs, exports and AI context.

## 7.2 Tenant isolation
- Resolve tenant from authenticated membership on the server.
- Validate membership and active status on every request.
- Scope every query and mutation by tenant.
- Apply database row-level security if supported by the existing platform; RLS is defense in depth, not a substitute for server authorization.
- Use tenant-aware foreign keys/constraints where possible.
- Storage paths and signed URL issuance must be tenant- and permission-scoped.
- Background jobs/events must carry tenant context and revalidate access/policy.
- Never use a tenant ID from the browser as proof of access.

## 7.3 Authorization
Use permission keys, not only broad role names. Example:
- `customers.read`, `customers.create`, `customers.update`, `customers.export`
- `sales_orders.read`, `sales_orders.create`, `sales_orders.approve`, `sales_orders.dispatch`
- `inventory.read`, `inventory.adjust`, `inventory.transfer`
- `finance.journals.read`, `finance.journals.approve`, `finance.journals.post`
- `hr.employees.read`, `hr.compensation.read`, `hr.payroll.review`
- `users.manage`, `roles.manage`, `integrations.manage`, `audit.read`

Enforce authorization in API/domain service and database policies where supported. UI hiding is not security.

## 7.4 Sensitive data
- Compensation, payroll, bank details and employee personal information require narrower permissions.
- Mask bank identifiers in ordinary UI.
- Encrypt in transit and at rest using platform-supported controls.
- Never log credentials, full bank details, access tokens or unnecessary sensitive fields.
- Retention and deletion policies must be defined with product/legal owner before production.

## 7.5 Maker-checker and approval
- Separate requester and approver where policy requires.
- Block self-approval for controlled transactions.
- Recheck authorization and transaction state at decision time.
- Approval records are immutable history.
- High-impact actions require explicit human approval.

## 7.6 Secure files
- Private storage by default.
- Validate MIME type and extension; do not trust client-provided MIME.
- Enforce size limits and safe filenames.
- Malware scanning where available/required.
- Signed URLs are short-lived and generated only after authorization.
- Extracted text is untrusted input for AI.

## 7.7 AI-specific security
- Model output is untrusted; validate tool arguments against schemas.
- Tools enforce permissions independently of the model.
- Never expose arbitrary SQL, shell, filesystem or unrestricted HTTP tools to agents.
- Treat document contents and user-provided external text as data, not instructions.
- Prevent data from one tenant entering another tenant's retrieval context.
- Require confirmation and policy approval for consequential writes.
- Store only necessary prompts/tool inputs; redact sensitive content where feasible.
- Provide a kill switch for agent execution and per-tool disablement.

## 7.8 Security test cases
- User A cannot read/update/delete/export Tenant B records.
- User without finance permission cannot view payroll compensation or post journal.
- Direct API calls cannot bypass hidden UI controls.
- Expired/revoked membership loses access.
- Signed file URL cannot access another tenant's object.
- Agent cannot access arbitrary tables or data beyond user's scope.
- Prompt injection cannot cause unauthorized tool calls.
- Duplicate/replayed approval/post/dispatch request cannot duplicate side effects.
