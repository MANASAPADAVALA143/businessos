-- ============================================================================
-- GNANOVA Agentic Business OS — Performance & Security Indexes
-- File: DATABASE_INDEXES.sql
-- Version: 1.0.0
-- Execution Order: 2 of 4 (after SUPABASE_SCHEMA.sql, before RLS_POLICIES.sql)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PHASE 1: SAAS FOUNDATION, RLS HOT PATHS, AUDIT & IDEMPOTENCY
-- ----------------------------------------------------------------------------
-- RLS InitPlan & helper hot-path indexes
CREATE INDEX idx_memberships_user_tenant_active
    ON public.memberships (user_id, tenant_id)
    WHERE status = 'active';

CREATE INDEX idx_memberships_tenant_status
    ON public.memberships (tenant_id, status);

CREATE INDEX idx_membership_roles_lookup
    ON public.membership_roles (tenant_id, membership_id, role_id);

CREATE INDEX idx_role_permissions_lookup
    ON public.role_permissions (tenant_id, role_id, permission_id);

CREATE INDEX idx_mba_lookup
    ON public.membership_branch_access (tenant_id, membership_id, branch_id);

CREATE INDEX idx_branches_tenant_status
    ON public.branches (tenant_id, status);

CREATE INDEX idx_locations_tenant_branch
    ON public.locations (tenant_id, branch_id, status);

CREATE INDEX idx_departments_tenant_branch
    ON public.departments (tenant_id, branch_id, status);

CREATE INDEX idx_departments_tenant_parent
    ON public.departments (tenant_id, parent_id);

CREATE INDEX idx_user_profiles_email_lower
    ON public.user_profiles (lower(email));

CREATE INDEX idx_user_invitations_tenant_email_pending
    ON public.user_invitations (tenant_id, lower(email))
    WHERE status = 'pending';

CREATE INDEX idx_user_invitations_expires
    ON public.user_invitations (expires_at)
    WHERE status = 'pending';

CREATE INDEX idx_audit_logs_tenant_created
    ON public.audit_logs (tenant_id, created_at DESC);

CREATE INDEX idx_audit_logs_tenant_entity
    ON public.audit_logs (tenant_id, entity_type, entity_id, created_at DESC);

CREATE INDEX idx_audit_logs_tenant_actor
    ON public.audit_logs (tenant_id, actor_id, created_at DESC);

CREATE INDEX idx_audit_logs_correlation
    ON public.audit_logs (correlation_id)
    WHERE correlation_id IS NOT NULL;

CREATE INDEX idx_idempotency_expires
    ON public.idempotency_keys (expires_at);

-- ----------------------------------------------------------------------------
-- PHASE 2: BUSINESS MASTER DATA
-- ----------------------------------------------------------------------------
CREATE INDEX idx_tax_codes_tenant_active
    ON public.tax_codes (tenant_id, effective_from, effective_to)
    WHERE status = 'active';

CREATE INDEX idx_cost_centres_tenant_dept
    ON public.cost_centres (tenant_id, department_id, status);

CREATE INDEX idx_product_categories_tenant_parent
    ON public.product_categories (tenant_id, parent_id);

CREATE INDEX idx_products_tenant_category_status
    ON public.products (tenant_id, category_id, status);

CREATE INDEX idx_products_tenant_barcode
    ON public.products (tenant_id, barcode)
    WHERE barcode IS NOT NULL;

CREATE INDEX idx_products_name_trgm
    ON public.products USING gin (name gin_trgm_ops);

CREATE INDEX idx_products_sku_trgm
    ON public.products USING gin (sku gin_trgm_ops);

CREATE INDEX idx_warehouses_tenant_branch
    ON public.warehouses (tenant_id, branch_id, status);

CREATE INDEX idx_customers_tenant_status
    ON public.customers (tenant_id, status);

CREATE INDEX idx_customers_tenant_owner
    ON public.customers (tenant_id, owner_user_id)
    WHERE owner_user_id IS NOT NULL;

CREATE INDEX idx_customers_name_trgm
    ON public.customers USING gin (name gin_trgm_ops);

