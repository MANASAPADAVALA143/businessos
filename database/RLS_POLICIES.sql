-- ============================================================================
-- GNANOVA Agentic Business OS — Row Level Security & Private Storage Policies
-- File: RLS_POLICIES.sql
-- Version: 1.0.0
-- Execution Order: 3 of 4 (after SUPABASE_SCHEMA.sql & DATABASE_INDEXES.sql)
--
-- SECURITY PRINCIPLES:
--   1. Default deny: revoke public/anon access on tenant tables.
--   2. Never trust client-supplied tenant_id or user-editable JWT user_metadata.
--   3. Resolve tenant membership & RBAC exclusively from auth.uid() + memberships.
--   4. Wrap auth.uid() in (SELECT auth.uid()) so Postgres uses InitPlan caching.
--   5. Pin search_path on every SECURITY DEFINER helper.
--   6. Separate RLS policies for restricted HR compensation, payroll, and vendor bank data.
--   7. Private Supabase Storage buckets with UUID-validated tenant-first path guards.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. LOCK DOWN ANON ROLE ON APPLICATION TABLES
-- ----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. AUTHORITATIVE TENANCY, RBAC & BRANCH HELPER FUNCTIONS (app schema)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app.is_tenant_member(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.memberships m
        WHERE m.tenant_id = p_tenant_id
          AND m.user_id = (SELECT auth.uid())
          AND m.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION app.is_tenant_owner(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.memberships m
        WHERE m.tenant_id = p_tenant_id
          AND m.user_id = (SELECT auth.uid())
          AND m.status = 'active'
          AND m.is_owner = true
    );
$$;

CREATE OR REPLACE FUNCTION app.has_permission(p_tenant_id UUID, p_permission_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.memberships m
        WHERE m.tenant_id = p_tenant_id
          AND m.user_id = (SELECT auth.uid())
          AND m.status = 'active'
          AND (
              m.is_owner = true
              OR EXISTS (
                  SELECT 1
                  FROM public.membership_roles mr
                  JOIN public.role_permissions rp
                    ON rp.tenant_id = mr.tenant_id AND rp.role_id = mr.role_id
                  JOIN public.permissions p
                    ON p.id = rp.permission_id
                  JOIN public.roles r
                    ON r.tenant_id = mr.tenant_id AND r.id = mr.role_id
                  WHERE mr.tenant_id = m.tenant_id
                    AND mr.membership_id = m.id
                    AND r.status = 'active'
                    AND p.key = p_permission_key
              )
          )
    );
$$;

CREATE OR REPLACE FUNCTION app.has_branch_access(p_tenant_id UUID, p_branch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.memberships m
        WHERE m.tenant_id = p_tenant_id
          AND m.user_id = (SELECT auth.uid())
          AND m.status = 'active'
          AND (
              m.is_owner = true
              OR m.all_branches = true
              OR p_branch_id IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM public.membership_branch_access mba
                  WHERE mba.tenant_id = m.tenant_id
                    AND mba.membership_id = m.id
                    AND mba.branch_id = p_branch_id
              )
          )
    );
$$;

