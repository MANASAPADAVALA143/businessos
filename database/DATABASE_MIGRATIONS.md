# GNANOVA Agentic Business OS — Phased Migration & Rollback Plan

**Version:** 1.0.0  
**Strategy:** Additive, version-controlled SQL migrations under `supabase/migrations/` — **never executed automatically** and **never applied directly to production without staging validation**.

---

## 1. Execution Order (Greenfield Rollout)

For full reference review, the consolidated SQL deliverables sit in `database/`:
1. `SUPABASE_SCHEMA.sql` — extensions, `app` schema, utility triggers, 111 tables, constraints, RPCs
2. `DATABASE_INDEXES.sql` — B-tree, composite, partial & GIN trigram indexes
3. `RLS_POLICIES.sql` — tenancy/RBAC helper functions, `ENABLE ROW LEVEL SECURITY`, policies, 4 private storage buckets
4. `DATABASE_SEED.sql` — Section 1 (`permissions` catalog) in **all** environments; Section 2 (demo tenant) in **dev/staging only**

---

## 2. Production 8-Phase Migration Split

When promoting into a live Supabase project, split `SUPABASE_SCHEMA.sql` + matching indexes & RLS into these 8 sequential migration files:

| Phase | Suggested Filename | Tables Included | Exit / Verification Gate |
|---|---|---|---|
| **Phase 1** | `0001_foundation.sql` | `tenants`, `tenant_settings`, `branches`, `locations`, `departments`, `user_profiles`, `permissions`, `roles`, `role_permissions`, `memberships`, `membership_roles`, `membership_branch_access`, `user_invitations`, `audit_logs`, `idempotency_keys` + `app` helpers + `storage.buckets` | Attach `on_auth_user_created` trigger on `auth.users`; cross-tenant RLS test; audit immutability test; revoked membership loses access |
| **Phase 2** | `0002_master_data.sql` | `document_sequences`, `tax_codes`, `cost_centres`, `units_of_measure`, `product_categories`, `products`, `product_uom_conversions`, `warehouses`, `customers`, `customer_contacts`, `customer_addresses`, `vendors`, `vendor_contacts`, `vendor_bank_accounts` | Unique code/SKU checks; atomic `next_document_number()` concurrency test; `vendor_bank_accounts` blocked for non-authorized roles |
| **Phase 3** | `0003_inventory.sql` | `stock_balances`, `stock_movements`, `stock_reservations`, `stock_transfers`, `stock_transfer_items`, `stock_adjustments`, `stock_adjustment_items`, `stock_counts`, `stock_count_items`, `goods_receipts`, `goods_receipt_items` + `app.post_stock_movement()` | Concurrent reservation cannot oversell; negative stock rejected; weighted average cost verified; movement update/delete raises exception |
| **Phase 4** | `0004_sales_crm.sql` | `lead_sources`, `leads`, `lead_activities`, `opportunities`, `opportunity_stage_history`, `follow_ups`, `quotations`, `quotation_items`, `sales_orders`, `sales_order_items`, `pick_lists`, `pick_list_items`, `dispatches`, `dispatch_items`, `invoices`, `invoice_items`, `customer_receipts`, `receipt_allocations`, `sales_returns`, `sales_return_items` + forward FKs | Single active SO per quotation; receipt allocation bounds; branch RLS isolation |
| **Phase 5** | `0005_procurement.sql` | `purchase_requisitions`, `purchase_requisition_items`, `vendor_quotations`, `vendor_quotation_items`, `purchase_orders`, `purchase_order_items`, `supplier_invoices`, `supplier_invoice_items`, `supplier_payments`, `supplier_payment_allocations` + GRN→PO forward FKs | Duplicate vendor bill rejected; `received_qty <= ordered_qty`; payment allocation bounds |
| **Phase 6** | `0006_finance.sql` | `chart_of_accounts`, `accounting_periods`, `journal_entries`, `journal_lines`, `accounts_receivable`, `accounts_payable`, `expenses`, `bank_accounts`, `cash_transactions` + deferred double-entry trigger | Unbalanced journal commit fails; closed-period posting fails; group/inactive account fails; posted journal immutable |
| **Phase 7** | `0007_hr.sql` | `employees`, `employee_compensation`, `attendance`, `leave_types`, `leave_balances`, `leave_requests`, `employee_expenses`, `job_openings`, `candidates`, `job_applications`, `interviews`, `payroll_import_batches`, `payroll_import_rows`, `payroll_journal_drafts` + `departments.head_employee_id` FK | Directory user blocked from `employee_compensation` & `payroll_*`; duplicate attendance rejected; self-service employee scope verified |
| **Phase 8** | `0008_workflow_ai_integrations.sql` | `workflow_definitions`, `workflow_instances`, `approval_steps`, `approval_requests`, `approval_history`, `documents`, `document_versions`, `document_extraction_jobs`, `ai_agents`, `agent_policies`, `agent_runs`, `agent_tool_executions`, `agent_approvals`, `agent_execution_logs`, `integrations`, `integration_events`, `webhook_events`, `outbox_events` | Maker-checker blocks self-approval; `approval_history` & `agent_execution_logs` immutable; storage UUID guard blocks malformed/cross-tenant paths |

---

## 3. Pre-Migration & Post-Migration Checklist

1. **Snapshot / Backup:** Verify point-in-time recovery (PITR) or logical `pg_dump` before running any phase on staging/production.
2. **Dry Run:** Run migration inside a transaction (`BEGIN; \i migration.sql; ROLLBACK;`) on a staging clone first.
3. **Privileged Auth Trigger:** In Supabase, attach the `auth.users` signup trigger separately using the SQL Editor:
   ```sql
   CREATE TRIGGER on_auth_user_created
     AFTER INSERT ON auth.users
     FOR EACH ROW EXECUTE FUNCTION app.handle_new_auth_user();
   ```
4. **Regenerate Types:** After applying migrations to dev/staging, regenerate strict TypeScript types:
   ```bash
   supabase gen types typescript --project-id <ref> --schema public > frontend/src/types/database.ts
   ```
5. **Rollback Rule:**
   - Pre-data phases (no live tenant rows): drop created tables/functions in reverse phase order (`Phase 8 → Phase 1`).
   - Post-data production: **never** roll back posted financial/inventory tables destructively. Use forward corrective migrations or restore from verified snapshot.