CREATE INDEX idx_customers_email_lower
    ON public.customers (tenant_id, lower(email))
    WHERE email IS NOT NULL;

CREATE INDEX idx_customer_contacts_customer
    ON public.customer_contacts (tenant_id, customer_id);

CREATE INDEX idx_customer_addresses_customer_type
    ON public.customer_addresses (tenant_id, customer_id, address_type);

CREATE INDEX idx_vendors_tenant_status
    ON public.vendors (tenant_id, status);

CREATE INDEX idx_vendors_name_trgm
    ON public.vendors USING gin (name gin_trgm_ops);

CREATE INDEX idx_vendor_contacts_vendor
    ON public.vendor_contacts (tenant_id, vendor_id);

CREATE INDEX idx_vendor_bank_vendor
    ON public.vendor_bank_accounts (tenant_id, vendor_id, status);

-- ----------------------------------------------------------------------------
-- PHASE 3: INVENTORY & STOCK MANAGEMENT
-- ----------------------------------------------------------------------------
CREATE INDEX idx_stock_balances_product
    ON public.stock_balances (tenant_id, product_id);

CREATE INDEX idx_stock_balances_low_stock
    ON public.stock_balances (tenant_id, warehouse_id, available_qty);

CREATE INDEX idx_stock_movements_prod_wh_time
    ON public.stock_movements (tenant_id, product_id, warehouse_id, occurred_at DESC);

CREATE INDEX idx_stock_movements_source
    ON public.stock_movements (tenant_id, source_type, source_id);

CREATE INDEX idx_stock_movements_type_time
    ON public.stock_movements (tenant_id, movement_type, occurred_at DESC);

CREATE INDEX idx_stock_reservations_active
    ON public.stock_reservations (tenant_id, warehouse_id, product_id)
    WHERE status IN ('active', 'partially_consumed');

CREATE INDEX idx_stock_reservations_so_item
    ON public.stock_reservations (tenant_id, sales_order_item_id)
    WHERE sales_order_item_id IS NOT NULL;

CREATE INDEX idx_stock_transfers_tenant_status
    ON public.stock_transfers (tenant_id, status, transfer_date DESC);

CREATE INDEX idx_stock_transfer_items_transfer
    ON public.stock_transfer_items (tenant_id, transfer_id);

CREATE INDEX idx_stock_adjustments_tenant_wh_status
    ON public.stock_adjustments (tenant_id, warehouse_id, status, adjustment_date DESC);

CREATE INDEX idx_stock_adj_items_adj
    ON public.stock_adjustment_items (tenant_id, adjustment_id);

CREATE INDEX idx_stock_counts_tenant_wh_status
    ON public.stock_counts (tenant_id, warehouse_id, status, count_date DESC);

CREATE INDEX idx_stock_count_items_count
    ON public.stock_count_items (tenant_id, stock_count_id);

CREATE INDEX idx_goods_receipts_tenant_po
    ON public.goods_receipts (tenant_id, purchase_order_id)
    WHERE purchase_order_id IS NOT NULL;

CREATE INDEX idx_goods_receipts_tenant_vendor_time
    ON public.goods_receipts (tenant_id, vendor_id, received_at DESC);

CREATE INDEX idx_grn_items_grn
    ON public.goods_receipt_items (tenant_id, goods_receipt_id);

CREATE INDEX idx_grn_items_po_item
    ON public.goods_receipt_items (tenant_id, purchase_order_item_id)
    WHERE purchase_order_item_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- PHASE 4: SALES & CRM
-- ----------------------------------------------------------------------------
CREATE INDEX idx_leads_tenant_status_owner
    ON public.leads (tenant_id, status, owner_user_id);

CREATE INDEX idx_leads_tenant_email_lower
    ON public.leads (tenant_id, lower(email))
    WHERE email IS NOT NULL;

CREATE INDEX idx_leads_tenant_phone
    ON public.leads (tenant_id, phone)
    WHERE phone IS NOT NULL;

CREATE INDEX idx_leads_tenant_source
    ON public.leads (tenant_id, source_id);