CREATE OR REPLACE FUNCTION app.current_employee_id(p_tenant_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
    SELECT e.id
    FROM public.employees e
    WHERE e.tenant_id = p_tenant_id
      AND e.user_id = (SELECT auth.uid())
    LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION
    app.try_cast_uuid(TEXT),
    app.is_tenant_member(UUID),
    app.is_tenant_owner(UUID),
    app.has_permission(UUID, TEXT),
    app.has_branch_access(UUID, UUID),
    app.current_employee_id(UUID)
TO authenticated, service_role;

-- Atomic sequence & stock RPCs are executable only by authenticated users (domain-gated) / service_role
-- Note: Enforce permission checks inside FastAPI AND via RLS before calling these RPCs.
GRANT EXECUTE ON FUNCTION
    app.next_document_number(UUID, TEXT, UUID, TEXT),
    app.post_stock_movement(UUID, UUID, UUID, TEXT, NUMERIC, NUMERIC, TEXT, UUID, TEXT, CHAR, UUID, TEXT, TIMESTAMPTZ)
TO service_role;

-- PostgREST exposes `public` only. Wrap the stock ledger RPC so the API can call it
-- without adding the `app` schema to the Supabase Data API schema list.
CREATE OR REPLACE FUNCTION public.post_stock_movement(
    p_tenant_id         UUID,
    p_warehouse_id      UUID,
    p_product_id        UUID,
    p_movement_type     TEXT,
    p_quantity_delta    NUMERIC,
    p_unit_cost         NUMERIC,
    p_source_type       TEXT,
    p_source_id         UUID,
    p_movement_line_key TEXT DEFAULT 'default',
    p_currency_code     CHAR(3) DEFAULT 'INR',
    p_actor_id          UUID DEFAULT NULL,
    p_notes             TEXT DEFAULT NULL,
    p_occurred_at       TIMESTAMPTZ DEFAULT now()
)
RETURNS public.stock_movements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
    RETURN app.post_stock_movement(
        p_tenant_id, p_warehouse_id, p_product_id, p_movement_type, p_quantity_delta,
        p_unit_cost, p_source_type, p_source_id, p_movement_line_key, p_currency_code,
        p_actor_id, p_notes, p_occurred_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.post_stock_movement(UUID, UUID, UUID, TEXT, NUMERIC, NUMERIC, TEXT, UUID, TEXT, CHAR, UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_stock_movement(UUID, UUID, UUID, TEXT, NUMERIC, NUMERIC, TEXT, UUID, TEXT, CHAR, UUID, TEXT, TIMESTAMPTZ) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. ENABLE ROW LEVEL SECURITY ON ALL 111 PUBLIC TABLES
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', r.tablename);
    END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. HELPER MACRO: STANDARD TENANT + PERMISSION POLICIES
--    (Applied below where standard CRUD semantics fit cleanly.)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.apply_standard_tenant_rls(
    p_table     TEXT,
    p_read_perm TEXT,
    p_write_perm TEXT,
    p_branch_scoped BOOLEAN DEFAULT false
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
DECLARE
    v_branch_expr TEXT := CASE WHEN p_branch_scoped THEN ' AND app.has_branch_access(tenant_id, branch_id)' ELSE '' END;
BEGIN
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', p_table || '_select', p_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', p_table || '_insert', p_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', p_table || '_update', p_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', p_table || '_delete', p_table);

    EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (app.has_permission(tenant_id, %L)%s);',
        p_table || '_select', p_table, p_read_perm, v_branch_expr
    );
    EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (app.has_permission(tenant_id, %L)%s);',
        p_table || '_insert', p_table, p_write_perm, v_branch_expr
    );
    EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (app.has_permission(tenant_id, %L)%s) WITH CHECK (app.has_permission(tenant_id, %L)%s);',
        p_table || '_update', p_table, p_write_perm, v_branch_expr, p_write_perm, v_branch_expr
    );
    -- Note: Hard deletes are intentionally restricted to write permission; posted/ledger tables
    -- are additionally blocked by BEFORE DELETE triggers.
    EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (app.has_permission(tenant_id, %L)%s);',
        p_table || '_delete', p_table, p_write_perm, v_branch_expr
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. PHASE 1 — SAAS FOUNDATION POLICIES
-- ----------------------------------------------------------------------------

-- tenants: visible only to active members; updates by tenant owners/settings managers
CREATE POLICY tenants_select ON public.tenants
    FOR SELECT TO authenticated
    USING (app.is_tenant_member(id));

CREATE POLICY tenants_update ON public.tenants
    FOR UPDATE TO authenticated
    USING (app.has_permission(id, 'tenant.settings.manage'))
    WITH CHECK (app.has_permission(id, 'tenant.settings.manage'));

-- tenant_settings
SELECT app.apply_standard_tenant_rls('tenant_settings', 'tenant.settings.read', 'tenant.settings.manage', false);

-- branches, locations, departments
CREATE POLICY branches_select ON public.branches
    FOR SELECT TO authenticated
    USING (app.is_tenant_member(tenant_id) AND app.has_branch_access(tenant_id, id));
CREATE POLICY branches_insert ON public.branches
    FOR INSERT TO authenticated
    WITH CHECK (app.has_permission(tenant_id, 'tenant.org.manage'));
