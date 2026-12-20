# 4. Logical Database Structure

**Important:** This is a logical target model. It is not an instruction to create tables immediately. Inspect the existing database and reuse compatible entities. Produce an entity mapping and migration plan before any schema change. Avoid duplicate customer, employee, inventory, finance or workflow ledgers.

## 4.1 Global conventions
- Primary key: UUID unless the existing schema uses another consistent strategy.
- Tenant-owned rows: `tenant_id NOT NULL` and tenant-scoped foreign keys where feasible.
- Common fields: `id`, `tenant_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `version` (optimistic concurrency where useful).
- Soft delete/archive only for master data where appropriate; never soft-delete posted financial or stock ledger history as a substitute for reversal.
- Money: fixed precision decimal/numeric, never floating point. Store currency code.
- Quantity: numeric precision appropriate to UOM.
- Time: UTC timestamps; retain tenant timezone for display and date-boundary calculations.
- Status fields: constrained enum/check or lookup table; state transitions enforced in domain service.
- Use explicit source references and unique constraints to prevent duplicate generated records.

## 4.2 Entity domains

### Identity, tenancy and access
| Table | Purpose | Key fields |
|---|---|---|
| tenants | Company tenant | legal_name, display_name, base_currency, timezone, fiscal_year_start, status |
| tenant_memberships | User-to-tenant membership | tenant_id, user_id, status |
| branches | Business branches | tenant_id, code, name, address, status |
| departments | Organisation departments | tenant_id, branch_id nullable, code, name |
| locations | Physical/business locations | tenant_id, branch_id, name, type |
| warehouses | Stock locations | tenant_id, branch_id, code, name, status |
| roles | Tenant roles | tenant_id, name, description |
| permissions | Permission catalog | key, description |
| role_permissions | Role-to-permission mapping | tenant_id, role_id, permission_id |
| membership_roles | Membership-to-role mapping | tenant_id, membership_id, role_id |
| audit_events | Append-only audit trail | tenant_id, actor_id, action, entity_type, entity_id, before/after metadata, correlation_id |

If using Supabase Auth, auth identities remain in the auth provider. Do not duplicate password credentials in application tables.

### Shared masters
| Table | Purpose | Key fields |
|---|---|---|
| customers | Customer master | tenant_id, customer_code, name, tax_id, credit_limit, payment_terms, status |
| customer_contacts | Customer contacts | tenant_id, customer_id, name, email, phone, role |
| customer_addresses | Customer addresses | tenant_id, customer_id, address_type, address fields |
| vendors | Vendor master | tenant_id, vendor_code, name, tax_id, payment_terms, status |
| vendor_contacts | Vendor contacts | tenant_id, vendor_id, name, email, phone |
| items | Product/service master | tenant_id, sku, name, category_id, base_uom_id, tax_category_id, status |
| item_categories | Item classification | tenant_id, parent_id, name |
| units_of_measure | UOM master | tenant_id or global catalog, code, name, precision |
| item_uom_conversions | UOM conversions | tenant_id, item_id, from_uom_id, to_uom_id, factor |
| tax_codes | Configurable tax codes | tenant_id, code, rate, jurisdiction, effective dates |
| document_sequences | Numbering rules | tenant_id, document_type, branch_id, prefix, next_number |

### CRM and sales
| Table | Purpose | Key fields |
|---|---|---|
| leads | Prospect record | tenant_id, company_name, contact, email, phone, source_id, owner_id, status |
| lead_sources | Source catalog | tenant_id, name, campaign_id nullable |
| lead_activities | Calls/notes/tasks | tenant_id, lead_id, type, occurred_at, owner_id, notes |
| opportunities | Sales deal | tenant_id, customer_id nullable, lead_id nullable, stage, amount, currency, probability, expected_close |
| opportunity_stage_history | Stage transitions | tenant_id, opportunity_id, from_stage, to_stage, changed_by, changed_at |
| follow_ups | Next action/reminder | tenant_id, entity_type, entity_id, owner_id, due_at, status |
| quotations | Commercial offer | tenant_id, customer_id, number, status, valid_until, currency, subtotal, tax_total, grand_total |
| quotation_lines | Quotation items | tenant_id, quotation_id, item_id, description, quantity, unit_price, discount, tax |
| sales_orders | Confirmed order | tenant_id, customer_id, quotation_id, number, status, currency, totals |
| sales_order_lines | Order items | tenant_id, sales_order_id, item_id, quantity, fulfilled_quantity, unit_price |
| sales_invoices | Customer invoice | tenant_id, customer_id, sales_order_id, number, status, invoice_date, due_date, totals |
| sales_invoice_lines | Invoice lines | tenant_id, invoice_id, source_order_line_id, item_id, quantity, amounts |
| customer_receipts | Money received record | tenant_id, customer_id, receipt_number, date, amount, currency, status |
| receipt_allocations | Receipt-to-invoice allocation | tenant_id, receipt_id, invoice_id, allocated_amount |
| sales_returns | Return header | tenant_id, customer_id, sales_order_id, status, reason |
| sales_return_lines | Return lines | tenant_id, return_id, item_id, quantity, disposition |

### Procurement and inventory
| Table | Purpose | Key fields |
|---|---|---|
| purchase_requisitions | Internal request | tenant_id, requester_id, branch_id, cost_centre_id, status, required_date |
| purchase_requisition_lines | Requested items | tenant_id, requisition_id, item_id, quantity, estimated_price |
| vendor_quotations | Vendor offer | tenant_id, vendor_id, requisition_id, quote_date, validity, totals |
| purchase_orders | Approved supplier order | tenant_id, vendor_id, requisition_id, number, status, totals |
| purchase_order_lines | PO items | tenant_id, purchase_order_id, item_id, ordered_qty, received_qty, unit_price |
| goods_receipts | Receipt header | tenant_id, purchase_order_id, warehouse_id, number, status, received_at |
| goods_receipt_lines | Received quantities | tenant_id, goods_receipt_id, purchase_order_line_id, received_qty, accepted_qty, rejected_qty |
| stock_movements | Authoritative movement ledger | tenant_id, item_id, warehouse_id, movement_type, quantity_delta, source_type, source_id, occurred_at |
| stock_reservations | Reserved quantity | tenant_id, item_id, warehouse_id, sales_order_line_id, quantity, status |
| stock_counts | Physical count header | tenant_id, warehouse_id, status, count_date |
| stock_count_lines | Count results | tenant_id, stock_count_id, item_id, counted_qty, system_qty, variance |
| stock_transfers | Transfer header | tenant_id, from_warehouse_id, to_warehouse_id, status |
| stock_transfer_lines | Transfer items | tenant_id, transfer_id, item_id, quantity |
| pick_lists | Pick work | tenant_id, sales_order_id, warehouse_id, status |
| pick_list_lines | Pick details | tenant_id, pick_list_id, sales_order_line_id, requested_qty, picked_qty |
| dispatches | Dispatch header | tenant_id, sales_order_id, status, dispatched_at, proof_reference |
| dispatch_lines | Dispatched items | tenant_id, dispatch_id, sales_order_line_id, quantity |

Inventory balances should be derived from movements and reservations or maintained as a transactionally updated projection with reconciliation. Define the authoritative source and consistency strategy.

### Finance
| Table | Purpose | Key fields |
|---|---|---|
| chart_of_accounts | Account catalog | tenant_id, code, name, account_type, parent_id, active |
| accounting_periods | Open/closed periods | tenant_id, start_date, end_date, status |
| journal_entries | Journal header | tenant_id, journal_number, source_type, source_id, status, posting_date |
| journal_lines | Debit/credit lines | tenant_id, journal_entry_id, account_id, debit, credit, cost_centre_id |
| accounts_receivable | AR open item/projection | tenant_id, customer_id, invoice_id, original_amount, outstanding_amount, due_date |
| supplier_invoices | AP invoice | tenant_id, vendor_id, purchase_order_id nullable, number, status, totals |
| supplier_invoice_lines | AP lines | tenant_id, supplier_invoice_id, item/expense reference, amounts |
| supplier_payments | Payment record/status | tenant_id, vendor_id, amount, currency, status; execution separately controlled |
| expenses | Expense record | tenant_id, category_id, amount, currency, source_claim_id nullable, status |
| bank_accounts | Bank account metadata | tenant_id, name, masked_reference, currency; secrets never stored in plaintext |
| cash_transactions | Cash/bank movement | tenant_id, account_id, source_type, source_id, amount, direction, status |

Use the existing finance module as the sole posting authority. If it already owns journals, AR or AP, extend it rather than creating parallel tables.

### HR
| Table | Purpose | Key fields |
|---|---|---|
| employees | Employee master | tenant_id, employee_code, user_id nullable, department_id, manager_id, status, joining_date |
| employee_compensation | Restricted salary data | tenant_id, employee_id, effective_from, components, currency |
| job_openings | Recruitment role | tenant_id, title, department_id, status |
| candidates | Candidate master | tenant_id, name, email, phone, source |
| job_applications | Candidate pipeline | tenant_id, candidate_id, job_opening_id, status |
| interviews | Interview schedule | tenant_id, application_id, scheduled_at, interviewer_id, feedback |
| attendance_records | Daily attendance | tenant_id, employee_id, attendance_date, status, source, correction_reference |
| leave_types | Leave catalog | tenant_id, name, policy_config |
| leave_balances | Balance projection | tenant_id, employee_id, leave_type_id, period, opening, accrued, used, available |
| leave_requests | Leave workflow | tenant_id, employee_id, leave_type_id, start_date, end_date, status |
| expense_claims | Employee claim | tenant_id, employee_id, category_id, amount, currency, status, finance_handover_status |
| payroll_import_batches | Payroll import | tenant_id, period, file_id, status, imported_by |
| payroll_import_rows | Imported payroll lines | tenant_id, batch_id, employee_id nullable, components, validation_status, errors |
| payroll_journal_drafts | Finance handoff reference | tenant_id, batch_id, journal_entry_id nullable, status |

Compensation, payroll and sensitive employee fields require field-level authorization and audit. Do not expose them merely because a user can view the employee directory.

### Workflow, documents, integrations and AI
| Table | Purpose | Key fields |
|---|---|---|
| workflow_definitions | Versioned workflow config | tenant_id, key, version, config, status |
| workflow_instances | Runtime instance | tenant_id, definition_id, entity_type, entity_id, status |
| approval_tasks | Individual decision | tenant_id, workflow_instance_id, approver_id/role, status, decision_at |
| approval_events | Decision history | tenant_id, task_id, actor_id, action, comment, created_at |
| documents | File metadata | tenant_id, storage_key, filename, mime_type, classification, owner |
| document_extractions | Parsed fields | tenant_id, document_id, extracted_json, confidence, review_status |
| integrations | Connector config metadata | tenant_id, provider, status, config_reference |
| integration_runs | Execution history | tenant_id, integration_id, external_id, status, started_at, finished_at |
| outbox_events | Transactional event queue | tenant_id, event_type, aggregate_id, payload, status, attempts |
| idempotency_keys | Request deduplication | tenant_id, key, operation, response_reference, expires_at |
| agent_runs | Agent execution | tenant_id, user_id, agent_type, request, status, correlation_id |
| agent_tool_calls | Tool execution log | tenant_id, agent_run_id, tool_name, input_summary, output_summary, status |
| agent_approvals | Human review | tenant_id, agent_run_id, action, status, reviewer_id |
| agent_policies | Versioned agent policy | tenant_id, agent_type, policy_version, policy_json, active |

## 4.3 Relationships (simplified)
- tenant 1—N memberships, branches, departments, customers, vendors, items, warehouses, transactions.
- lead 0..1—N opportunities; customer 1—N quotations/orders/invoices/receipts.
- quotation 1—N quotation lines; accepted quotation 0..1—1 sales order (enforce uniqueness if business rule is one-to-one).
- sales order 1—N lines; order lines 1—N reservations/picks/dispatch lines.
- purchase order 1—N lines; PO lines 1—N goods receipt lines.
- stock movement references a source transaction and item/warehouse.
- journal entry 1—N journal lines; journal source reference is unique where appropriate.
- employee 1—N attendance, leave requests, expense claims, payroll rows.
- workflow instance 1—N approval tasks/events.
- agent run 1—N tool calls and approvals.

## 4.4 Required indexes and constraints
- Index all tenant-scoped foreign keys and common filters.
- Unique `(tenant_id, customer_code)`, `(tenant_id, vendor_code)`, `(tenant_id, sku)`, `(tenant_id, employee_code)`.
- Unique document numbers by tenant, branch and document type.
- Duplicate lead matching must be configurable; avoid over-aggressive unique constraints on email alone.
- Unique idempotency key by tenant + operation.
- Unique source transaction reference for generated invoice/journal/receipt where applicable.
- Check non-negative line quantities/amounts where valid; enforce debit/credit rules.
- Enforce same-tenant relationships through composite constraints or backend validation.
- Prevent duplicate attendance employee/date rows unless multiple shifts are explicitly supported.
- Prevent overlapping/invalid leave requests according to policy.
- Prevent duplicate receipt allocations beyond receipt amount or invoice outstanding.

## 4.5 Migration requirements
1. Inventory existing tables, columns, constraints, RLS and relationships.
2. Map existing entities to this logical model (`reuse`, `extend`, `new`, `not applicable`).
3. Identify duplicate/conflicting sources of truth.
4. Propose additive migrations only; explain any destructive migration separately.
5. Add indexes/constraints after data validation.
6. Backfill with dry-run and rollback plan.
7. Test migrations against a sanitized staging copy.
8. Never run migrations against production without explicit approval.
