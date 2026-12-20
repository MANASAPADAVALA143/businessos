# GNANOVA Agentic Business OS — Database Schema Dictionary

**Version:** 1.0.0  
**Engine:** PostgreSQL 15+ (Supabase)  
**Canonical Tables:** 111 tables across 11 domains (A–K) / 8 implementation phases  
**Costing Method:** Weighted Average (`stock_movements` immutable ledger + `stock_balances` transactional projection)  
**Recruitment Model:** Normalized (`job_openings`, `candidates`, `job_applications`, `interviews`)  
**Companion DDL:** [SUPABASE_SCHEMA.sql](file:///c:/Users/choud/Downloads/BUSSINESS%20OS/database/SUPABASE_SCHEMA.sql)

---

## 1. Global Design Standards

| Standard | Convention |
|---|---|
| Primary Keys | `id UUID PRIMARY KEY DEFAULT gen_random_uuid()` |
| Tenant Isolation | `tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT` (except root `tenants`, global `user_profiles`, and global `permissions`) |
| Composite Tenant FKs | Every tenant-owned parent exposes `UNIQUE (tenant_id, id)`; children use `FOREIGN KEY (tenant_id, parent_id) REFERENCES parent(tenant_id, id)` |
| Money | `NUMERIC(19, 4)` + ISO 4217 `currency_code CHAR(3)` (never `FLOAT`/`DOUBLE`) |
| Quantities | `NUMERIC(18, 6)` (supports fractional UOM conversions) |
| Unit Cost / Rates | `NUMERIC(19, 6)` for unit costs, `NUMERIC(12, 6)` for FX rates, `NUMERIC(9, 4)` / `NUMERIC(9, 6)` for percentages |
| Timestamps | `TIMESTAMPTZ NOT NULL DEFAULT now()` stored in UTC |
| Optimistic Concurrency | `version INTEGER NOT NULL DEFAULT 1` incremented automatically by `app.touch_row_version()` on mutable headers |
| Append-Only Ledgers | `audit_logs`, `stock_movements`, `opportunity_stage_history`, `approval_history`, `agent_execution_logs` enforce `app.prevent_mutation()` (`BEFORE UPDATE OR DELETE`) |

---

## 2. Canonical Module & Table Catalog

### Phase 1 — SaaS Foundation & Core Governance (Domain A + core K) — 15 tables

| # | Table | Purpose | Key Constraints / Notes |
|---|---|---|---|
| 1 | `tenants` | Company tenant root | Unique `slug`; ISO currency check; FY start month 1–12 |
| 2 | `tenant_settings` | Per-tenant policy & ERP config | 1:1 with `tenants`; costing method, negative stock flag, approval thresholds, AI max autonomy (`L0`–`L3`) |
| 3 | `branches` | Business branches | Unique `(tenant_id, code)`; branch RLS scope anchor |
| 4 | `locations` | Physical sites under a branch | `office`, `warehouse`, `retail`, `yard`, `remote`, `other` |
| 5 | `departments` | Org hierarchy | Self-referencing `parent_id`; forward FK `head_employee_id` attached in Phase 7 |
| 6 | `user_profiles` | Global mirror of `auth.users` | PK = `auth.users(id)` (`ON DELETE CASCADE`); no credentials stored |
| 7 | `permissions` | Global platform permission catalog | Unique `key`; `is_sensitive` flag marks HR/finance/security keys |
| 8 | `roles` | Tenant RBAC roles | Unique `(tenant_id, code)`; `is_system` flag |
| 9 | `role_permissions` | Role ↔ Permission mapping | Unique `(tenant_id, role_id, permission_id)` |
| 10 | `memberships` | Authoritative user ↔ tenant link | Unique `(tenant_id, user_id)`; `all_branches`, `is_owner`, `status` |
| 11 | `membership_roles` | Multi-role assignment per membership | Unique `(tenant_id, membership_id, role_id)` |
| 12 | `membership_branch_access` | Branch allowlist when `all_branches = false` | Unique `(tenant_id, membership_id, branch_id)` |
| 13 | `user_invitations` | Pending user invites | Unique `token_hash` (never plaintext token); expiry check |
| 14 | `audit_logs` | Immutable append-only audit trail | `app.prevent_mutation()`; tracks `before_state`, `after_state`, `correlation_id` |
| 15 | `idempotency_keys` | Request deduplication store | Unique `(tenant_id, operation, idempotency_key)` |

### Phase 2 — Business Master Data (Domain B) — 14 tables

| # | Table | Purpose | Key Constraints / Notes |
|---|---|---|---|
| 16 | `document_sequences` | Atomic gap-controlled numbering | Unique `(tenant_id, COALESCE(branch_id, nil), document_type, COALESCE(fiscal_year,''))`; RPC `app.next_document_number()` |
| 17 | `tax_codes` | Configurable tax rates | Rate 0–100%; effective date window check |
| 18 | `cost_centres` | Cost allocation hierarchy | Self-ref `parent_id`; links branch & department |
| 19 | `units_of_measure` | Tenant UOM master | Unique `(tenant_id, code)`; precision 0–6 |
| 20 | `product_categories` | Hierarchical item categories | Self-ref `parent_id`; unique `(tenant_id, code)` |
| 21 | `products` | Product/service master | Unique `(tenant_id, sku)`; `reorder_level`, `standard_cost`, `selling_price` |
| 22 | `product_uom_conversions` | Multi-UOM factors per product | `conversion_factor > 0`; distinct from/to UOM |
| 23 | `warehouses` | Stock locations | `main`, `transit`, `quarantine`, `scrap`, `virtual`; optional `allow_negative_stock` override |
| 24 | `customers` | Customer master | Unique `(tenant_id, customer_code)`; `credit_limit >= 0`, `payment_terms_days` |
| 25 | `customer_contacts` | Customer contact people | Cascade delete on customer |
| 26 | `customer_addresses` | Billing/shipping/registered addresses | ISO-2 `country_code` |
| 27 | `vendors` | Supplier master | Unique `(tenant_id, vendor_code)`; `lead_time_days` |
| 28 | `vendor_contacts` | Supplier contact people | Cascade delete on vendor |
| 29 | `vendor_bank_accounts` | **Restricted** masked bank metadata | Dedicated RLS (`vendors.bank.read`/`manage`); no plaintext account secrets |

### Phase 3 — Inventory & Stock Management (Domain D) — 11 tables

| # | Table | Purpose | Key Constraints / Notes |
|---|---|---|---|
| 30 | `stock_balances` | Transactional weighted-average projection | Unique `(tenant_id, warehouse_id, product_id)`; generated `available_qty = on_hand_qty - reserved_qty`; row-locked via `FOR UPDATE` |
| 31 | `stock_movements` | **Authoritative immutable ledger** | `app.prevent_mutation()`; unique idempotency `(tenant_id, source_type, source_id, product_id, warehouse_id, movement_line_key)` |
| 32 | `stock_reservations` | Soft reservations for orders | `consumed_qty <= reserved_qty`; forward FK to `sales_order_items` added in Phase 4 |
| 33 | `stock_transfers` | Inter-warehouse transfer header | Distinct `from_warehouse_id <> to_warehouse_id` |
| 34 | `stock_transfer_items` | Transfer lines | `requested_qty > 0` |
| 35 | `stock_adjustments` | Adjustment header (approval gated) | No delete when posted |
| 36 | `stock_adjustment_items` | Adjustment lines | `quantity_delta <> 0` |
| 37 | `stock_counts` | Physical stock count header | Supports cycle & full counts |
| 38 | `stock_count_items` | Count lines | Generated `variance_qty = counted_qty - system_qty` |
| 39 | `goods_receipts` | GRN header | Forward FK to `purchase_orders` added in Phase 5 |
| 40 | `goods_receipt_items` | GRN lines | `CHECK (accepted_qty + rejected_qty = received_qty)` |

### Phase 4 — Sales & CRM (Domain C) — 20 tables

| # | Table | Purpose | Key Constraints / Notes |
|---|---|---|---|
| 41 | `lead_sources` | Attribution sources & campaigns | Optional `campaign_spend` for ROI |
| 42 | `leads` | Prospect records | Duplicate detection indexed (not hard-unique on email) |
| 43 | `lead_activities` | Calls, emails, WhatsApp, meetings, notes | Cascade on lead |
| 44 | `opportunities` | Pipeline deals | Stages: `new → qualified → proposal → negotiation → won/lost` |
| 45 | `opportunity_stage_history` | Immutable stage transitions | `app.prevent_mutation()` |
| 46 | `follow_ups` | Polymorphic tasks/reminders | `draft_message` for unsent email/WhatsApp drafts |
| 47 | `quotations` | Commercial offers | Approval flag & date validity check |
| 48 | `quotation_items` | Quotation lines | Unique `(tenant_id, quotation_id, line_no)` |
| 49 | `sales_orders` | Confirmed customer orders | Partial unique index enforces single active order per quotation |
| 50 | `sales_order_items` | Order lines | `dispatched_qty <= ordered_qty`; `invoiced_qty <= ordered_qty` |
| 51 | `pick_lists` | Warehouse pick header | Linked to sales order & warehouse |
| 52 | `pick_list_items` | Pick lines | `picked_qty <= requested_qty` |
| 53 | `dispatches` | Dispatch & POD tracking | No delete when dispatched/closed |
| 54 | `dispatch_items` | Dispatched lines | Links SO item & product |
| 55 | `invoices` | Sales invoices | `paid_amount <= total_amount`; no delete when posted |
| 56 | `invoice_items` | Sales invoice lines | Traceable to `sales_order_item_id` |
| 57 | `customer_receipts` | Incoming payments | `allocated_amount <= amount` |
| 58 | `receipt_allocations` | Receipt ↔ Invoice settlements | Unique `(tenant_id, receipt_id, invoice_id)` |
| 59 | `sales_returns` | Return authorization header | Links SO, warehouse, optional invoice |
| 60 | `sales_return_items` | Return lines | Disposition: `restock`, `quarantine`, `scrap` |

### Phase 5 — Procurement (Domain E) — 10 tables

| # | Table | Purpose | Key Constraints / Notes |
|---|---|---|---|
| 61 | `purchase_requisitions` | Internal purchase request | Links branch, department, cost centre |
| 62 | `purchase_requisition_items` | Requisition lines | `requested_qty > 0` |
| 63 | `vendor_quotations` | RFQ / supplier quote comparison | `is_selected` flag |
| 64 | `vendor_quotation_items` | Vendor quote lines | Lead time & unit price |
| 65 | `purchase_orders` | Approved supplier orders | No delete when received/closed |
| 66 | `purchase_order_items` | PO lines | `received_qty <= ordered_qty` |
| 67 | `supplier_invoices` | AP vendor bills | Unique `(tenant_id, vendor_id, supplier_invoice_number)`; 3-way `match_status` |
| 68 | `supplier_invoice_items` | Vendor bill lines | Links PO item |
| 69 | `supplier_payments` | Payment records (no live bank payout in MVP) | `execution_mode`: `manual_record`, `simulated`, `external_approved` |
| 70 | `supplier_payment_allocations` | Payment ↔ Bill settlements | Unique `(tenant_id, supplier_payment_id, supplier_invoice_id)` |

### Phase 6 — Finance (Domain F) — 9 tables

| # | Table | Purpose | Key Constraints / Notes |
|---|---|---|---|
| 71 | `chart_of_accounts` | Account hierarchy | `asset`, `liability`, `equity`, `revenue`, `expense`; group vs leaf flag |
| 72 | `accounting_periods` | Open/soft-closed/closed periods | `end_date >= start_date` |
| 73 | `journal_entries` | GL journal header | Deferred double-entry trigger; immutable once posted; unique original source |
| 74 | `journal_lines` | GL debit/credit lines | Strictly one-sided `CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))` |
| 75 | `accounts_receivable` | AR open-item sub-ledger | Generated `outstanding_amount = original_amount - settled_amount`; 1:1 with `invoices` |
| 76 | `accounts_payable` | AP open-item sub-ledger | Generated `outstanding_amount`; 1:1 with `supplier_invoices` |
| 77 | `expenses` | Operating & handed-over expenses | Links GL account, cost centre, journal entry |
| 78 | `bank_accounts` | Masked bank/cash metadata | `masked_account_no` only — zero secrets |
| 79 | `cash_transactions` | Cash & bank movement ledger | `inflow` / `outflow` |

### Phase 7 — HR, Compensation, Recruitment & Payroll Drafts (Domain G) — 14 tables

| # | Table | Purpose | Key Constraints / Notes |
|---|---|---|---|
| 80 | `employees` | Directory master (non-salary) | Self-ref `manager_id`; unique `(tenant_id, employee_code)` |
| 81 | `employee_compensation` | **Highly restricted** salary/CTC table | Isolated RLS (`hr.compensation.read`/`manage`) |
| 82 | `attendance` | Daily attendance register | Unique `(tenant_id, employee_id, attendance_date)`; correction link |
| 83 | `leave_types` | Leave policy definitions | Quota, paid flag, carry-forward cap |
| 84 | `leave_balances` | Employee leave balance projection | Generated `available_days = opening + accrued - used - pending` |
| 85 | `leave_requests` | Leave workflow requests | `end_date >= start_date` |
| 86 | `employee_expenses` | Employee expense claims | Links `expenses` for finance handover |
| 87 | `job_openings` | Recruitment roles | Branch/department scoped |
| 88 | `candidates` | Applicant profiles | Resume document reference |
| 89 | `job_applications` | Candidate pipeline | Unique `(tenant_id, job_opening_id, candidate_id)` |
| 90 | `interviews` | Round scheduling & feedback | Recommendation enum |
| 91 | `payroll_import_batches` | Payroll CSV/XLSX import header | Draft & validation only — no payment execution |
| 92 | `payroll_import_rows` | **Highly restricted** imported payroll lines | Variance %, validation errors JSONB |
| 93 | `payroll_journal_drafts` | HR → Finance handoff record | 1:1 with batch; links draft `journal_entries` |

### Phase 8 — Workflow, Documents, AI Agents & Integrations (Domains H, I, J, K) — 18 tables

| # | Table | Purpose | Key Constraints / Notes |
|---|---|---|---|
| 94 | `workflow_definitions` | Versioned approval rules | `requires_maker_checker` flag |
| 95 | `workflow_instances` | Runtime workflow state | Tracks polymorphic `(entity_type, entity_id)` |
| 96 | `approval_steps` | Ordered approval stages | Unique `(tenant_id, workflow_instance_id, step_order)` |
| 97 | `approval_requests` | Individual approver tasks | `CHECK` prevents self-approval when maker-checker enabled |
| 98 | `approval_history` | Append-only decision trail | `app.prevent_mutation()` |
| 99 | `documents` | Private storage metadata | Classification-aware RLS (`restricted_hr`, `restricted_finance`, etc.) |
| 100 | `document_versions` | Immutable file versions | Unique `storage_key`; `sha256_checksum`; `scan_status` |
| 101 | `document_extraction_jobs` | AI/OCR extraction drafts | Never auto-posted; tracks confidence & reviewer edits |
| 102 | `ai_agents` | Tenant agent registry | Domain catalog (`orchestrator`, `hr`, `sales`, etc.) |
| 103 | `agent_policies` | Versioned autonomy & kill switch | MVP capped at `L0`–`L2`; `allowed_tools` / `disabled_tools` / `approval_required_tools` |
| 104 | `agent_runs` | Agent execution records | Stores `source_references`, `correlation_id`, `status` |
| 105 | `agent_tool_executions` | Typed tool invocation logs | Summarized input/output & denial status |
| 106 | `agent_approvals` | Human-in-the-loop review queue | Proposed write payload + impact summary |
| 107 | `agent_execution_logs` | Append-only telemetry | `app.prevent_mutation()` |
| 108 | `integrations` | External connector registry | `mode`: `simulated` vs `live`; secrets stored externally |
| 109 | `integration_events` | Outbound/inbound run log | Retry attempts & dead-letter status |
| 110 | `webhook_events` | Inbound webhook verification | Unique `(tenant_id, provider, external_event_id)` replay guard |
| 111 | `outbox_events` | Transactional event queue | Leasing (`locked_by`, `locked_at`), retries, dead-letter |

---

## 3. Core Status State Machines

- **Quotation:** `draft → submitted → approved/rejected/returned → sent → accepted/expired/cancelled`
- **Sales Order:** `draft → confirmed → partially_fulfilled → fulfilled → invoiced → closed` (or `cancelled`)
- **Dispatch:** `draft → packed → dispatched → in_transit → delivered/exception` (or `cancelled`)
- **Invoice:** `draft → submitted → posted → partially_paid → paid` (or `overdue`, `void`, `reversed`)
- **Purchase Order:** `draft → submitted → approved → partially_received → received → closed` (or `cancelled`)
- **Supplier Invoice:** `draft → submitted → approved → posted → partially_paid → paid` (or `disputed`, `reversed`, `void`)
- **Journal Entry:** `draft → submitted → approved → posted` (corrections transition `posted → reversed` with linked reversal journal)
- **Leave Request:** `draft → submitted → approved/rejected/cancelled`
- **Payroll Batch:** `uploaded → validating → needs_review/validated → journal_draft_created → handed_to_finance` (or `cancelled`)