CREATE POLICY branches_update ON public.branches
    FOR UPDATE TO authenticated
    USING (app.has_permission(tenant_id, 'tenant.org.manage'))
    WITH CHECK (app.has_permission(tenant_id, 'tenant.org.manage'));

SELECT app.apply_standard_tenant_rls('locations', 'tenant.org.read', 'tenant.org.manage', true);
SELECT app.apply_standard_tenant_rls('departments', 'tenant.org.read', 'tenant.org.manage', true);

-- user_profiles: user reads/updates own profile; co-members in same active tenant can read directory profile
CREATE POLICY user_profiles_select ON public.user_profiles
    FOR SELECT TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR EXISTS (
            SELECT 1
            FROM public.memberships m_me
            JOIN public.memberships m_other ON m_other.tenant_id = m_me.tenant_id
            WHERE m_me.user_id = (SELECT auth.uid())
              AND m_me.status = 'active'
              AND m_other.user_id = user_profiles.id
              AND m_other.status IN ('active', 'invited')
        )
    );

CREATE POLICY user_profiles_update_self ON public.user_profiles
    FOR UPDATE TO authenticated
    USING (id = (SELECT auth.uid()))
    WITH CHECK (id = (SELECT auth.uid()));

-- permissions: global read-only catalog for authenticated users
CREATE POLICY permissions_select ON public.permissions
    FOR SELECT TO authenticated
    USING (true);

-- roles, role_permissions, memberships, membership_roles, membership_branch_access, user_invitations
SELECT app.apply_standard_tenant_rls('roles', 'roles.read', 'roles.manage', false);
SELECT app.apply_standard_tenant_rls('role_permissions', 'roles.read', 'roles.manage', false);

CREATE POLICY memberships_select ON public.memberships
    FOR SELECT TO authenticated
    USING (
        user_id = (SELECT auth.uid())
        OR app.has_permission(tenant_id, 'users.read')
    );
CREATE POLICY memberships_insert ON public.memberships
    FOR INSERT TO authenticated
    WITH CHECK (app.has_permission(tenant_id, 'users.manage'));
CREATE POLICY memberships_update ON public.memberships
    FOR UPDATE TO authenticated
    USING (app.has_permission(tenant_id, 'users.manage'))
    WITH CHECK (app.has_permission(tenant_id, 'users.manage'));

SELECT app.apply_standard_tenant_rls('membership_roles', 'users.read', 'users.manage', false);
SELECT app.apply_standard_tenant_rls('membership_branch_access', 'users.read', 'users.manage', false);
SELECT app.apply_standard_tenant_rls('user_invitations', 'users.read', 'users.manage', false);

-- audit_logs: append-only (SELECT only for audit.read; INSERT via service_role / trusted backend)
CREATE POLICY audit_logs_select ON public.audit_logs
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'audit.read'));

-- idempotency_keys: backend service_role only (zero direct client mutation)
CREATE POLICY idempotency_keys_select_owner ON public.idempotency_keys
    FOR SELECT TO authenticated
    USING (app.is_tenant_owner(tenant_id));

-- ----------------------------------------------------------------------------
-- 6. PHASE 2 — MASTER DATA POLICIES
-- ----------------------------------------------------------------------------
SELECT app.apply_standard_tenant_rls('document_sequences', 'tenant.settings.read', 'tenant.settings.manage', true);
SELECT app.apply_standard_tenant_rls('tax_codes', 'master.read', 'master.manage', false);
SELECT app.apply_standard_tenant_rls('cost_centres', 'master.read', 'master.manage', true);
SELECT app.apply_standard_tenant_rls('units_of_measure', 'master.read', 'master.manage', false);
SELECT app.apply_standard_tenant_rls('product_categories', 'products.read', 'products.manage', false);
SELECT app.apply_standard_tenant_rls('products', 'products.read', 'products.manage', false);
SELECT app.apply_standard_tenant_rls('product_uom_conversions', 'products.read', 'products.manage', false);
SELECT app.apply_standard_tenant_rls('warehouses', 'inventory.read', 'warehouses.manage', true);
SELECT app.apply_standard_tenant_rls('customers', 'customers.read', 'customers.write', true);
SELECT app.apply_standard_tenant_rls('customer_contacts', 'customers.read', 'customers.write', false);
SELECT app.apply_standard_tenant_rls('customer_addresses', 'customers.read', 'customers.write', false);
SELECT app.apply_standard_tenant_rls('vendors', 'vendors.read', 'vendors.write', true);
SELECT app.apply_standard_tenant_rls('vendor_contacts', 'vendors.read', 'vendors.write', false);

