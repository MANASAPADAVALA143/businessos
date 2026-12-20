-- ============================================================================
-- GNANOVA Agentic Business OS — Development & Synthetic Demo Seed Data
-- File: DATABASE_SEED.sql
-- Version: 1.0.0
-- Execution Order: 4 of 4 (after SUPABASE_SCHEMA.sql, DATABASE_INDEXES.sql, RLS_POLICIES.sql)
--
-- WARNING:
--   * Contains FICTIONAL SYNTHETIC DATA for Trading & Distribution demo/dev only.
--   * Do NOT load demo tenant rows into production. In production, run Section 1
--     (global permissions catalog) ONLY.
--   * No passwords, API keys, bank account secrets, or real personal data included.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. GLOBAL PLATFORM PERMISSIONS CATALOG (Required in ALL environments)
-- ============================================================================
INSERT INTO public.permissions (key, module, description, is_sensitive) VALUES
    -- Tenant & Access
    ('tenant.settings.read',   'foundation', 'Read company tenant settings and sequences', false),
    ('tenant.settings.manage', 'foundation', 'Update company tenant settings and sequences', true),
    ('tenant.org.read',        'foundation', 'Read branches, locations, and departments', false),
    ('tenant.org.manage',      'foundation', 'Manage branches, locations, and departments', true),
    ('users.read',             'foundation', 'View tenant memberships and invitations', false),
    ('users.manage',           'foundation', 'Invite, suspend, or revoke users and roles', true),
    ('roles.read',             'foundation', 'View roles and assigned permissions', false),
    ('roles.manage',           'foundation', 'Create/update roles and permission assignments', true),
    ('audit.read',             'foundation', 'Read immutable tenant audit logs', true),
    -- Master Data
    ('master.read',            'master',     'Read tax codes, cost centres, and UOMs', false),
    ('master.manage',          'master',     'Manage tax codes, cost centres, and UOMs', false),
    ('products.read',          'master',     'View products, categories, and UOM conversions', false),
    ('products.manage',        'master',     'Create and update products and categories', false),
    ('warehouses.manage',      'master',     'Create and configure warehouses', false),
    ('customers.read',         'master',     'View customers, contacts, and addresses', false),
    ('customers.write',        'master',     'Create and update customers and attachments', false),
    ('vendors.read',           'master',     'View vendors and vendor contacts', false),
    ('vendors.write',          'master',     'Create and update vendors and contacts', false),
    ('vendors.bank.read',      'master',     'View masked vendor bank account metadata', true),
    ('vendors.bank.manage',    'master',     'Create/verify vendor bank account metadata', true),
    -- Inventory & Fulfilment
    ('inventory.read',         'inventory',  'View stock balances, ledger, and transfers', false),
    ('inventory.reserve',      'inventory',  'Reserve and release stock for orders', false),
    ('inventory.transfer',     'inventory',  'Create and process stock transfers', false),
    ('inventory.adjust',       'inventory',  'Create and approve stock adjustments', true),
    ('inventory.count',        'inventory',  'Conduct physical stock counts', false),
    ('inventory.receive',      'inventory',  'Record goods receipts against POs', false),
    ('fulfilment.manage',      'fulfilment', 'Manage pick lists and packing', false),
    ('fulfilment.dispatch',    'fulfilment', 'Dispatch orders and record proof of delivery', false),
    -- Sales & CRM
    ('sales.read',             'sales',      'Read leads, opportunities, sources, follow-ups', false),
    ('sales.write',            'sales',      'Create/update leads, activities, opportunities', false),
    ('sales.manage',           'sales',      'Manage lead sources, campaigns, sales rules', false),
    ('quotations.read',        'sales',      'Read customer quotations', false),
    ('quotations.write',       'sales',      'Create/update customer quotations', false),
    ('quotations.approve',     'sales',      'Approve quotations exceeding thresholds', true),
    ('sales_orders.read',      'sales',      'Read sales orders and returns', false),
    ('sales_orders.write',     'sales',      'Create/update sales orders and returns', false),
    ('invoices.read',          'sales',      'Read customer sales invoices', false),
    ('invoices.write',         'sales',      'Create/post customer sales invoices', false),
    -- Procurement
    ('procurement.read',       'procurement','Read requisitions, RFQs, and purchase orders', false),
    ('procurement.request',    'procurement','Create purchase requisitions', false),
    ('procurement.manage',     'procurement','Manage vendor quotes and purchase orders', false),
    ('procurement.approve',    'procurement','Approve purchase requisitions and POs', true),
    -- Finance
    ('finance.read',           'finance',    'Read COA, periods, expenses, and reports', false),
    ('finance.coa.manage',     'finance',    'Manage chart of accounts', true),
    ('finance.periods.manage', 'finance',    'Open/close accounting periods', true),
    ('finance.journals.read',  'finance',    'Read journal entries and lines', false),
    ('finance.journals.write', 'finance',    'Create/edit draft journal entries', false),
    ('finance.journals.post',  'finance',    'Approve and post/reverse journal entries', true),
    ('finance.ar.read',        'finance',    'Read AR open items and customer receipts', false),
    ('finance.ar.write',       'finance',    'Record and allocate customer receipts', false),
    ('finance.ap.read',        'finance',    'Read AP open items, bills, and payments', false),
    ('finance.ap.write',       'finance',    'Record supplier invoices and payment records', true),
    ('finance.expenses.write', 'finance',    'Record and post operating expenses', false),
    ('finance.bank.read',      'finance',    'View masked bank accounts and cash ledger', true),
    ('finance.bank.manage',    'finance',    'Manage bank accounts and cash transactions', true),
    -- HR & Payroll Intelligence
    ('hr.employees.read',      'hr',         'View employee directory (non-salary)', false),
    ('hr.employees.manage',    'hr',         'Create/update employee directory records', false),
    ('hr.compensation.read',   'hr',         'View restricted employee salary/compensation', true),
    ('hr.compensation.manage', 'hr',         'Manage employee compensation records', true),
    ('hr.attendance.read',     'hr',         'View tenant attendance records', false),
    ('hr.attendance.manage',   'hr',         'Import and correct attendance records', false),
    ('hr.leave.read',          'hr',         'View tenant leave requests and balances', false),
    ('hr.leave.manage',        'hr',         'Approve leave and manage leave policies', false),
    ('hr.expenses.read',       'hr',         'View employee expense claims', false),
    ('hr.expenses.manage',     'hr',         'Review and hand over employee expense claims', false),
    ('hr.recruitment.read',    'hr',         'View job openings, candidates, interviews', false),
    ('hr.recruitment.manage',  'hr',         'Manage recruitment pipeline', false),
    ('hr.payroll.review',      'hr',         'Review payroll imports and variances', true),
    ('hr.payroll.manage',      'hr',         'Import payroll and hand draft to finance', true),
    ('hr.documents.read',      'hr',         'Access private employee-documents bucket', true),
    ('hr.documents.write',     'hr',         'Upload to private employee-documents bucket', true),
    -- Workflow, Documents, AI & Integrations
    ('workflows.read',         'workflows',  'View workflow definitions and instances', false),
    ('workflows.manage',       'workflows',  'Configure workflow rules and thresholds', true),
    ('workflows.act',          'workflows',  'Submit and decide assigned approval tasks', false),
    ('documents.read',         'documents',  'Read authorized business/transaction docs', false),
    ('documents.write',        'documents',  'Upload documents and versions', false),
    ('documents.review',       'documents',  'Review and approve document extractions', false),
    ('agents.read',            'agents',     'Use AI workspace and view own agent runs', false),
    ('agents.manage',          'agents',     'Configure AI agents, policies & kill switch', true),
    ('agents.approve',         'agents',     'Approve proposed agent write actions', true),
    ('agents.audit.read',      'agents',     'Inspect all agent runs and execution logs', true),
    ('integrations.read',      'integrations','View connector status, events, and outbox', false),
    ('integrations.manage',    'integrations','Configure integrations and webhooks', true)
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- 2. SYNTHETIC DEMO TENANT (Trading & Distribution — Dev/Staging ONLY)
-- ============================================================================
DO $$
DECLARE
    v_tenant_id     UUID := '11111111-1111-4111-8111-111111111111';
    v_hq_branch     UUID := '22222222-2222-4222-8222-222222222201';
    v_pune_branch   UUID := '22222222-2222-4222-8222-222222222202';
    v_wh_main       UUID := '33333333-3333-4333-8333-333333333301';
    v_wh_pune       UUID := '33333333-3333-4333-8333-333333333302';
    v_dept_sales    UUID := '44444444-4444-4444-8444-444444444401';
    v_dept_proc     UUID := '44444444-4444-4444-8444-444444444402';
    v_dept_ops      UUID := '44444444-4444-4444-8444-444444444403';
    v_dept_fin      UUID := '44444444-4444-4444-8444-444444444404';
    v_dept_hr       UUID := '44444444-4444-4444-8444-444444444405';
    v_dept_admin    UUID := '44444444-4444-4444-8444-444444444406';
    v_uom_pcs       UUID := '55555555-5555-4555-8555-555555555501';
    v_uom_box       UUID := '55555555-5555-4555-8555-555555555502';
    v_uom_kg        UUID := '55555555-5555-4555-8555-555555555503';
    v_tax_gst18     UUID := '66666666-6666-4666-8666-666666666618';
    v_tax_gst12     UUID := '66666666-6666-4666-8666-666666666612';
    v_cat_elec      UUID := '77777777-7777-4777-8777-777777777701';
    v_cat_pack      UUID := '77777777-7777-4777-8777-777777777702';
    v_cat_hdw       UUID := '77777777-7777-4777-8777-777777777703';
    v_prod_id       UUID;
    v_role_id       UUID;
    v_coa_asset     UUID := '88888888-8888-4888-8888-888888888810';
    v_coa_liab      UUID := '88888888-8888-4888-8888-888888888820';
    v_coa_eq        UUID := '88888888-8888-4888-8888-888888888830';
    v_coa_rev       UUID := '88888888-8888-4888-8888-888888888840';
    v_coa_exp       UUID := '88888888-8888-4888-8888-888888888850';
    v_agent_orch    UUID := '99999999-9999-4999-8999-999999999901';
    v_agent_hr      UUID := '99999999-9999-4999-8999-999999999902';
    v_agent_sales   UUID := '99999999-9999-4999-8999-999999999903';
    v_agent_cfo     UUID := '99999999-9999-4999-8999-999999999904';
    v_agent_proc    UUID := '99999999-9999-4999-8999-999999999905';
    v_agent_inv     UUID := '99999999-9999-4999-8999-999999999906';
    v_agent_coll    UUID := '99999999-9999-4999-8999-999999999907';
    v_agent_doc     UUID := '99999999-9999-4999-8999-999999999908';
    v_src_web       UUID;
    v_src_ref       UUID;
    v_src_expo      UUID;
    v_emp_id        UUID;
    v_i             INT;
    v_m             INT;
    v_period_start  DATE;