CREATE INDEX idx_leads_company_trgm
    ON public.leads USING gin (company_name gin_trgm_ops)
    WHERE company_name IS NOT NULL;

CREATE INDEX idx_leads_next_action
    ON public.leads (tenant_id, owner_user_id, next_action_at)
    WHERE status NOT IN ('disqualified', 'converted') AND next_action_at IS NOT NULL;

CREATE INDEX idx_lead_activities_lead_time
    ON public.lead_activities (tenant_id, lead_id, occurred_at DESC);

CREATE INDEX idx_opportunities_tenant_stage_owner
    ON public.opportunities (tenant_id, stage, owner_user_id);

CREATE INDEX idx_opportunities_tenant_customer
    ON public.opportunities (tenant_id, customer_id);

CREATE INDEX idx_opportunities_close_date
    ON public.opportunities (tenant_id, expected_close_date)
    WHERE stage NOT IN ('won', 'lost');

CREATE INDEX idx_osh_opportunity_time
    ON public.opportunity_stage_history (tenant_id, opportunity_id, changed_at DESC);

CREATE INDEX idx_follow_ups_owner_due_pending
    ON public.follow_ups (tenant_id, owner_user_id, due_at)
    WHERE status = 'pending';

CREATE INDEX idx_follow_ups_entity
    ON public.follow_ups (tenant_id, entity_type, entity_id);

CREATE INDEX idx_quotations_tenant_customer_status
    ON public.quotations (tenant_id, customer_id, status, quote_date DESC);

CREATE INDEX idx_quotations_tenant_branch_status
    ON public.quotations (tenant_id, branch_id, status);

CREATE INDEX idx_quotation_items_quotation
    ON public.quotation_items (tenant_id, quotation_id);

CREATE INDEX idx_sales_orders_tenant_customer_status
    ON public.sales_orders (tenant_id, customer_id, status, order_date DESC);

CREATE INDEX idx_sales_orders_tenant_branch_status
    ON public.sales_orders (tenant_id, branch_id, status);

CREATE INDEX idx_sales_order_items_so
    ON public.sales_order_items (tenant_id, sales_order_id);

CREATE INDEX idx_sales_order_items_product
    ON public.sales_order_items (tenant_id, product_id);

CREATE INDEX idx_pick_lists_so_status
    ON public.pick_lists (tenant_id, sales_order_id, status);

CREATE INDEX idx_pick_list_items_pick
    ON public.pick_list_items (tenant_id, pick_list_id);

CREATE INDEX idx_dispatches_so_status
    ON public.dispatches (tenant_id, sales_order_id, status);

CREATE INDEX idx_dispatch_items_dispatch
    ON public.dispatch_items (tenant_id, dispatch_id);

CREATE INDEX idx_invoices_tenant_customer_status
    ON public.invoices (tenant_id, customer_id, status, invoice_date DESC);

CREATE INDEX idx_invoices_tenant_due_open
    ON public.invoices (tenant_id, due_date)
    WHERE status IN ('posted', 'partially_paid', 'overdue');

CREATE INDEX idx_invoice_items_invoice
    ON public.invoice_items (tenant_id, invoice_id);

CREATE INDEX idx_customer_receipts_tenant_customer
    ON public.customer_receipts (tenant_id, customer_id, receipt_date DESC);

CREATE INDEX idx_receipt_alloc_invoice
    ON public.receipt_allocations (tenant_id, invoice_id);

CREATE INDEX idx_sales_returns_tenant_so
    ON public.sales_returns (tenant_id, sales_order_id, status);

CREATE INDEX idx_sales_return_items_sr
    ON public.sales_return_items (tenant_id, sales_return_id);

-- ----------------------------------------------------------------------------
-- PHASE 5: PROCUREMENT
-- ----------------------------------------------------------------------------
CREATE INDEX idx_pr_tenant_status_requester
    ON public.purchase_requisitions (tenant_id, status, requester_user_id);

CREATE INDEX idx_pri_pr
    ON public.purchase_requisition_items (tenant_id, purchase_requisition_id);