-- RESTRICTED: vendor_bank_accounts requires dedicated bank_read / bank_manage permission
SELECT app.apply_standard_tenant_rls('vendor_bank_accounts', 'vendors.bank.read', 'vendors.bank.manage', false);

-- ----------------------------------------------------------------------------
-- 7. PHASE 3 — INVENTORY POLICIES
-- ----------------------------------------------------------------------------
-- stock_balances & stock_movements are written strictly through app.post_stock_movement() / backend
CREATE POLICY stock_balances_select ON public.stock_balances
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'inventory.read'));

CREATE POLICY stock_movements_select ON public.stock_movements
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'inventory.read'));

SELECT app.apply_standard_tenant_rls('stock_reservations', 'inventory.read', 'inventory.reserve', false);
SELECT app.apply_standard_tenant_rls('stock_transfers', 'inventory.read', 'inventory.transfer', false);
SELECT app.apply_standard_tenant_rls('stock_transfer_items', 'inventory.read', 'inventory.transfer', false);
SELECT app.apply_standard_tenant_rls('stock_adjustments', 'inventory.read', 'inventory.adjust', false);
SELECT app.apply_standard_tenant_rls('stock_adjustment_items', 'inventory.read', 'inventory.adjust', false);
SELECT app.apply_standard_tenant_rls('stock_counts', 'inventory.read', 'inventory.count', false);
SELECT app.apply_standard_tenant_rls('stock_count_items', 'inventory.read', 'inventory.count', false);
SELECT app.apply_standard_tenant_rls('goods_receipts', 'inventory.read', 'inventory.receive', true);
SELECT app.apply_standard_tenant_rls('goods_receipt_items', 'inventory.read', 'inventory.receive', false);

-- ----------------------------------------------------------------------------
-- 8. PHASE 4 — SALES & CRM POLICIES
-- ----------------------------------------------------------------------------
SELECT app.apply_standard_tenant_rls('lead_sources', 'sales.read', 'sales.manage', false);
SELECT app.apply_standard_tenant_rls('leads', 'sales.read', 'sales.write', true);
SELECT app.apply_standard_tenant_rls('lead_activities', 'sales.read', 'sales.write', false);
SELECT app.apply_standard_tenant_rls('opportunities', 'sales.read', 'sales.write', true);

CREATE POLICY osh_select ON public.opportunity_stage_history
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'sales.read'));

SELECT app.apply_standard_tenant_rls('follow_ups', 'sales.read', 'sales.write', false);
SELECT app.apply_standard_tenant_rls('quotations', 'quotations.read', 'quotations.write', true);
SELECT app.apply_standard_tenant_rls('quotation_items', 'quotations.read', 'quotations.write', false);
SELECT app.apply_standard_tenant_rls('sales_orders', 'sales_orders.read', 'sales_orders.write', true);
SELECT app.apply_standard_tenant_rls('sales_order_items', 'sales_orders.read', 'sales_orders.write', false);
SELECT app.apply_standard_tenant_rls('pick_lists', 'inventory.read', 'fulfilment.manage', false);
SELECT app.apply_standard_tenant_rls('pick_list_items', 'inventory.read', 'fulfilment.manage', false);
SELECT app.apply_standard_tenant_rls('dispatches', 'inventory.read', 'fulfilment.dispatch', true);
SELECT app.apply_standard_tenant_rls('dispatch_items', 'inventory.read', 'fulfilment.dispatch', false);
SELECT app.apply_standard_tenant_rls('invoices', 'invoices.read', 'invoices.write', true);
SELECT app.apply_standard_tenant_rls('invoice_items', 'invoices.read', 'invoices.write', false);
SELECT app.apply_standard_tenant_rls('customer_receipts', 'finance.ar.read', 'finance.ar.write', true);
SELECT app.apply_standard_tenant_rls('receipt_allocations', 'finance.ar.read', 'finance.ar.write', false);
SELECT app.apply_standard_tenant_rls('sales_returns', 'sales_orders.read', 'sales_orders.write', true);
SELECT app.apply_standard_tenant_rls('sales_return_items', 'sales_orders.read', 'sales_orders.write', false);