BEGIN
    -- Tenant root
    INSERT INTO public.tenants (id, slug, legal_name, display_name, tax_registration_no, industry_pack, base_currency, timezone, fiscal_year_start_month, status)
    VALUES (
        v_tenant_id, 'gnanova-demo-traders',
        'Gnanova Demo Traders Pvt. Ltd. (SYNTHETIC)', 'Gnanova Demo Traders',
        '27AAACG0000A1Z5', 'trading_distribution', 'INR', 'Asia/Kolkata', 4, 'trial'
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.tenant_settings (tenant_id, inventory_costing_method, allow_negative_stock, discount_approval_threshold, po_approval_threshold, ai_max_autonomy_level)
    VALUES (v_tenant_id, 'weighted_average', false, 10.0000, 50000.0000, 'L2')
    ON CONFLICT (tenant_id) DO NOTHING;

    -- Branches
    INSERT INTO public.branches (id, tenant_id, code, name, is_headquarters, status) VALUES
        (v_hq_branch,   v_tenant_id, 'MUM-HQ', 'Mumbai Headquarters', true,  'active'),
        (v_pune_branch, v_tenant_id, 'PUN-DP', 'Pune Distribution Depot', false, 'active')
    ON CONFLICT (id) DO NOTHING;

    -- Departments
    INSERT INTO public.departments (id, tenant_id, branch_id, code, name) VALUES
        (v_dept_sales, v_tenant_id, v_hq_branch, 'SALES', 'Sales & CRM'),
        (v_dept_proc,  v_tenant_id, v_hq_branch, 'PROC',  'Procurement'),
        (v_dept_ops,   v_tenant_id, v_hq_branch, 'OPS',   'Warehouse & Operations'),
        (v_dept_fin,   v_tenant_id, v_hq_branch, 'FIN',   'Finance & Accounts'),
        (v_dept_hr,    v_tenant_id, v_hq_branch, 'HR',    'People & HR'),
        (v_dept_admin, v_tenant_id, v_hq_branch, 'ADMIN', 'Administration')
    ON CONFLICT (id) DO NOTHING;

    -- Warehouses
    INSERT INTO public.warehouses (id, tenant_id, branch_id, code, name, warehouse_type, is_default) VALUES
        (v_wh_main, v_tenant_id, v_hq_branch,   'WH-MUM-01', 'Mumbai Main Warehouse', 'main', true),
        (v_wh_pune, v_tenant_id, v_pune_branch, 'WH-PUN-01', 'Pune Regional Warehouse', 'main', false)
    ON CONFLICT (id) DO NOTHING;

    -- Cost Centres
    INSERT INTO public.cost_centres (tenant_id, branch_id, department_id, code, name) VALUES
        (v_tenant_id, v_hq_branch, v_dept_sales, 'CC-SALES', 'Sales Cost Centre'),
        (v_tenant_id, v_hq_branch, v_dept_proc,  'CC-PROC',  'Procurement Cost Centre'),
        (v_tenant_id, v_hq_branch, v_dept_ops,   'CC-OPS',   'Operations Cost Centre'),
        (v_tenant_id, v_hq_branch, v_dept_fin,   'CC-FIN',   'Finance Cost Centre'),
        (v_tenant_id, v_hq_branch, v_dept_hr,    'CC-HR',    'HR Cost Centre')
    ON CONFLICT (tenant_id, code) DO NOTHING;

    -- Units of Measure
    INSERT INTO public.units_of_measure (id, tenant_id, code, name, category, decimal_precision, is_system) VALUES
        (v_uom_pcs, v_tenant_id, 'PCS', 'Pieces',   'quantity', 0, true),
        (v_uom_box, v_tenant_id, 'BOX', 'Boxes',    'package',  0, true),
        (v_uom_kg,  v_tenant_id, 'KG',  'Kilogram', 'weight',   3, true)
    ON CONFLICT (id) DO NOTHING;

    -- Tax Codes (GST examples)
    INSERT INTO public.tax_codes (id, tenant_id, code, name, jurisdiction, rate_percent) VALUES
        (v_tax_gst18, v_tenant_id, 'GST18', 'GST 18%', 'IN', 18.000000),
        (v_tax_gst12, v_tenant_id, 'GST12', 'GST 12%', 'IN', 12.000000)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.tax_codes (tenant_id, code, name, jurisdiction, rate_percent) VALUES
        (v_tenant_id, 'GST5', 'GST 5%', 'IN', 5.000000),
        (v_tenant_id, 'EXEMPT', 'Tax Exempt', 'IN', 0.000000)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    -- Document Sequences (FY 2026-27)
    INSERT INTO public.document_sequences (tenant_id, branch_id, document_type, prefix, padding_length, fiscal_year, next_number) VALUES
        (v_tenant_id, v_hq_branch, 'quotation',            'QT-MUM-2627-', 5, 'FY2627', 1),
        (v_tenant_id, v_hq_branch, 'sales_order',          'SO-MUM-2627-', 5, 'FY2627', 1),
        (v_tenant_id, v_hq_branch, 'invoice',              'INV-MUM-2627-',5, 'FY2627', 1),
        (v_tenant_id, v_hq_branch, 'customer_receipt',     'RCP-MUM-2627-',5, 'FY2627', 1),
        (v_tenant_id, v_hq_branch, 'purchase_requisition', 'PR-MUM-2627-', 5, 'FY2627', 1),
        (v_tenant_id, v_hq_branch, 'purchase_order',       'PO-MUM-2627-', 5, 'FY2627', 1),
        (v_tenant_id, v_hq_branch, 'goods_receipt',        'GRN-MUM-2627-',5, 'FY2627', 1),
        (v_tenant_id, v_hq_branch, 'supplier_invoice',     'BILL-MUM-2627-',5,'FY2627', 1),
        (v_tenant_id, v_hq_branch, 'supplier_payment',     'PAY-MUM-2627-',5, 'FY2627', 1),
        (v_tenant_id, NULL,        'journal_entry',        'JV-2627-',     6, 'FY2627', 1)
    ON CONFLICT DO NOTHING;

    -- Standard Roles (10 PRD personas)
    INSERT INTO public.roles (tenant_id, code, name, description, is_system) VALUES
        (v_tenant_id, 'owner',               'Owner / Admin',       'Full tenant administration', true),
        (v_tenant_id, 'sales_manager',       'Sales Manager',       'Manage pipeline, quotations, and orders', true),
        (v_tenant_id, 'salesperson',         'Salesperson',         'Leads, customers, follow-ups, draft quotes', true),
        (v_tenant_id, 'procurement_manager', 'Procurement Manager', 'Requisitions, RFQs, vendors, and POs', true),
        (v_tenant_id, 'warehouse_manager',   'Warehouse Manager',   'Stock, receipts, transfers, fulfilment', true),
        (v_tenant_id, 'finance_manager',     'Finance Manager',     'AR, AP, journals, periods, reports', true),
        (v_tenant_id, 'hr_manager',          'HR Manager',          'Employees, attendance, leave, payroll draft', true),
        (v_tenant_id, 'employee',            'Employee',            'Self-service leave, attendance, expenses', true),
        (v_tenant_id, 'approver',            'Approver',            'Review assigned approval tasks', true),
        (v_tenant_id, 'auditor',             'Auditor',             'Read-only audit and transaction history', true)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    -- Owner gets all permissions
    SELECT id INTO v_role_id FROM public.roles WHERE tenant_id = v_tenant_id AND code = 'owner';
    INSERT INTO public.role_permissions (tenant_id, role_id, permission_id)
    SELECT v_tenant_id, v_role_id, p.id FROM public.permissions p
    ON CONFLICT DO NOTHING;

    -- Auditor gets read-only permissions (excluding restricted compensation/bank mutations)
    SELECT id INTO v_role_id FROM public.roles WHERE tenant_id = v_tenant_id AND code = 'auditor';
    INSERT INTO public.role_permissions (tenant_id, role_id, permission_id)
    SELECT v_tenant_id, v_role_id, p.id FROM public.permissions p
    WHERE p.key IN ('audit.read', 'tenant.org.read', 'master.read', 'products.read', 'customers.read',
                    'vendors.read', 'inventory.read', 'sales.read', 'quotations.read', 'sales_orders.read',
                    'invoices.read', 'procurement.read', 'finance.read', 'finance.journals.read',
                    'finance.ar.read', 'finance.ap.read', 'workflows.read', 'documents.read',
                    'agents.audit.read', 'integrations.read')
    ON CONFLICT DO NOTHING;

    -- Product Categories & Products
    INSERT INTO public.product_categories (id, tenant_id, code, name) VALUES
        (v_cat_elec, v_tenant_id, 'ELEC', 'Electrical Components'),
        (v_cat_pack, v_tenant_id, 'PACK', 'Packaging Supplies'),
        (v_cat_hdw,  v_tenant_id, 'HDW',  'Industrial Hardware')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.products (tenant_id, sku, name, category_id, base_uom_id, default_tax_code_id, standard_cost, selling_price, reorder_level, reorder_qty) VALUES
        (v_tenant_id, 'SKU-1001', 'Industrial LED Floodlight 100W',  v_cat_elec, v_uom_pcs, v_tax_gst18, 1250.00, 1890.00, 40, 100),
        (v_tenant_id, 'SKU-1002', 'MCB Circuit Breaker 32A',         v_cat_elec, v_uom_pcs, v_tax_gst18,  210.00,  340.00, 80, 200),
        (v_tenant_id, 'SKU-1003', 'Copper Armoured Cable 10m',       v_cat_elec, v_uom_pcs, v_tax_gst18,  880.00, 1320.00, 25,  60),
        (v_tenant_id, 'SKU-2001', 'Corrugated Shipping Box 18x12',   v_cat_pack, v_uom_box, v_tax_gst12,   45.00,   78.00, 200, 500),
        (v_tenant_id, 'SKU-2002', 'BOPP Packing Tape Roll 48mm',     v_cat_pack, v_uom_pcs, v_tax_gst18,   32.00,   58.00, 150, 400),
        (v_tenant_id, 'SKU-2003', 'Stretch Wrap Film 500mm (KG)',    v_cat_pack, v_uom_kg,  v_tax_gst18,  145.00,  215.00, 100, 250),
        (v_tenant_id, 'SKU-3001', 'Stainless Steel Hex Bolt M12',    v_cat_hdw,  v_uom_box, v_tax_gst18,  320.00,  495.00, 50, 150),
        (v_tenant_id, 'SKU-3002', 'Heavy Duty Pallet Caster Wheel',  v_cat_hdw,  v_uom_pcs, v_tax_gst18,  410.00,  650.00, 30,  80),
        (v_tenant_id, 'SKU-3003', 'Safety Helmet ISI Certified',     v_cat_hdw,  v_uom_pcs, v_tax_gst12,  165.00,  260.00, 60, 120),
        (v_tenant_id, 'SKU-3004', 'Industrial Work Gloves (Pair)',   v_cat_hdw,  v_uom_pcs, v_tax_gst12,   72.00,  125.00, 100, 300)
    ON CONFLICT (tenant_id, sku) DO NOTHING;

    -- Opening Stock via authoritative weighted-average RPC
    FOR v_prod_id IN SELECT id FROM public.products WHERE tenant_id = v_tenant_id LOOP
        PERFORM app.post_stock_movement(
            v_tenant_id, v_wh_main, v_prod_id, 'opening_balance',
            120.000000,
            (SELECT standard_cost FROM public.products WHERE id = v_prod_id),
            'seed_opening', v_tenant_id, 'opening-' || v_prod_id::TEXT,
            'INR', NULL, 'Synthetic opening stock balance', now()
        );
    END LOOP;

    -- Synthetic Customers & Vendors
    INSERT INTO public.customers (tenant_id, branch_id, customer_code, name, email, phone, credit_limit, payment_terms_days) VALUES
        (v_tenant_id, v_hq_branch,   'CUST-001', 'Apex Retail Distributors (Demo)',  'orders@apex-demo.example',  '+91-9000000001', 500000.00, 30),
        (v_tenant_id, v_hq_branch,   'CUST-002', 'Metro Hardware Supplies (Demo)',   'buy@metro-demo.example',    '+91-9000000002', 350000.00, 45),
        (v_tenant_id, v_pune_branch, 'CUST-003', 'Deccan BuildMart (Demo)',          'ap@deccan-demo.example',    '+91-9000000003', 400000.00, 30),
        (v_tenant_id, v_hq_branch,   'CUST-004', 'Sahyadri Electricals (Demo)',      'desk@sahyadri-demo.example','+91-9000000004', 250000.00, 15),
        (v_tenant_id, v_pune_branch, 'CUST-005', 'Kalyani Logistics Mart (Demo)',    'proc@kalyani-demo.example', '+91-9000000005', 600000.00, 30)
    ON CONFLICT (tenant_id, customer_code) DO NOTHING;

    INSERT INTO public.vendors (tenant_id, branch_id, vendor_code, name, email, phone, payment_terms_days, lead_time_days) VALUES
        (v_tenant_id, v_hq_branch, 'VEND-001', 'Bharat Lighting Works (Demo)',   'sales@blw-demo.example',     '+91-9100000001', 30, 5),
        (v_tenant_id, v_hq_branch, 'VEND-002', 'Prime Packaging India (Demo)',   'supply@primepack-demo.example','+91-9100000002', 45, 4),
        (v_tenant_id, v_hq_branch, 'VEND-003', 'SteelFast Components (Demo)',    'quotes@steelfast-demo.example','+91-9100000003', 30, 7),
        (v_tenant_id, v_pune_branch,'VEND-004','SafeGear Industrial (Demo)',     'b2b@safegear-demo.example',  '+91-9100000004', 30, 6)
    ON CONFLICT (tenant_id, vendor_code) DO NOTHING;

    -- Lead Sources + 32 Fictional Leads (per PRD requirement: 30+ fictional leads)
    INSERT INTO public.lead_sources (tenant_id, code, name, channel, campaign_code) VALUES
        (v_tenant_id, 'WEB',  'Website Inquiry', 'inbound', 'CAMP-WEB-26'),
        (v_tenant_id, 'REF',  'Partner Referral','referral','CAMP-REF-26'),
        (v_tenant_id, 'EXPO', 'Trade Expo 2026', 'events',  'CAMP-EXPO-26')
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT id INTO v_src_web  FROM public.lead_sources WHERE tenant_id = v_tenant_id AND code = 'WEB';
    SELECT id INTO v_src_ref  FROM public.lead_sources WHERE tenant_id = v_tenant_id AND code = 'REF';
    SELECT id INTO v_src_expo FROM public.lead_sources WHERE tenant_id = v_tenant_id AND code = 'EXPO';

    FOR v_i IN 1..32 LOOP
        INSERT INTO public.leads (
            tenant_id, branch_id, source_id, company_name, contact_name, email, phone,
            priority, estimated_value, status, next_action_at, notes
        ) VALUES (
            v_tenant_id,
            CASE WHEN v_i % 2 = 0 THEN v_hq_branch ELSE v_pune_branch END,
            CASE WHEN v_i % 3 = 0 THEN v_src_expo WHEN v_i % 2 = 0 THEN v_src_ref ELSE v_src_web END,
            'Synthetic Prospect ' || lpad(v_i::TEXT, 2, '0') || ' Traders',
            'Demo Contact ' || v_i,
            'lead' || v_i || '@demo-prospect.example',
            '+91-92000' || lpad(v_i::TEXT, 5, '0'),
            CASE WHEN v_i % 5 = 0 THEN 'high' WHEN v_i % 4 = 0 THEN 'low' ELSE 'medium' END,
            (25000 + v_i * 7500)::NUMERIC(19, 4),
            CASE
                WHEN v_i <= 10 THEN 'new'
                WHEN v_i <= 18 THEN 'contacted'
                WHEN v_i <= 26 THEN 'qualified'
                WHEN v_i <= 30 THEN 'disqualified'
                ELSE 'converted'
            END,
            now() + make_interval(days => (v_i % 7) - 2),
            'Fictional lead generated for Sales Agent demo testing.'
        );
    END LOOP;

    -- Chart of Accounts (Group Headers + Postable Leaf Accounts)
    INSERT INTO public.chart_of_accounts (id, tenant_id, code, name, account_type, normal_balance, is_group, is_system) VALUES
        (v_coa_asset, v_tenant_id, '1000', 'Assets',      'asset',     'debit',  true, true),
        (v_coa_liab,  v_tenant_id, '2000', 'Liabilities', 'liability', 'credit', true, true),
        (v_coa_eq,    v_tenant_id, '3000', 'Equity',      'equity',    'credit', true, true),
        (v_coa_rev,   v_tenant_id, '4000', 'Revenue',     'revenue',   'credit', true, true),
        (v_coa_exp,   v_tenant_id, '5000', 'Expenses',    'expense',   'debit',  true, true)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.chart_of_accounts (tenant_id, parent_id, code, name, account_type, normal_balance, is_group, is_system) VALUES
        (v_tenant_id, v_coa_asset, '1100', 'Cash & Bank',              'asset',     'debit',  false, true),
        (v_tenant_id, v_coa_asset, '1200', 'Accounts Receivable',      'asset',     'debit',  false, true),
        (v_tenant_id, v_coa_asset, '1300', 'Inventory Asset',          'asset',     'debit',  false, true),
        (v_tenant_id, v_coa_asset, '1400', 'Input GST Receivable',     'asset',     'debit',  false, true),
        (v_tenant_id, v_coa_liab,  '2100', 'Accounts Payable',         'liability', 'credit', false, true),
        (v_tenant_id, v_coa_liab,  '2200', 'Output GST Payable',       'liability', 'credit', false, true),
        (v_tenant_id, v_coa_liab,  '2300', 'Salaries Payable',         'liability', 'credit', false, true),
        (v_tenant_id, v_coa_eq,    '3100', 'Owner Capital',            'equity',    'credit', false, true),
        (v_tenant_id, v_coa_eq,    '3200', 'Retained Earnings',        'equity',    'credit', false, true),
        (v_tenant_id, v_coa_rev,   '4100', 'Sales Revenue - Goods',    'revenue',   'credit', false, true),
        (v_tenant_id, v_coa_rev,   '4200', 'Other Income',             'revenue',   'credit', false, false),
        (v_tenant_id, v_coa_exp,   '5100', 'Cost of Goods Sold',       'expense',   'debit',  false, true),
        (v_tenant_id, v_coa_exp,   '5200', 'Payroll & Salaries',       'expense',   'debit',  false, true),
        (v_tenant_id, v_coa_exp,   '5300', 'Warehouse & Logistics',    'expense',   'debit',  false, false),
        (v_tenant_id, v_coa_exp,   '5400', 'General & Admin Expenses', 'expense',   'debit',  false, false)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    -- 12 Monthly Accounting Periods (FY 2026-27: Apr 2026 – Mar 2027)
    FOR v_m IN 0..11 LOOP
        v_period_start := DATE '2026-04-01' + make_interval(months => v_m);
        INSERT INTO public.accounting_periods (tenant_id, fiscal_year, period_name, start_date, end_date, status)
        VALUES (
            v_tenant_id,
            'FY2627',
            to_char(v_period_start, 'Mon-YYYY'),
            v_period_start,
            (v_period_start + INTERVAL '1 month - 1 day')::DATE,
            'open'
        )
        ON CONFLICT (tenant_id, fiscal_year, period_name) DO NOTHING;
    END LOOP;

    -- Leave Types
    INSERT INTO public.leave_types (tenant_id, code, name, annual_quota_days, is_paid, carry_forward_allowed, max_carry_forward_days) VALUES
        (v_tenant_id, 'CL', 'Casual Leave', 12, true, false, 0),
        (v_tenant_id, 'SL', 'Sick Leave',   10, true, false, 0),
        (v_tenant_id, 'EL', 'Earned Leave', 15, true, true,  30),
        (v_tenant_id, 'LOP','Loss of Pay',   0, false,false, 0)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    -- 24 Fictional Employees (per PRD requirement: 20–30 demo records) + Restricted Compensation
    FOR v_i IN 1..24 LOOP
        INSERT INTO public.employees (
            tenant_id, branch_id, department_id, employee_code, first_name, last_name,
            work_email, designation, employment_type, joining_date, status
        ) VALUES (
            v_tenant_id,
            CASE WHEN v_i % 3 = 0 THEN v_pune_branch ELSE v_hq_branch END,
            CASE (v_i % 6)
                WHEN 0 THEN v_dept_sales
                WHEN 1 THEN v_dept_proc
                WHEN 2 THEN v_dept_ops
                WHEN 3 THEN v_dept_fin
                WHEN 4 THEN v_dept_hr
                ELSE v_dept_admin
            END,
            'EMP-' || lpad(v_i::TEXT, 4, '0'),
            'DemoFirst' || v_i,
            'DemoLast' || v_i,
            'emp' || v_i || '@demo-staff.example',
            CASE (v_i % 6)
                WHEN 0 THEN 'Sales Executive'
                WHEN 1 THEN 'Procurement Specialist'
                WHEN 2 THEN 'Warehouse Coordinator'
                WHEN 3 THEN 'Accounts Officer'
                WHEN 4 THEN 'HR Specialist'
                ELSE 'Operations Associate'
            END,
            'full_time',
            DATE '2024-01-01' + (v_i * 20),
            CASE WHEN v_i = 24 THEN 'probation' ELSE 'active' END
        )
        ON CONFLICT (tenant_id, employee_code) DO NOTHING
        RETURNING id INTO v_emp_id;

        IF v_emp_id IS NOT NULL THEN
            INSERT INTO public.employee_compensation (
                tenant_id, employee_id, effective_from, base_salary_monthly, annual_ctc, components, bank_masked_ref
            ) VALUES (
                v_tenant_id, v_emp_id, DATE '2026-04-01',
                (35000 + v_i * 2500)::NUMERIC(19, 4),
                ((35000 + v_i * 2500) * 12)::NUMERIC(19, 4),
                jsonb_build_object('basic_pct', 50, 'hra_pct', 20, 'special_pct', 30),
                'XXXX-XXXX-' || lpad((1000 + v_i)::TEXT, 4, '0')
            )
            ON CONFLICT (tenant_id, employee_id, effective_from) DO NOTHING;
        END IF;
    END LOOP;

    -- Workflow Definitions (versioned approval rules)
    INSERT INTO public.workflow_definitions (tenant_id, workflow_key, name, entity_type, version_number, requires_maker_checker, rules_config) VALUES
        (v_tenant_id, 'quotation_discount_approval', 'Quotation Discount Approval', 'quotation', 1, true,
            '{"condition": "discount_percent > 10", "steps": [{"order": 1, "role": "sales_manager"}]}'::jsonb),
        (v_tenant_id, 'purchase_order_approval', 'Purchase Order Approval', 'purchase_order', 1, true,
            '{"condition": "total_amount > 50000", "steps": [{"order": 1, "role": "finance_manager"}]}'::jsonb),
        (v_tenant_id, 'journal_posting_approval', 'Journal Entry Posting Approval', 'journal_entry', 1, true,
            '{"condition": "always", "steps": [{"order": 1, "role": "finance_manager"}]}'::jsonb),
        (v_tenant_id, 'leave_request_approval', 'Employee Leave Approval', 'leave_request', 1, true,
            '{"condition": "always", "steps": [{"order": 1, "role": "hr_manager"}]}'::jsonb)
    ON CONFLICT (tenant_id, workflow_key, version_number) DO NOTHING;

    -- AI Agents & Governance Policies (MVP capped at L2 — human approval required for writes)
    INSERT INTO public.ai_agents (id, tenant_id, agent_key, name, agent_domain, description) VALUES
        (v_agent_orch,  v_tenant_id, 'business_orchestrator', 'Business Orchestrator', 'orchestrator', 'Cross-department planner: routes questions to specialist agents and ranks actions by urgency and money impact.'),
        (v_agent_hr,    v_tenant_id, 'hr_assistant',          'HR Assistant',          'hr',           'Attendance, leave, payroll variance, and cited policy Q&A.'),
        (v_agent_sales, v_tenant_id, 'sales_agent',           'Sales Agent',           'sales',        'Pipeline, overdue follow-ups, quote drafts, customer intelligence.'),
        (v_agent_cfo,   v_tenant_id, 'cfo_agent',             'CFO Agent',             'finance',      'Cash position, payables/receivables pressure, expenses, and posted-journal profit summary.'),
        (v_agent_proc,  v_tenant_id, 'procurement_agent',     'Procurement Agent',     'procurement',  'Open requisitions, purchase orders, vendor concentration, and supplier-invoice match exceptions.'),
        (v_agent_inv,   v_tenant_id, 'inventory_agent',       'Inventory Agent',       'inventory',    'Available stock, low-stock replenishment, stock movements, slow-moving ageing, counts and adjustments.'),
        (v_agent_coll,  v_tenant_id, 'collections_agent',     'Collections Agent',     'finance',      'Ageing-bucketed overdue receivables worklist and payment-reminder drafts for human review.'),
        (v_agent_doc,   v_tenant_id, 'document_agent',        'Document Agent',        'documents',    'Document register, classification, versions, and missing-file exceptions. OCR text extraction is not enabled.')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.agent_policies (tenant_id, agent_id, policy_version, max_autonomy_level, kill_switch_enabled, allowed_tools, approval_required_tools) VALUES
        (v_tenant_id, v_agent_orch,  1, 'L2', false, ARRAY[]::TEXT[], ARRAY[]::TEXT[]),
        (v_tenant_id, v_agent_hr,    1, 'L2', false, ARRAY[]::TEXT[], ARRAY['finance.prepare_payroll_journal_draft']),
        (v_tenant_id, v_agent_sales, 1, 'L2', false, ARRAY[]::TEXT[], ARRAY['sales.prepare_quotation_draft', 'sales.prepare_followup_draft']),
        (v_tenant_id, v_agent_cfo,   1, 'L2', false, ARRAY[]::TEXT[], ARRAY['finance.prepare_management_pack_draft']),
        (v_tenant_id, v_agent_proc,  1, 'L2', false, ARRAY[]::TEXT[], ARRAY['procurement.prepare_requisition_draft']),
        (v_tenant_id, v_agent_inv,   1, 'L2', false, ARRAY[]::TEXT[], ARRAY['inventory.prepare_replenishment_draft']),
        (v_tenant_id, v_agent_coll,  1, 'L2', false, ARRAY[]::TEXT[], ARRAY['collections.prepare_reminder_draft']),
        (v_tenant_id, v_agent_doc,   1, 'L2', false, ARRAY[]::TEXT[], ARRAY['documents.prepare_exception_report_draft'])
            ARRAY['documents.prepare_exception_report_draft'])
    ON CONFLICT (tenant_id, agent_id, policy_version) DO NOTHING;

END;
$$;

COMMIT;

-- ============================================================================
-- END OF DATABASE_SEED.sql
-- ============================================================================
