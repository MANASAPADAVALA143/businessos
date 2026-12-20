-- ============================================================================
-- GNANOVA Agentic Business OS — Demo User Link & Rich Transactional Demo Data
-- File: DEMO_USER_AND_DATA.sql
-- Purpose:
--   1. Links your real Supabase Auth demo user (`demo@gnanova.app` by default)
--      as Owner of the synthetic demo tenant (`11111111-1111-4111-8111-111111111111`).
--   2. Inserts rich transactional demo records (Quotations, Sales Orders,
--      Invoices, Purchase Requisitions, Purchase Orders, Balanced Journal Entries,
--      Operating Expenses, Leave Requests, Job Openings, Candidates, Approvals)
--      so every dashboard chart and module lights up immediately.
--
-- Prerequisites (run in Supabase SQL Editor in this order):
--   1. SUPABASE_SCHEMA.sql
--   2. DATABASE_INDEXES.sql
--   3. RLS_POLICIES.sql
--   4. DATABASE_SEED.sql  (creates tenant 11111111-1111-4111-8111-111111111111)
--   5. Create user in Supabase Dashboard → Authentication → Users → Add User:
--        Email:    demo@gnanova.app
--        Password: GnanovaDemo@2026!   (check "Auto Confirm User")
--   6. Run THIS file in Supabase SQL Editor.
--
-- DEV / STAGING ONLY — Do NOT run in production.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    -- Change this email if you want to link a different Supabase Auth user:
    v_demo_email    TEXT := 'demo@gnanova.app';
    v_tenant_id     UUID := '11111111-1111-4111-8111-111111111111';

    v_user_id       UUID;
    v_hq_branch     UUID;
    v_wh_main       UUID;
    v_dept_sales    UUID;
    v_dept_ops      UUID;
    v_cust1         UUID;
    v_cust2         UUID;
    v_cust3         UUID;
    v_vend1         UUID;
    v_vend2         UUID;
    v_emp1          UUID;
    v_emp2          UUID;
    v_leave_cl      UUID;
    v_leave_sl      UUID;
    v_period_id     UUID;
    v_period_start  DATE;
    v_period_end    DATE;
    v_je_post_date  DATE;
    v_acc_cash      UUID;
    v_acc_ar        UUID;
    v_acc_rev       UUID;
    v_acc_exp       UUID;
    v_acc_sal       UUID;
    v_acc_sal_pay   UUID;
    v_acc_ops_exp   UUID;
    v_quote1        UUID;
    v_so1           UUID;
    v_pr1           UUID;
    v_je1           UUID;
    v_je2           UUID;
    v_wf_def        UUID;
    v_wf_inst       UUID;
    v_wf_step       UUID;
    v_role_fin      UUID;