-- ----------------------------------------------------------------------------
-- 9. PHASE 5 — PROCUREMENT POLICIES
-- ----------------------------------------------------------------------------
SELECT app.apply_standard_tenant_rls('purchase_requisitions', 'procurement.read', 'procurement.request', true);
SELECT app.apply_standard_tenant_rls('purchase_requisition_items', 'procurement.read', 'procurement.request', false);
SELECT app.apply_standard_tenant_rls('vendor_quotations', 'procurement.read', 'procurement.manage', false);
SELECT app.apply_standard_tenant_rls('vendor_quotation_items', 'procurement.read', 'procurement.manage', false);
SELECT app.apply_standard_tenant_rls('purchase_orders', 'procurement.read', 'procurement.manage', true);
SELECT app.apply_standard_tenant_rls('purchase_order_items', 'procurement.read', 'procurement.manage', false);
SELECT app.apply_standard_tenant_rls('supplier_invoices', 'finance.ap.read', 'finance.ap.write', true);
SELECT app.apply_standard_tenant_rls('supplier_invoice_items', 'finance.ap.read', 'finance.ap.write', false);
SELECT app.apply_standard_tenant_rls('supplier_payments', 'finance.ap.read', 'finance.ap.write', true);
SELECT app.apply_standard_tenant_rls('supplier_payment_allocations', 'finance.ap.read', 'finance.ap.write', false);

-- ----------------------------------------------------------------------------
-- 10. PHASE 6 — FINANCE POLICIES
-- ----------------------------------------------------------------------------
SELECT app.apply_standard_tenant_rls('chart_of_accounts', 'finance.read', 'finance.coa.manage', false);
SELECT app.apply_standard_tenant_rls('accounting_periods', 'finance.read', 'finance.periods.manage', false);
SELECT app.apply_standard_tenant_rls('journal_entries', 'finance.journals.read', 'finance.journals.write', true);
SELECT app.apply_standard_tenant_rls('journal_lines', 'finance.journals.read', 'finance.journals.write', false);
SELECT app.apply_standard_tenant_rls('accounts_receivable', 'finance.ar.read', 'finance.ar.write', true);
SELECT app.apply_standard_tenant_rls('accounts_payable', 'finance.ap.read', 'finance.ap.write', true);
SELECT app.apply_standard_tenant_rls('expenses', 'finance.read', 'finance.expenses.write', true);
SELECT app.apply_standard_tenant_rls('bank_accounts', 'finance.bank.read', 'finance.bank.manage', true);
SELECT app.apply_standard_tenant_rls('cash_transactions', 'finance.bank.read', 'finance.bank.manage', false);

-- ----------------------------------------------------------------------------
-- 11. PHASE 7 — HR POLICIES (SELF-SERVICE + STRICT COMPENSATION ISOLATION)
-- ----------------------------------------------------------------------------

-- employees: HR reads all; employees read own record
CREATE POLICY employees_select ON public.employees
    FOR SELECT TO authenticated
    USING (
        app.has_permission(tenant_id, 'hr.employees.read')
        OR user_id = (SELECT auth.uid())
    );
CREATE POLICY employees_insert ON public.employees
    FOR INSERT TO authenticated
    WITH CHECK (app.has_permission(tenant_id, 'hr.employees.manage'));
CREATE POLICY employees_update ON public.employees
    FOR UPDATE TO authenticated
    USING (app.has_permission(tenant_id, 'hr.employees.manage'))
    WITH CHECK (app.has_permission(tenant_id, 'hr.employees.manage'));

-- HIGHLY RESTRICTED: employee_compensation (never exposed to general hr.employees.read!)
SELECT app.apply_standard_tenant_rls('employee_compensation', 'hr.compensation.read', 'hr.compensation.manage', false);

