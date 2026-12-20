# GNANOVA Agentic Business OS — Relationships & Foreign Key Reference

**Version:** 1.0.0  
**Core Guarantee:** Cross-tenant foreign keys are blocked at the PostgreSQL engine level using composite keys: `FOREIGN KEY (tenant_id, parent_id) REFERENCES parent(tenant_id, id)`.

---

## 1. Composite Foreign Key Pattern & Delete Semantics

- **`ON DELETE RESTRICT`** (default on all masters & financial/inventory records): prevents silent orphaning or deletion of customers, vendors, products, warehouses, orders, invoices, accounts, employees, or tenants with dependent history.
- **`ON DELETE CASCADE`** (strictly scoped to owned draft/line children and mapping tables): `*_items`, `role_permissions`, `membership_roles`, `membership_branch_access`, `customer_contacts`, `customer_addresses`, `vendor_contacts`, `vendor_bank_accounts`, `product_uom_conversions`, `document_versions`, `agent_tool_executions`, `agent_approvals`, `agent_execution_logs`, `approval_steps`, `approval_requests`. (Header deletion is blocked once status is posted/locked via `app.prevent_posted_header_delete()`!)
- **`ON DELETE SET NULL`** (only for non-critical optional links): `departments.head_employee_id`, `employees.user_id`, `job_openings.hiring_manager_id`, `interviews.interviewer_id`, `documents.current_version_id`, `webhook_events.integration_id`.

---

## 2. Key Cardinalities & Forward-Attached FKs

| Relationship | Cardinality | Enforcement |
|---|---|---|
| `tenants` → `tenant_settings` | 1 : 0..1 | `UNIQUE (tenant_id)` |
| `tenants` → `memberships` ↔ `user_profiles` | N : M | `UNIQUE (tenant_id, user_id)` |
| `memberships` → `membership_roles` ↔ `roles` | N : M | `UNIQUE (tenant_id, membership_id, role_id)` |
| `memberships` → `membership_branch_access` ↔ `branches` | N : M | `UNIQUE (tenant_id, membership_id, branch_id)` |
| `roles` → `role_permissions` ↔ `permissions` | N : M | `UNIQUE (tenant_id, role_id, permission_id)` |
| `quotations` → `sales_orders` | 1 : 0..1 active | Partial unique index `uq_sales_orders_active_quotation` (`WHERE status <> 'cancelled'`) |
| `sales_orders` → `sales_order_items` | 1 : N | Composite FK + `UNIQUE (tenant_id, sales_order_id, line_no)` |
| `customer_receipts` ↔ `invoices` | N : M | Junction `receipt_allocations` with `UNIQUE (tenant_id, receipt_id, invoice_id)` |
| `supplier_payments` ↔ `supplier_invoices` | N : M | Junction `supplier_payment_allocations` |
| `invoices` → `accounts_receivable` | 1 : 0..1 | `UNIQUE (tenant_id, invoice_id)` |
| `supplier_invoices` → `accounts_payable` | 1 : 0..1 | `UNIQUE (tenant_id, supplier_invoice_id)` |
| `journal_entries` → `journal_lines` | 1 : N (≥ 2 when posted) | Deferred constraint trigger `trg_je_validate_balance` |
| `journal_entries` → `journal_entries` (reversal) | 1 : 0..1 | `reverses_journal_id` self-FK |
| `employees` → `employee_compensation` | 1 : N (effective-dated) | `UNIQUE (tenant_id, employee_id, effective_from)` |
| `employees` → `attendance` | 1 : N | `UNIQUE (tenant_id, employee_id, attendance_date)` |
| `job_openings` ↔ `candidates` | N : M | Junction `job_applications` (`UNIQUE (tenant_id, job_opening_id, candidate_id)`) |
| `payroll_import_batches` → `payroll_journal_drafts` | 1 : 0..1 | `UNIQUE (tenant_id, batch_id)` |
| `documents` → `document_versions` | 1 : N | `UNIQUE (tenant_id, document_id, version_number)` + `current_version_id` |

### Forward-Attached Constraints (Phase-Ordering Hygiene)

| Phase Attached | Child Table & Column | Target Parent Table | Constraint Name |
|---|---|---|---|
| Phase 4 | `leads.converted_opportunity_id` | `opportunities` | `fk_leads_opportunity` |
| Phase 4 | `stock_reservations.sales_order_item_id` | `sales_order_items` | `fk_stock_res_so_item` |
| Phase 5 | `goods_receipts.purchase_order_id` | `purchase_orders` | `fk_grn_po` |
| Phase 5 | `goods_receipt_items.purchase_order_item_id` | `purchase_order_items` | `fk_grni_po_item` |
| Phase 7 | `departments.head_employee_id` | `employees` | `fk_departments_head_employee` |
| Phase 8 | `documents.current_version_id` | `document_versions` | `fk_documents_current_version` |

---

## 3. Polymorphic References (Domain-Service Validated)

These cross-module links deliberately use `(entity_type, entity_id)` or `(source_type, source_id)` because they reference multiple tables safely within the same `tenant_id`:

| Table | Columns | Valid Targets |
|---|---|---|
| `stock_movements` | `(source_type, source_id)` | `goods_receipt`, `dispatch`, `sales_return`, `stock_transfer`, `stock_adjustment`, `stock_count`, `seed_opening` |
| `follow_ups` | `(entity_type, entity_id)` | `lead`, `opportunity`, `customer`, `quotation`, `sales_order`, `invoice` |
| `journal_entries` | `(source_type, source_id)` | `manual`, `invoice`, `customer_receipt`, `supplier_invoice`, `supplier_payment`, `goods_receipt`, `dispatch`, `expense`, `payroll_batch` |
| `journal_lines` | `(party_type, party_id)` | `customer`, `vendor`, `employee`, `other` |
| `workflow_instances` | `(entity_type, entity_id)` | `quotation`, `sales_order`, `purchase_requisition`, `purchase_order`, `stock_adjustment`, `journal_entry`, `leave_request`, `employee_expense`, `payroll_batch` |
| `documents` | `(entity_type, entity_id)` | Any tenant-owned business, employee, customer, or transaction record |
| `audit_logs` | `(entity_type, entity_id)` | Any table/entity in the platform |
| `outbox_events` | `(aggregate_type, aggregate_id)` | Aggregate root emitting the domain event |