CREATE INDEX idx_vq_pr_vendor
    ON public.vendor_quotations (tenant_id, purchase_requisition_id, vendor_id);

CREATE INDEX idx_vqi_vq
    ON public.vendor_quotation_items (tenant_id, vendor_quotation_id);

CREATE INDEX idx_po_tenant_vendor_status
    ON public.purchase_orders (tenant_id, vendor_id, status, po_date DESC);

CREATE INDEX idx_po_tenant_branch_status
    ON public.purchase_orders (tenant_id, branch_id, status);

CREATE INDEX idx_poi_po
    ON public.purchase_order_items (tenant_id, purchase_order_id);

CREATE INDEX idx_si_tenant_vendor_status
    ON public.supplier_invoices (tenant_id, vendor_id, status, due_date);

CREATE INDEX idx_si_tenant_po
    ON public.supplier_invoices (tenant_id, purchase_order_id)
    WHERE purchase_order_id IS NOT NULL;

CREATE INDEX idx_sii_si
    ON public.supplier_invoice_items (tenant_id, supplier_invoice_id);

CREATE INDEX idx_sp_tenant_vendor_date
    ON public.supplier_payments (tenant_id, vendor_id, payment_date DESC);

CREATE INDEX idx_spa_invoice
    ON public.supplier_payment_allocations (tenant_id, supplier_invoice_id);

-- ----------------------------------------------------------------------------
-- PHASE 6: FINANCE
-- ----------------------------------------------------------------------------
CREATE INDEX idx_coa_tenant_type_active
    ON public.chart_of_accounts (tenant_id, account_type)
    WHERE is_active = true;

CREATE INDEX idx_coa_tenant_parent
    ON public.chart_of_accounts (tenant_id, parent_id);

CREATE INDEX idx_acc_periods_tenant_dates
    ON public.accounting_periods (tenant_id, start_date, end_date, status);

CREATE INDEX idx_je_tenant_period_status
    ON public.journal_entries (tenant_id, period_id, status, posting_date DESC);

CREATE INDEX idx_je_tenant_source
    ON public.journal_entries (tenant_id, source_type, source_id)
    WHERE source_id IS NOT NULL;

CREATE INDEX idx_jl_entry
    ON public.journal_lines (tenant_id, journal_entry_id);

CREATE INDEX idx_jl_account_entry
    ON public.journal_lines (tenant_id, account_id, journal_entry_id);

CREATE INDEX idx_jl_cost_centre
    ON public.journal_lines (tenant_id, cost_centre_id)
    WHERE cost_centre_id IS NOT NULL;

CREATE INDEX idx_ar_tenant_aging
    ON public.accounts_receivable (tenant_id, due_date, customer_id)
    WHERE status IN ('open', 'partially_settled', 'overdue');

CREATE INDEX idx_ap_tenant_aging
    ON public.accounts_payable (tenant_id, due_date, vendor_id)
    WHERE status IN ('open', 'partially_settled', 'overdue');

CREATE INDEX idx_expenses_tenant_status_date
    ON public.expenses (tenant_id, status, expense_date DESC);

CREATE INDEX idx_cash_txn_account_date
    ON public.cash_transactions (tenant_id, bank_account_id, transaction_date DESC);

-- ----------------------------------------------------------------------------
-- PHASE 7: HR
-- ----------------------------------------------------------------------------
CREATE INDEX idx_employees_tenant_dept_status
    ON public.employees (tenant_id, department_id, status);

CREATE INDEX idx_employees_tenant_manager
    ON public.employees (tenant_id, manager_id)
    WHERE manager_id IS NOT NULL;

CREATE INDEX idx_employees_name_trgm
    ON public.employees USING gin ((first_name || ' ' || last_name) gin_trgm_ops);

CREATE INDEX idx_emp_comp_employee_eff
    ON public.employee_compensation (tenant_id, employee_id, effective_from DESC);

CREATE INDEX idx_attendance_tenant_date_status
    ON public.attendance (tenant_id, attendance_date DESC, status);

CREATE INDEX idx_leave_balances_emp_year
    ON public.leave_balances (tenant_id, employee_id, period_year);