-- attendance: HR reads all; employee reads own
CREATE POLICY attendance_select ON public.attendance
    FOR SELECT TO authenticated
    USING (
        app.has_permission(tenant_id, 'hr.attendance.read')
        OR employee_id = app.current_employee_id(tenant_id)
    );
CREATE POLICY attendance_write ON public.attendance
    FOR ALL TO authenticated
    USING (app.has_permission(tenant_id, 'hr.attendance.manage'))
    WITH CHECK (app.has_permission(tenant_id, 'hr.attendance.manage'));

-- leave_types: readable by all active tenant members
CREATE POLICY leave_types_select ON public.leave_types
    FOR SELECT TO authenticated
    USING (app.is_tenant_member(tenant_id));
CREATE POLICY leave_types_manage ON public.leave_types
    FOR ALL TO authenticated
    USING (app.has_permission(tenant_id, 'hr.leave.manage'))
    WITH CHECK (app.has_permission(tenant_id, 'hr.leave.manage'));

-- leave_balances: HR reads all; employee reads own
CREATE POLICY leave_balances_select ON public.leave_balances
    FOR SELECT TO authenticated
    USING (
        app.has_permission(tenant_id, 'hr.leave.read')
        OR employee_id = app.current_employee_id(tenant_id)
    );
CREATE POLICY leave_balances_manage ON public.leave_balances
    FOR ALL TO authenticated
    USING (app.has_permission(tenant_id, 'hr.leave.manage'))
    WITH CHECK (app.has_permission(tenant_id, 'hr.leave.manage'));

-- leave_requests: HR reads/manages; employee creates/reads own drafts
CREATE POLICY leave_requests_select ON public.leave_requests
    FOR SELECT TO authenticated
    USING (
        app.has_permission(tenant_id, 'hr.leave.read')
        OR employee_id = app.current_employee_id(tenant_id)
    );
CREATE POLICY leave_requests_insert ON public.leave_requests
    FOR INSERT TO authenticated
    WITH CHECK (
        app.has_permission(tenant_id, 'hr.leave.manage')
        OR employee_id = app.current_employee_id(tenant_id)
    );
CREATE POLICY leave_requests_update ON public.leave_requests
    FOR UPDATE TO authenticated
    USING (
        app.has_permission(tenant_id, 'hr.leave.manage')
        OR (employee_id = app.current_employee_id(tenant_id) AND status IN ('draft', 'submitted'))
    )
    WITH CHECK (
        app.has_permission(tenant_id, 'hr.leave.manage')
        OR (employee_id = app.current_employee_id(tenant_id) AND status IN ('draft', 'submitted', 'cancelled'))
    );

-- employee_expenses: HR/Finance read; employee creates/reads own
CREATE POLICY employee_expenses_select ON public.employee_expenses
    FOR SELECT TO authenticated
    USING (
        app.has_permission(tenant_id, 'hr.expenses.read')
        OR app.has_permission(tenant_id, 'finance.expenses.write')
        OR employee_id = app.current_employee_id(tenant_id)
    );
CREATE POLICY employee_expenses_insert ON public.employee_expenses
    FOR INSERT TO authenticated
    WITH CHECK (
        app.has_permission(tenant_id, 'hr.expenses.manage')
        OR employee_id = app.current_employee_id(tenant_id)
    );
CREATE POLICY employee_expenses_update ON public.employee_expenses
    FOR UPDATE TO authenticated
    USING (
        app.has_permission(tenant_id, 'hr.expenses.manage')
        OR (employee_id = app.current_employee_id(tenant_id) AND status = 'draft')
    )
    WITH CHECK (
        app.has_permission(tenant_id, 'hr.expenses.manage')
        OR (employee_id = app.current_employee_id(tenant_id) AND status IN ('draft', 'submitted', 'cancelled'))
    );

-- Normalized recruitment tables
SELECT app.apply_standard_tenant_rls('job_openings', 'hr.recruitment.read', 'hr.recruitment.manage', true);
SELECT app.apply_standard_tenant_rls('candidates', 'hr.recruitment.read', 'hr.recruitment.manage', false);
SELECT app.apply_standard_tenant_rls('job_applications', 'hr.recruitment.read', 'hr.recruitment.manage', false);
SELECT app.apply_standard_tenant_rls('interviews', 'hr.recruitment.read', 'hr.recruitment.manage', false);

