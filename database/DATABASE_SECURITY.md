# GNANOVA Agentic Business OS — Database Security & Multi-Tenancy Architecture

**Version:** 1.0.0  
**Companion Policies:** [RLS_POLICIES.sql](file:///c:/Users/choud/Downloads/BUSSINESS%20OS/database/RLS_POLICIES.sql)

---

## 1. Threat Model & Defense-in-Depth Layers

| Threat | Mitigation in Database & Backend |
|---|---|
| Cross-tenant data leak / IDOR | Composite FKs `(tenant_id, parent_id)` + PostgreSQL RLS on all 111 tables + server-side membership check in FastAPI |
| Forged `tenant_id` or JWT `user_metadata` | **Never trusted.** Every RLS helper resolves tenant & permissions strictly from `auth.uid()` + `public.memberships` |
| Service-role credential leak | Service role used **only** by FastAPI background workers / privileged RPCs — **never** sent to React frontend or AI agents |
| Unauthenticated `anon` access | `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;` (default fail-closed) |
| Privilege escalation inside tenant | Granular permission keys (`hr.compensation.read`, `vendors.bank.read`, `finance.journals.post`, `agents.manage`) instead of coarse roles |
| Search-path hijacking | Every `SECURITY DEFINER` function pins `SET search_path = public, app, pg_temp` and revokes `EXECUTE` from `PUBLIC` |
| Self-approval / fraud | `chk_areq_maker_checker` + RLS `UPDATE` check prevents `decided_by_user_id = requester_user_id` |
| Tampering with posted finance/stock/audit | `BEFORE UPDATE OR DELETE` immutability triggers (`app.prevent_mutation()`, `app.enforce_journal_entry_immutability()`, `app.enforce_journal_lines_immutability()`) |
| Malformed / cross-tenant file access | 4 private buckets (`public = false`) + `app.try_cast_uuid((storage.foldername(name))[1])` guard + short-lived signed URLs (60–300s) |
| Prompt injection / rogue AI writes | Agents have **no** raw SQL/service-role access; tools run through FastAPI under user RBAC + `agent_policies` (MVP capped at `L0`–`L2`, kill switch enabled) |

---

## 2. FastAPI ↔ Supabase Security Boundary

1. **React + TypeScript Frontend:** Uses Supabase `anon` key + user session JWT only. Route hiding is UX only, never security.
2. **FastAPI Backend:**
   - Verifies Supabase JWT signature on every request.
   - Resolves active `memberships`, `membership_roles`, `role_permissions`, and `membership_branch_access`.
   - Owns all business state transitions, validation, maker-checker rules, idempotency checks, and document numbering.
   - Executes DB queries as the authenticated user (passing JWT / setting `request.jwt.claims` under `SET LOCAL ROLE authenticated`) whenever feasible so RLS stays active even on server queries.
   - Reserves `service_role` strictly for: `outbox_events` workers, `document_extraction_jobs`, verified `webhook_events`, `audit_logs` insertion, and invoking `app.post_stock_movement()` / `app.next_document_number()` **after** validating authorization in FastAPI.

---

## 3. Sensitive Data Isolation Matrix

| Data Class | Table(s) | Required Permission | Standard Role Access |
|---|---|---|---|
| Employee Salary / CTC | `employee_compensation` | `hr.compensation.read` / `manage` | **Denied** to `hr.employees.read` & `auditor` |
| Payroll Runs & Rows | `payroll_import_batches`, `payroll_import_rows`, `payroll_journal_drafts` | `hr.payroll.review` / `manage` | **Denied** to standard employees & sales/ops |
| Vendor Bank Refs | `vendor_bank_accounts` | `vendors.bank.read` / `manage` | Masked refs only; **denied** to standard `vendors.read` |
| Tenant Bank Accounts | `bank_accounts`, `cash_transactions` | `finance.bank.read` / `manage` | Masked refs only; zero plaintext credentials |
| Restricted HR Docs | `storage.objects` (`employee-documents`), `documents` (`restricted_hr`) | `hr.documents.read` / `write` | **Denied** to general `documents.read` |
| Audit & Agent Logs | `audit_logs`, `agent_execution_logs` | `audit.read` / `agents.audit.read` | Append-only; zero `UPDATE`/`DELETE` |

---

## 4. RLS Performance Engineering

- All policies wrap `auth.uid()` inside `(SELECT auth.uid())` so PostgreSQL evaluates the function once per query (`InitPlan`) instead of once per row.
- Covering hot-path indexes in [DATABASE_INDEXES.sql](file:///c:/Users/choud/Downloads/BUSSINESS%20OS/database/DATABASE_INDEXES.sql):
  - `idx_memberships_user_tenant_active`
  - `idx_membership_roles_lookup`
  - `idx_role_permissions_lookup`
  - `idx_mba_lookup`

---

## 5. Minimum SQL Security Test Suite (Run on Staging)

1. **Cross-tenant read/write block:** User A (Tenant 1) queries/inserts/updates Tenant 2 `customers`, `invoices`, `employees`, `stock_balances` → must return 0 rows / fail RLS `WITH CHECK`.
2. **Composite FK enforcement:** Attempt inserting a `sales_orders` row with Tenant 1 `tenant_id` and Tenant 2 `customer_id` using `service_role` → must raise FK violation.
3. **Revoked membership block:** Set `memberships.status = 'revoked'` → next query returns 0 rows immediately.
4. **HR compensation isolation:** Grant user `hr.employees.read` only → `SELECT * FROM employee_compensation` returns 0 rows.
5. **Double-entry enforcement:** Insert journal with `debit = 100, credit = 90`, update status to `'posted'`, `COMMIT` → must abort transaction.
6. **Immutability checks:** Attempt `UPDATE` / `DELETE` on `audit_logs`, `stock_movements`, `approval_history`, posted `journal_entries` → must raise exception.
7. **Storage isolation:** User A attempts `storage.objects` read/insert on `{tenant_B_uuid}/...` or `not-a-uuid/...` → must fail closed.
8. **Maker-checker check:** User attempts to approve own `approval_requests` row where `requires_maker_checker = true` → must fail `CHECK` and RLS.
9. **Concurrency stock test:** Two simultaneous calls to `app.post_stock_movement` deducting `80` when `on_hand = 100` → one succeeds (`20` left), second raises insufficient-stock error.