BEGIN
    -- 0. Ensure demo tenant exists from DATABASE_SEED.sql
    IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = v_tenant_id) THEN
        RAISE EXCEPTION 'Demo tenant % not found. Run database/DATABASE_SEED.sql first.', v_tenant_id;
    END IF;

    -- 1. Lookup Supabase Auth user by email
    SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(v_demo_email) LIMIT 1;
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Auth user % not found. Create it in Authentication → Users → Add User (Auto Confirm) first.', v_demo_email;
    END IF;

    -- Resolve foundation IDs from DATABASE_SEED.sql
    SELECT id INTO v_hq_branch  FROM public.branches      WHERE tenant_id = v_tenant_id ORDER BY is_headquarters DESC LIMIT 1;
    SELECT id INTO v_wh_main    FROM public.warehouses    WHERE tenant_id = v_tenant_id ORDER BY is_default DESC LIMIT 1;
    SELECT id INTO v_dept_sales FROM public.departments   WHERE tenant_id = v_tenant_id AND code = 'SALES' LIMIT 1;
    SELECT id INTO v_dept_ops   FROM public.departments   WHERE tenant_id = v_tenant_id AND code = 'OPS' LIMIT 1;
    SELECT id INTO v_role_fin   FROM public.roles         WHERE tenant_id = v_tenant_id AND code = 'finance_manager' LIMIT 1;

    -- 2. Ensure user_profiles & active owner membership for demo login
    INSERT INTO public.user_profiles (id, full_name, email, timezone)
    VALUES (v_user_id, 'Gnanova Demo Owner', v_demo_email, 'Asia/Kolkata')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.memberships (tenant_id, user_id, default_branch_id, all_branches, is_owner, status, created_by, updated_by)
    VALUES (v_tenant_id, v_user_id, v_hq_branch, true, true, 'active', v_user_id, v_user_id)
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET is_owner = true, all_branches = true, status = 'active';

    -- Lookup master records
    SELECT id INTO v_cust1 FROM public.customers WHERE tenant_id = v_tenant_id AND customer_code = 'CUST-001' LIMIT 1;
    SELECT id INTO v_cust2 FROM public.customers WHERE tenant_id = v_tenant_id AND customer_code = 'CUST-002' LIMIT 1;
    SELECT id INTO v_cust3 FROM public.customers WHERE tenant_id = v_tenant_id AND customer_code = 'CUST-003' LIMIT 1;
    SELECT id INTO v_vend1 FROM public.vendors   WHERE tenant_id = v_tenant_id AND vendor_code   = 'VEND-001' LIMIT 1;
    SELECT id INTO v_vend2 FROM public.vendors   WHERE tenant_id = v_tenant_id AND vendor_code   = 'VEND-002' LIMIT 1;
    SELECT id INTO v_emp1  FROM public.employees WHERE tenant_id = v_tenant_id AND employee_code = 'EMP-0001' LIMIT 1;
    SELECT id INTO v_emp2  FROM public.employees WHERE tenant_id = v_tenant_id AND employee_code = 'EMP-0002' LIMIT 1;
    SELECT id INTO v_leave_cl FROM public.leave_types WHERE tenant_id = v_tenant_id AND code = 'CL' LIMIT 1;
    SELECT id INTO v_leave_sl FROM public.leave_types WHERE tenant_id = v_tenant_id AND code = 'SL' LIMIT 1;

    SELECT id, start_date, end_date INTO v_period_id, v_period_start, v_period_end
      FROM public.accounting_periods
     WHERE tenant_id = v_tenant_id AND status = 'open'
       AND CURRENT_DATE BETWEEN start_date AND end_date
     LIMIT 1;
    IF v_period_id IS NULL THEN
        SELECT id, start_date, end_date INTO v_period_id, v_period_start, v_period_end
          FROM public.accounting_periods
         WHERE tenant_id = v_tenant_id AND status = 'open'
         ORDER BY start_date DESC LIMIT 1;
    END IF;
    v_je_post_date := GREATEST(v_period_start, LEAST(CURRENT_DATE, v_period_end));

    SELECT id INTO v_acc_cash    FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '1100' LIMIT 1;
    SELECT id INTO v_acc_ar      FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '1200' LIMIT 1;
    SELECT id INTO v_acc_rev     FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '4100' LIMIT 1;
    SELECT id INTO v_acc_sal     FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '5200' LIMIT 1;
    SELECT id INTO v_acc_sal_pay FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '2300' LIMIT 1;
    SELECT id INTO v_acc_ops_exp FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '5300' LIMIT 1;
    SELECT id INTO v_acc_exp     FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '5400' LIMIT 1;

    -- 3. Quotations (Order-to-Cash)
    INSERT INTO public.quotations (tenant_id, branch_id, customer_id, quotation_number, quote_date, valid_until, subtotal_amount, tax_amount, total_amount, status, owner_user_id, created_by, updated_by)
    VALUES
        (v_tenant_id, v_hq_branch, v_cust1, 'QT-DEMO-0001', CURRENT_DATE - 10, CURRENT_DATE + 20, 125000.00, 22500.00, 147500.00, 'accepted', v_user_id, v_user_id, v_user_id),
        (v_tenant_id, v_hq_branch, v_cust2, 'QT-DEMO-0002', CURRENT_DATE - 4,  CURRENT_DATE + 26,  84000.00, 15120.00,  99120.00, 'approved', v_user_id, v_user_id, v_user_id),
        (v_tenant_id, v_hq_branch, v_cust3, 'QT-DEMO-0003', CURRENT_DATE - 1,  CURRENT_DATE + 29,  62000.00, 11160.00,  73160.00, 'submitted', v_user_id, v_user_id, v_user_id)
    ON CONFLICT (tenant_id, branch_id, quotation_number) DO NOTHING;

    SELECT id INTO v_quote1 FROM public.quotations WHERE tenant_id = v_tenant_id AND quotation_number = 'QT-DEMO-0001' LIMIT 1;

    -- 4. Sales Orders
    INSERT INTO public.sales_orders (tenant_id, branch_id, warehouse_id, customer_id, quotation_id, order_number, order_date, promised_delivery_date, subtotal_amount, tax_amount, total_amount, status, owner_user_id, created_by, updated_by)
    VALUES
        (v_tenant_id, v_hq_branch, v_wh_main, v_cust1, v_quote1, 'SO-DEMO-0001', CURRENT_DATE - 8, CURRENT_DATE + 2, 125000.00, 22500.00, 147500.00, 'invoiced',  v_user_id, v_user_id, v_user_id),
        (v_tenant_id, v_hq_branch, v_wh_main, v_cust2, NULL,     'SO-DEMO-0002', CURRENT_DATE - 3, CURRENT_DATE + 5,  48000.00,  8640.00,  56640.00, 'confirmed', v_user_id, v_user_id, v_user_id)
    ON CONFLICT (tenant_id, branch_id, order_number) DO NOTHING;

    SELECT id INTO v_so1 FROM public.sales_orders WHERE tenant_id = v_tenant_id AND order_number = 'SO-DEMO-0001' LIMIT 1;

    -- 5. Customer Invoices (Open, Partial, Overdue, Paid)
    INSERT INTO public.invoices (tenant_id, branch_id, customer_id, sales_order_id, invoice_number, invoice_date, due_date, subtotal_amount, tax_amount, total_amount, paid_amount, status, created_by, updated_by)
    VALUES
        (v_tenant_id, v_hq_branch, v_cust1, v_so1, 'INV-DEMO-0001', CURRENT_DATE - 25, CURRENT_DATE + 5,  125000.00, 22500.00, 147500.00, 100000.00, 'partially_paid', v_user_id, v_user_id),
        (v_tenant_id, v_hq_branch, v_cust2, NULL,  'INV-DEMO-0002', CURRENT_DATE - 45, CURRENT_DATE - 15,  90000.00, 16200.00, 106200.00,      0.00, 'overdue',        v_user_id, v_user_id),
        (v_tenant_id, v_hq_branch, v_cust3, NULL,  'INV-DEMO-0003', CURRENT_DATE - 32, CURRENT_DATE - 2,   50000.00,  9000.00,  59000.00,  59000.00, 'paid',           v_user_id, v_user_id)
    ON CONFLICT (tenant_id, branch_id, invoice_number) DO NOTHING;

    -- 6. Purchase Requisitions & Purchase Orders
    INSERT INTO public.purchase_requisitions (tenant_id, branch_id, department_id, requisition_number, requester_user_id, required_by_date, reason, estimated_total, status, created_by, updated_by)
    VALUES
        (v_tenant_id, v_hq_branch, v_dept_ops, 'PR-DEMO-0001', v_user_id, CURRENT_DATE + 7,  'Restock industrial LED floodlights & MCB breakers', 92000.00, 'approved',  v_user_id, v_user_id),
        (v_tenant_id, v_hq_branch, v_dept_ops, 'PR-DEMO-0002', v_user_id, CURRENT_DATE + 12, 'Bulk corrugated shipping boxes replenishment',       36000.00, 'submitted', v_user_id, v_user_id)
    ON CONFLICT (tenant_id, branch_id, requisition_number) DO NOTHING;

    SELECT id INTO v_pr1 FROM public.purchase_requisitions WHERE tenant_id = v_tenant_id AND requisition_number = 'PR-DEMO-0001' LIMIT 1;

    INSERT INTO public.purchase_orders (tenant_id, branch_id, warehouse_id, vendor_id, purchase_requisition_id, po_number, po_date, expected_delivery_date, subtotal_amount, tax_amount, total_amount, status, approved_by, approved_at, created_by, updated_by)
    VALUES
        (v_tenant_id, v_hq_branch, v_wh_main, v_vend1, v_pr1, 'PO-DEMO-0001', CURRENT_DATE - 6, CURRENT_DATE + 4, 78000.00, 14040.00, 92040.00, 'approved',           v_user_id, now(), v_user_id, v_user_id),
        (v_tenant_id, v_hq_branch, v_wh_main, v_vend2, NULL,  'PO-DEMO-0002', CURRENT_DATE - 2, CURRENT_DATE + 6, 30000.00,  3600.00, 33600.00, 'partially_received', v_user_id, now(), v_user_id, v_user_id)
    ON CONFLICT (tenant_id, branch_id, po_number) DO NOTHING;

    -- 7. Balanced Double-Entry Journal Entries (1 Posted, 1 Draft)
    IF v_period_id IS NOT NULL AND v_acc_ar IS NOT NULL AND v_acc_rev IS NOT NULL THEN
        INSERT INTO public.journal_entries (tenant_id, branch_id, period_id, journal_number, posting_date, source_type, description, total_debit, total_credit, status, created_by, updated_by)
        VALUES (v_tenant_id, v_hq_branch, v_period_id, 'JV-DEMO-0001', v_je_post_date, 'invoice', 'Sales revenue recognition — INV-DEMO-0001', 147500.00, 147500.00, 'draft', v_user_id, v_user_id)
        ON CONFLICT (tenant_id, journal_number) DO NOTHING;

        SELECT id INTO v_je1 FROM public.journal_entries WHERE tenant_id = v_tenant_id AND journal_number = 'JV-DEMO-0001' LIMIT 1;
        IF v_je1 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.journal_lines WHERE tenant_id = v_tenant_id AND journal_entry_id = v_je1) THEN
            INSERT INTO public.journal_lines (tenant_id, journal_entry_id, line_no, account_id, description, debit, credit) VALUES
                (v_tenant_id, v_je1, 1, v_acc_ar,  'Accounts Receivable — Apex Retail', 147500.00,      0.00),
                (v_tenant_id, v_je1, 2, v_acc_rev, 'Sales Revenue — Goods',                  0.00, 147500.00);
            UPDATE public.journal_entries
               SET status = 'posted', posted_by = v_user_id, posted_at = now()
             WHERE id = v_je1 AND status = 'draft';
        END IF;

        IF v_acc_sal IS NOT NULL AND v_acc_sal_pay IS NOT NULL THEN
            INSERT INTO public.journal_entries (tenant_id, branch_id, period_id, journal_number, posting_date, source_type, description, total_debit, total_credit, status, created_by, updated_by)
            VALUES (v_tenant_id, v_hq_branch, v_period_id, 'JV-DEMO-0002', v_je_post_date, 'payroll', 'Draft monthly payroll accrual (review required)', 420000.00, 420000.00, 'draft', v_user_id, v_user_id)
            ON CONFLICT (tenant_id, journal_number) DO NOTHING;

            SELECT id INTO v_je2 FROM public.journal_entries WHERE tenant_id = v_tenant_id AND journal_number = 'JV-DEMO-0002' LIMIT 1;
            IF v_je2 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.journal_lines WHERE tenant_id = v_tenant_id AND journal_entry_id = v_je2) THEN
                INSERT INTO public.journal_lines (tenant_id, journal_entry_id, line_no, account_id, description, debit, credit) VALUES
                    (v_tenant_id, v_je2, 1, v_acc_sal,     'Payroll & Salaries Expense', 420000.00,      0.00),
                    (v_tenant_id, v_je2, 2, v_acc_sal_pay, 'Salaries Payable',                0.00, 420000.00);
            END IF;
        END IF;
    END IF;

    -- 8. Operating Expenses
    IF v_acc_ops_exp IS NOT NULL AND v_acc_exp IS NOT NULL THEN
        INSERT INTO public.expenses (tenant_id, branch_id, account_id, expense_number, expense_date, category, vendor_id, description, amount, tax_amount, total_amount, status, created_by, updated_by)
        VALUES
            (v_tenant_id, v_hq_branch, v_acc_ops_exp, 'EXP-DEMO-0001', CURRENT_DATE - 7, 'Logistics', v_vend2, 'Last-mile freight & pallet handling', 18500.00, 3330.00, 21830.00, 'approved',  v_user_id, v_user_id),
            (v_tenant_id, v_hq_branch, v_acc_exp,     'EXP-DEMO-0002', CURRENT_DATE - 2, 'Utilities', NULL,    'Warehouse electricity & broadband',    12000.00,    0.00, 12000.00, 'submitted', v_user_id, v_user_id)
        ON CONFLICT (tenant_id, expense_number) DO NOTHING;
    END IF;

    -- 9. Leave Requests
    IF v_emp1 IS NOT NULL AND v_leave_cl IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.leave_requests WHERE tenant_id = v_tenant_id AND reason = 'Family function (demo)'
    ) THEN
        INSERT INTO public.leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days_count, reason, status, created_by, updated_by)
        VALUES (v_tenant_id, v_emp1, v_leave_cl, CURRENT_DATE + 2, CURRENT_DATE + 3, 2, 'Family function (demo)', 'submitted', v_user_id, v_user_id);
    END IF;
    IF v_emp2 IS NOT NULL AND v_leave_sl IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.leave_requests WHERE tenant_id = v_tenant_id AND reason = 'Medical checkup (demo)'
    ) THEN
        INSERT INTO public.leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days_count, reason, status, approver_user_id, decided_at, created_by, updated_by)
        VALUES (v_tenant_id, v_emp2, v_leave_sl, CURRENT_DATE - 5, CURRENT_DATE - 5, 1, 'Medical checkup (demo)', 'approved', v_user_id, now(), v_user_id, v_user_id);
    END IF;

    -- 10. Recruitment (Job Openings & Candidates)
    INSERT INTO public.job_openings (tenant_id, branch_id, department_id, code, title, description, openings_count, status, opened_at, created_by, updated_by)
    VALUES
        (v_tenant_id, v_hq_branch, v_dept_sales, 'JOB-DEMO-01', 'Regional Sales Executive',    'B2B distribution sales for West India.', 2, 'open', CURRENT_DATE - 14, v_user_id, v_user_id),
        (v_tenant_id, v_hq_branch, v_dept_ops,   'JOB-DEMO-02', 'Inventory Control Associate', 'Cycle counts, GRNs, and dispatch QA.',   1, 'open', CURRENT_DATE - 9,  v_user_id, v_user_id)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    IF NOT EXISTS (SELECT 1 FROM public.candidates WHERE tenant_id = v_tenant_id AND email = 'rohan.demo@candidate.example') THEN
        INSERT INTO public.candidates (tenant_id, full_name, email, phone, source, notes, created_by) VALUES
            (v_tenant_id, 'Rohan Kulkarni (Demo)', 'rohan.demo@candidate.example', '+91-9300000001', 'LinkedIn', 'Strong B2B hardware background', v_user_id),
            (v_tenant_id, 'Meera Nair (Demo)',     'meera.demo@candidate.example', '+91-9300000002', 'Referral', '3 yrs ERP warehouse operations', v_user_id);
    END IF;

    -- 11. Pending Approval Item (Workflows → Approval Centre)
    SELECT id INTO v_wf_def FROM public.workflow_definitions WHERE tenant_id = v_tenant_id AND workflow_key = 'purchase_order_approval' LIMIT 1;
    IF v_wf_def IS NOT NULL AND v_pr1 IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.workflow_instances WHERE tenant_id = v_tenant_id AND entity_id = v_pr1
    ) THEN
        INSERT INTO public.workflow_instances (tenant_id, definition_id, entity_type, entity_id, requester_user_id, current_step_order, status)
        VALUES (v_tenant_id, v_wf_def, 'purchase_order', v_pr1, v_user_id, 1, 'pending')
        RETURNING id INTO v_wf_inst;

        INSERT INTO public.approval_steps (tenant_id, workflow_instance_id, step_order, step_name, approver_role_id, status)
        VALUES (v_tenant_id, v_wf_inst, 1, 'Finance Manager Review', v_role_fin, 'active')
        RETURNING id INTO v_wf_step;

        INSERT INTO public.approval_requests (tenant_id, workflow_instance_id, approval_step_id, requester_user_id, assigned_role_id, requires_maker_checker, decision, decision_comment)
        VALUES (v_tenant_id, v_wf_inst, v_wf_step, v_user_id, v_role_fin, true, 'pending', 'PO exceeds INR 50,000 approval threshold (demo item)');
    END IF;

    -- Audit entry
    INSERT INTO public.audit_logs (tenant_id, actor_id, actor_type, action, entity_type, entity_id, after_state)
    VALUES (v_tenant_id, v_user_id, 'user', 'DEMO_DATA_SEEDED', 'tenants', v_tenant_id, jsonb_build_object('email', v_demo_email));

    RAISE NOTICE 'Success! Demo user % linked to Gnanova Demo Traders and transactional demo records seeded.', v_demo_email;
END;
$$;

COMMIT;