-- HIGHLY RESTRICTED: payroll batches/rows/drafts (requires hr.payroll.review / manage)
SELECT app.apply_standard_tenant_rls('payroll_import_batches', 'hr.payroll.review', 'hr.payroll.manage', false);
SELECT app.apply_standard_tenant_rls('payroll_import_rows', 'hr.payroll.review', 'hr.payroll.manage', false);
SELECT app.apply_standard_tenant_rls('payroll_journal_drafts', 'hr.payroll.review', 'hr.payroll.manage', false);

-- ----------------------------------------------------------------------------
-- 12. PHASE 8 — WORKFLOW, DOCUMENTS, AI AGENTS & INTEGRATIONS
-- ----------------------------------------------------------------------------
SELECT app.apply_standard_tenant_rls('workflow_definitions', 'workflows.read', 'workflows.manage', false);
SELECT app.apply_standard_tenant_rls('workflow_instances', 'workflows.read', 'workflows.act', false);
SELECT app.apply_standard_tenant_rls('approval_steps', 'workflows.read', 'workflows.act', false);

-- approval_requests: visible to assigned approver, role member, requester, or workflow admin
CREATE POLICY approval_requests_select ON public.approval_requests
    FOR SELECT TO authenticated
    USING (
        app.has_permission(tenant_id, 'workflows.read')
        OR requester_user_id = (SELECT auth.uid())
        OR assigned_approver_id = (SELECT auth.uid())
        OR EXISTS (
            SELECT 1
            FROM public.memberships m
            JOIN public.membership_roles mr
              ON mr.tenant_id = m.tenant_id AND mr.membership_id = m.id
            WHERE m.tenant_id = approval_requests.tenant_id
              AND m.user_id = (SELECT auth.uid())
              AND m.status = 'active'
              AND mr.role_id = approval_requests.assigned_role_id
        )
    );
CREATE POLICY approval_requests_update ON public.approval_requests
    FOR UPDATE TO authenticated
    USING (
        app.has_permission(tenant_id, 'workflows.act')
        AND (NOT requires_maker_checker OR requester_user_id <> (SELECT auth.uid()))
    )
    WITH CHECK (
        app.has_permission(tenant_id, 'workflows.act')
        AND (NOT requires_maker_checker OR decided_by_user_id IS DISTINCT FROM requester_user_id)
    );

-- approval_history: append-only (SELECT only)
CREATE POLICY approval_history_select ON public.approval_history
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'workflows.read'));

-- documents & versions & extraction jobs (classification-aware!)
CREATE POLICY documents_select ON public.documents
    FOR SELECT TO authenticated
    USING (
        app.has_branch_access(tenant_id, branch_id)
        AND (
            (classification = 'restricted_hr' AND app.has_permission(tenant_id, 'hr.documents.read'))
            OR (classification = 'restricted_finance' AND app.has_permission(tenant_id, 'finance.read'))
            OR (classification IN ('public_internal', 'internal', 'confidential') AND app.has_permission(tenant_id, 'documents.read'))
        )
    );
CREATE POLICY documents_write ON public.documents
    FOR ALL TO authenticated
    USING (app.has_permission(tenant_id, 'documents.write') AND app.has_branch_access(tenant_id, branch_id))
    WITH CHECK (app.has_permission(tenant_id, 'documents.write') AND app.has_branch_access(tenant_id, branch_id));

SELECT app.apply_standard_tenant_rls('document_versions', 'documents.read', 'documents.write', false);
SELECT app.apply_standard_tenant_rls('document_extraction_jobs', 'documents.read', 'documents.review', false);

-- AI & Agents (NEVER allow direct SQL bypass; tool executions written by backend)
SELECT app.apply_standard_tenant_rls('ai_agents', 'agents.read', 'agents.manage', false);
SELECT app.apply_standard_tenant_rls('agent_policies', 'agents.read', 'agents.manage', false);

CREATE POLICY agent_runs_select ON public.agent_runs
    FOR SELECT TO authenticated
    USING (
        app.has_permission(tenant_id, 'agents.audit.read')
        OR (app.has_permission(tenant_id, 'agents.read') AND invoked_by_user_id = (SELECT auth.uid()))
    );