CREATE INDEX idx_leave_requests_tenant_status
    ON public.leave_requests (tenant_id, status, start_date DESC);

CREATE INDEX idx_leave_requests_emp_dates
    ON public.leave_requests (tenant_id, employee_id, start_date, end_date);

CREATE INDEX idx_emp_expenses_emp_status
    ON public.employee_expenses (tenant_id, employee_id, status);

CREATE INDEX idx_job_openings_tenant_status
    ON public.job_openings (tenant_id, status);

CREATE INDEX idx_candidates_tenant_email_lower
    ON public.candidates (tenant_id, lower(email));

CREATE INDEX idx_job_apps_opening_stage
    ON public.job_applications (tenant_id, job_opening_id, stage);

CREATE INDEX idx_interviews_app_time
    ON public.interviews (tenant_id, job_application_id, scheduled_at);

CREATE INDEX idx_pib_tenant_status
    ON public.payroll_import_batches (tenant_id, status, period_start DESC);

CREATE INDEX idx_pir_batch_validation
    ON public.payroll_import_rows (tenant_id, batch_id, validation_status);

-- ----------------------------------------------------------------------------
-- PHASE 8: WORKFLOW, DOCUMENTS, AI AGENTS & INTEGRATIONS
-- ----------------------------------------------------------------------------
CREATE INDEX idx_wf_inst_entity
    ON public.workflow_instances (tenant_id, entity_type, entity_id);

CREATE INDEX idx_wf_inst_status
    ON public.workflow_instances (tenant_id, status, started_at DESC);

CREATE INDEX idx_approval_req_inbox_user
    ON public.approval_requests (tenant_id, assigned_approver_id, due_at)
    WHERE decision = 'pending' AND assigned_approver_id IS NOT NULL;

CREATE INDEX idx_approval_req_inbox_role
    ON public.approval_requests (tenant_id, assigned_role_id, due_at)
    WHERE decision = 'pending' AND assigned_role_id IS NOT NULL;

CREATE INDEX idx_approval_history_req_time
    ON public.approval_history (tenant_id, approval_request_id, created_at DESC);

CREATE INDEX idx_documents_entity
    ON public.documents (tenant_id, entity_type, entity_id)
    WHERE entity_id IS NOT NULL;

CREATE INDEX idx_documents_bucket_class
    ON public.documents (tenant_id, bucket_name, classification, status);

CREATE INDEX idx_dej_review_queue
    ON public.document_extraction_jobs (tenant_id, review_status, created_at DESC)
    WHERE job_status = 'extracted';

CREATE INDEX idx_agent_policies_active
    ON public.agent_policies (tenant_id, agent_id)
    WHERE is_active = true;

CREATE INDEX idx_agent_runs_tenant_time
    ON public.agent_runs (tenant_id, agent_id, started_at DESC);

CREATE INDEX idx_agent_runs_correlation
    ON public.agent_runs (correlation_id)
    WHERE correlation_id IS NOT NULL;

CREATE INDEX idx_ate_run_time
    ON public.agent_tool_executions (tenant_id, agent_run_id, executed_at);

CREATE INDEX idx_agent_approvals_pending
    ON public.agent_approvals (tenant_id, status, created_at DESC)
    WHERE status = 'pending';

CREATE INDEX idx_ael_run_time
    ON public.agent_execution_logs (tenant_id, agent_run_id, created_at);

CREATE INDEX idx_integration_events_status_time
    ON public.integration_events (tenant_id, integration_id, status, created_at DESC);

CREATE INDEX idx_webhook_events_pending
    ON public.webhook_events (tenant_id, status, received_at)
    WHERE status IN ('received', 'verified', 'failed');

CREATE INDEX idx_outbox_events_poll
    ON public.outbox_events (status, next_retry_at, created_at)
    WHERE status IN ('pending', 'failed');

CREATE INDEX idx_outbox_events_tenant_agg
    ON public.outbox_events (tenant_id, aggregate_type, aggregate_id);

-- ============================================================================
-- END OF DATABASE_INDEXES.sql
-- ============================================================================