CREATE POLICY agent_tool_exec_select ON public.agent_tool_executions
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.agent_runs ar
            WHERE ar.tenant_id = agent_tool_executions.tenant_id
              AND ar.id = agent_tool_executions.agent_run_id
              AND (
                  app.has_permission(ar.tenant_id, 'agents.audit.read')
                  OR (app.has_permission(ar.tenant_id, 'agents.read') AND ar.invoked_by_user_id = (SELECT auth.uid()))
              )
        )
    );

SELECT app.apply_standard_tenant_rls('agent_approvals', 'agents.read', 'agents.approve', false);

CREATE POLICY agent_execution_logs_select ON public.agent_execution_logs
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'agents.audit.read'));

-- Integrations, webhooks & outbox
SELECT app.apply_standard_tenant_rls('integrations', 'integrations.read', 'integrations.manage', false);

CREATE POLICY integration_events_select ON public.integration_events
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'integrations.read'));

CREATE POLICY webhook_events_select ON public.webhook_events
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'integrations.read'));

CREATE POLICY outbox_events_select ON public.outbox_events
    FOR SELECT TO authenticated
    USING (app.has_permission(tenant_id, 'integrations.read'));

-- ----------------------------------------------------------------------------
-- 13. SUPABASE PRIVATE STORAGE BUCKETS & TENANT-SCOPED STORAGE POLICIES
--     Path format: {tenant_id}/{branch_or_scope}/{entity_type}/{entity_id}/{doc_id}_v{n}.{ext}
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    (
        'business-documents',
        'business-documents',
        false,
        26214400, -- 25 MB
        ARRAY['application/pdf', 'image/png', 'image/jpeg', 'text/csv',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
    ),
    (
        'employee-documents',
        'employee-documents',
        false,
        15728640, -- 15 MB
        ARRAY['application/pdf', 'image/png', 'image/jpeg',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
    ),
    (
        'customer-attachments',
        'customer-attachments',
        false,
        15728640, -- 15 MB
        ARRAY['application/pdf', 'image/png', 'image/jpeg', 'text/csv',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
    ),
    (
        'transaction-documents',
        'transaction-documents',
        false,
        20971520, -- 20 MB
        ARRAY['application/pdf', 'image/png', 'image/jpeg', 'text/csv',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
    )
ON CONFLICT (id) DO UPDATE SET
    public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- business-documents
CREATE POLICY st_business_docs_select ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'business-documents'
        AND app.has_permission(app.try_cast_uuid((storage.foldername(name))[1]), 'documents.read')
    );
CREATE POLICY st_business_docs_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'business-documents'
        AND app.has_permission(app.try_cast_uuid((storage.foldername(name))[1]), 'documents.write')
    );

-- employee-documents (restricted HR permission)
CREATE POLICY st_employee_docs_select ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'employee-documents'
        AND app.has_permission(app.try_cast_uuid((storage.foldername(name))[1]), 'hr.documents.read')
    );
CREATE POLICY st_employee_docs_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'employee-documents'
        AND app.has_permission(app.try_cast_uuid((storage.foldername(name))[1]), 'hr.documents.write')
    );

-- customer-attachments
CREATE POLICY st_customer_att_select ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'customer-attachments'
        AND app.has_permission(app.try_cast_uuid((storage.foldername(name))[1]), 'customers.read')
    );
CREATE POLICY st_customer_att_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'customer-attachments'
        AND app.has_permission(app.try_cast_uuid((storage.foldername(name))[1]), 'customers.write')
    );

-- transaction-documents
CREATE POLICY st_txn_docs_select ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'transaction-documents'
        AND app.has_permission(app.try_cast_uuid((storage.foldername(name))[1]), 'documents.read')
    );
CREATE POLICY st_txn_docs_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'transaction-documents'
        AND app.has_permission(app.try_cast_uuid((storage.foldername(name))[1]), 'documents.write')
    );

-- Note: Direct UPDATE/DELETE on storage.objects is intentionally omitted so files are
-- versioned (immutable) and removed only via authorized backend lifecycle policies.

-- ============================================================================
-- END OF RLS_POLICIES.sql
-- ============================================================================
