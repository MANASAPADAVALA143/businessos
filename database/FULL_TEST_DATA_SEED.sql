-- ============================================================================
-- GNANOVA Agentic Business OS — LARGE FULL-FEATURE TEST DATA SEED
-- File: database/FULL_TEST_DATA_SEED.sql
--
-- PURPOSE:
--   Populates your existing Supabase tenant with a large, coherent, cross-linked
--   synthetic dataset so EVERY module, chart, ageing bucket, workflow, and AI
--   agent can be thoroughly tested end-to-end.
--
-- SAFETY:
--   * DEV / STAGING ONLY — Do NOT run in production.
--   * 100% synthetic/fictional data (no real people, emails, bank secrets).
--   * Idempotent: uses ON CONFLICT DO NOTHING / existence guards.
--   * Preserves all existing records (uses T-* prefixes to avoid collisions).
--   * Does NOT create a new Supabase project or modify schema/RLS.
--
-- HOW TO RUN:
--   1. Open Supabase Dashboard -> SQL Editor -> New Query.
--   2. (Optional) Set v_target_email below if you have multiple tenants/users.
--   3. Paste this entire file and click RUN.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    -- Optional: set your login email to target a specific workspace owner.
    -- Leave NULL to auto-pick demo tenant (11111111-...) or the first active tenant.
    v_target_email TEXT := NULL;

    v_tenant_id    UUID;
    v_user_id      UUID;
    v_br_hq        UUID;
    v_br_west      UUID;
    v_wh_main      UUID;
    v_wh_west      UUID;
    v_uom_pcs      UUID;
    v_period_id    UUID;
    v_pstart       DATE;
    v_pend         DATE;
    v_post_date    DATE;

    v_dept_ids     UUID[] := ARRAY[]::UUID[];
    v_cat_ids      UUID[] := ARRAY[]::UUID[];
    v_prod_ids     UUID[] := ARRAY[]::UUID[];
    v_cust_ids     UUID[] := ARRAY[]::UUID[];
    v_vend_ids     UUID[] := ARRAY[]::UUID[];
    v_src_ids      UUID[] := ARRAY[]::UUID[];
    v_emp_ids      UUID[] := ARRAY[]::UUID[];
    v_job_ids      UUID[] := ARRAY[]::UUID[];
    v_so_ids       UUID[] := ARRAY[]::UUID[];
    v_po_ids       UUID[] := ARRAY[]::UUID[];
    v_pick_ids     UUID[] := ARRAY[]::UUID[];

    v_acc_cash     UUID;
    v_acc_ar       UUID;
    v_acc_inv      UUID;
    v_acc_ap       UUID;
    v_acc_sal_pay  UUID;
    v_acc_ded_pay  UUID;
    v_acc_rev      UUID;
    v_acc_cogs     UUID;
    v_acc_sal_exp  UUID;
    v_acc_ops_exp  UUID;

    v_lt_cl        UUID;
    v_lt_sl        UUID;
    v_lt_el        UUID;

    v_tmp_id       UUID;
    v_tmp_id2      UUID;
    v_tmp_id3      UUID;
    v_grn_prod     UUID;
    v_grn_uom      UUID;
    v_item_id      UUID;
    v_line_amt     NUMERIC(19,4);
    v_tax_amt      NUMERIC(19,4);
    v_tot_amt      NUMERIC(19,4);
    v_paid_amt     NUMERIC(19,4);
    v_due_dt       DATE;
    v_inv_dt       DATE;
    v_status       TEXT;
    v_i            INT;
    v_j            INT;
    v_cnt          INT;
    v_unit_cost    NUMERIC(19,6);
    v_sell_price   NUMERIC(19,4);
    v_qty          NUMERIC(18,6);
    v_adj_id       UUID;
    v_sc_id        UUID;
    v_tr_id        UUID;
    v_je_id        UUID;
BEGIN
    -- ------------------------------------------------------------------------
    -- 0. RESOLVE OR AUTO-CREATE TARGET TENANT & OWNER USER (SELF-CONTAINED)
    -- ------------------------------------------------------------------------
    IF v_target_email IS NOT NULL THEN
        SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(v_target_email) LIMIT 1;
    END IF;
    IF v_user_id IS NULL THEN
        SELECT id INTO v_user_id FROM auth.users WHERE lower(email) IN ('demo@gnanova.app', 'aarav.sharma@astertrading.in') ORDER BY CASE WHEN lower(email) = 'demo@gnanova.app' THEN 0 ELSE 1 END LIMIT 1;
    END IF;
    IF v_user_id IS NULL THEN
        SELECT id INTO v_user_id FROM auth.users ORDER BY created_at ASC LIMIT 1;
    END IF;
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'No auth.users record found. Create at least one user in Supabase Auth first.';
    END IF;

    SELECT id INTO v_tenant_id FROM public.tenants WHERE id = '11111111-1111-4111-8111-111111111111' LIMIT 1;
    IF v_tenant_id IS NULL THEN
        SELECT id INTO v_tenant_id FROM public.tenants WHERE status = 'active' ORDER BY created_at ASC LIMIT 1;
    END IF;
    IF v_tenant_id IS NULL THEN
        v_tenant_id := '11111111-1111-4111-8111-111111111111';
        INSERT INTO public.tenants (
            id, slug, legal_name, display_name, industry_pack, base_currency,
            timezone, fiscal_year_start_month, contact_email, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id, 'aster-trading', 'Aster Trading & Distribution Pvt Ltd',
            'Aster Trading & Distribution', 'trading_distribution', 'INR',
            'Asia/Kolkata', 4, 'demo@gnanova.app', 'active', v_user_id, v_user_id
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.tenant_settings (tenant_id, created_by, updated_by)
        VALUES (v_tenant_id, v_user_id, v_user_id)
        ON CONFLICT (tenant_id) DO NOTHING;
    END IF;

    -- Ensure user_profiles & active owner membership exist for v_user_id
    INSERT INTO public.user_profiles (id, full_name, email, timezone)
    SELECT u.id, COALESCE(NULLIF(u.raw_user_meta_data->>'full_name', ''), split_part(u.email, '@', 1)), u.email, 'Asia/Kolkata'
    FROM auth.users u WHERE u.id = v_user_id
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.memberships (tenant_id, user_id, all_branches, is_owner, status, joined_at, created_by, updated_by)
    VALUES (v_tenant_id, v_user_id, true, true, 'active', now(), v_user_id, v_user_id)
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET is_owner = true, all_branches = true, status = 'active';

    RAISE NOTICE 'Seeding FULL TEST DATA into tenant % using owner %', v_tenant_id, v_user_id;

    -- ------------------------------------------------------------------------
    -- 1. FOUNDATION: BRANCHES, WAREHOUSES, DEPARTMENTS, UOM, CATEGORIES
    -- ------------------------------------------------------------------------
    INSERT INTO public.branches (tenant_id, code, name, is_headquarters, status, created_by, updated_by)
    VALUES
        (v_tenant_id, 'HQ-BLR',  'Bengaluru Headquarters', true,  'active', v_user_id, v_user_id),
        (v_tenant_id, 'BR-WEST', 'Mumbai West Regional',   false, 'active', v_user_id, v_user_id)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT id INTO v_br_hq   FROM public.branches WHERE tenant_id = v_tenant_id ORDER BY is_headquarters DESC, created_at ASC LIMIT 1;
    SELECT id INTO v_br_west FROM public.branches WHERE tenant_id = v_tenant_id AND id <> v_br_hq ORDER BY created_at ASC LIMIT 1;
    IF v_br_west IS NULL THEN v_br_west := v_br_hq; END IF;

    INSERT INTO public.warehouses (tenant_id, branch_id, code, name, warehouse_type, is_default, status, created_by, updated_by)
    VALUES
        (v_tenant_id, v_br_hq,   'WH-MAIN',    'Bengaluru Central Warehouse', 'main',    true,  'active', v_user_id, v_user_id),
        (v_tenant_id, v_br_west, 'WH-WEST',    'Mumbai Distribution Hub',     'main',    false, 'active', v_user_id, v_user_id),
        (v_tenant_id, v_br_hq,   'WH-TRANSIT', 'In-Transit Staging Yard',     'transit', false, 'active', v_user_id, v_user_id)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT id INTO v_wh_main FROM public.warehouses WHERE tenant_id = v_tenant_id AND code = 'WH-MAIN' LIMIT 1;
    IF v_wh_main IS NULL THEN
        SELECT id INTO v_wh_main FROM public.warehouses WHERE tenant_id = v_tenant_id ORDER BY is_default DESC, created_at ASC LIMIT 1;
    END IF;
    SELECT id INTO v_wh_west FROM public.warehouses WHERE tenant_id = v_tenant_id AND code = 'WH-WEST' LIMIT 1;
    IF v_wh_west IS NULL THEN v_wh_west := v_wh_main; END IF;

    -- Departments (6)
    INSERT INTO public.departments (tenant_id, branch_id, code, name, status, created_by, updated_by)
    VALUES
        (v_tenant_id, v_br_hq,   'SALES', 'Sales & Commercial',       'active', v_user_id, v_user_id),
        (v_tenant_id, v_br_hq,   'OPS',   'Warehouse & Operations',   'active', v_user_id, v_user_id),
        (v_tenant_id, v_br_hq,   'PROC',  'Procurement & Sourcing',   'active', v_user_id, v_user_id),
        (v_tenant_id, v_br_hq,   'FIN',   'Finance & Accounting',     'active', v_user_id, v_user_id),
        (v_tenant_id, v_br_hq,   'HR',    'Human Resources',          'active', v_user_id, v_user_id),
        (v_tenant_id, v_br_west, 'MKT',   'Marketing & Demand Gen',   'active', v_user_id, v_user_id)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT array_agg(id ORDER BY code) INTO v_dept_ids FROM public.departments WHERE tenant_id = v_tenant_id;

    -- UOM
    INSERT INTO public.units_of_measure (tenant_id, code, name, category, decimal_precision, status)
    VALUES
        (v_tenant_id, 'PCS', 'Pieces',  'quantity', 0, 'active'),
        (v_tenant_id, 'BOX', 'Cartons', 'package',  0, 'active'),
        (v_tenant_id, 'KG',  'Kilogram','weight',   2, 'active')
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT id INTO v_uom_pcs FROM public.units_of_measure WHERE tenant_id = v_tenant_id ORDER BY CASE WHEN code = 'PCS' THEN 0 ELSE 1 END LIMIT 1;

    -- Product Categories (5)
    INSERT INTO public.product_categories (tenant_id, code, name, status)
    VALUES
        (v_tenant_id, 'CAT-ELEC', 'Industrial Electricals',   'active'),
        (v_tenant_id, 'CAT-SAFE', 'Safety & PPE Gear',        'active'),
        (v_tenant_id, 'CAT-PACK', 'Packaging Supplies',       'active'),
        (v_tenant_id, 'CAT-TOOL', 'Power & Hand Tools',       'active'),
        (v_tenant_id, 'CAT-HVAC', 'HVAC & Ventilation',       'active')
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT array_agg(id ORDER BY code) INTO v_cat_ids FROM public.product_categories WHERE tenant_id = v_tenant_id;

    -- ------------------------------------------------------------------------
    -- 2. CHART OF ACCOUNTS, OPEN PERIOD & LEAVE TYPES
    -- ------------------------------------------------------------------------
    INSERT INTO public.chart_of_accounts (tenant_id, code, name, account_type, normal_balance, is_group, is_active)
    VALUES
        (v_tenant_id, '1100', 'Cash & Bank',                'asset',     'debit',  false, true),
        (v_tenant_id, '1200', 'Accounts Receivable',        'asset',     'debit',  false, true),
        (v_tenant_id, '1300', 'Inventory Asset',            'asset',     'debit',  false, true),
        (v_tenant_id, '2100', 'Accounts Payable',           'liability', 'credit', false, true),
        (v_tenant_id, '2300', 'Salaries Payable',           'liability', 'credit', false, true),
        (v_tenant_id, '2310', 'Payroll Deductions Payable', 'liability', 'credit', false, true),
        (v_tenant_id, '4100', 'Sales Revenue - Goods',      'revenue',   'credit', false, true),
        (v_tenant_id, '5100', 'Cost of Goods Sold',         'expense',   'debit',  false, true),
        (v_tenant_id, '5200', 'Payroll & Salaries Expense', 'expense',   'debit',  false, true),
        (v_tenant_id, '5300', 'Warehouse & Ops Expense',    'expense',   'debit',  false, true)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT id INTO v_acc_cash    FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '1100' AND is_group = false AND is_active = true LIMIT 1;
    SELECT id INTO v_acc_ar      FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '1200' AND is_group = false AND is_active = true LIMIT 1;
    SELECT id INTO v_acc_inv     FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '1300' AND is_group = false AND is_active = true LIMIT 1;
    SELECT id INTO v_acc_ap      FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '2100' AND is_group = false AND is_active = true LIMIT 1;
    SELECT id INTO v_acc_sal_pay FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '2300' AND is_group = false AND is_active = true LIMIT 1;
    SELECT id INTO v_acc_ded_pay FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '2310' AND is_group = false AND is_active = true LIMIT 1;
    SELECT id INTO v_acc_rev     FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '4100' AND is_group = false AND is_active = true LIMIT 1;
    IF v_acc_rev IS NULL THEN
        SELECT id INTO v_acc_rev FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND account_type = 'revenue' AND is_group = false AND is_active = true LIMIT 1;
    END IF;
    SELECT id INTO v_acc_cogs    FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '5100' AND is_group = false AND is_active = true LIMIT 1;
    IF v_acc_cogs IS NULL THEN
        SELECT id INTO v_acc_cogs FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND account_type = 'expense' AND is_group = false AND is_active = true LIMIT 1;
    END IF;
    SELECT id INTO v_acc_sal_exp FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '5200' AND is_group = false AND is_active = true LIMIT 1;
    SELECT id INTO v_acc_ops_exp FROM public.chart_of_accounts WHERE tenant_id = v_tenant_id AND code = '5300' AND is_group = false AND is_active = true LIMIT 1;

    SELECT id, start_date, end_date INTO v_period_id, v_pstart, v_pend
    FROM public.accounting_periods
    WHERE tenant_id = v_tenant_id AND status = 'open'
    ORDER BY (CASE WHEN CURRENT_DATE BETWEEN start_date AND end_date THEN 0 ELSE 1 END), start_date DESC
    LIMIT 1;

    IF v_period_id IS NULL THEN
        INSERT INTO public.accounting_periods (tenant_id, fiscal_year, period_name, start_date, end_date, status)
        VALUES (
            v_tenant_id,
            to_char(CURRENT_DATE, 'YYYY'),
            to_char(CURRENT_DATE, 'Mon-YYYY'),
            date_trunc('month', CURRENT_DATE)::date,
            (date_trunc('month', CURRENT_DATE) + interval '1 month - 1 day')::date,
            'open'
        )
        RETURNING id, start_date, end_date INTO v_period_id, v_pstart, v_pend;
    END IF;
    v_post_date := GREATEST(v_pstart, LEAST(CURRENT_DATE, v_pend));

    -- Leave Types
    INSERT INTO public.leave_types (tenant_id, code, name, annual_quota_days, is_paid, carry_forward_allowed, max_carry_forward_days, status)
    VALUES
        (v_tenant_id, 'CL', 'Casual Leave',  12, true, false, 0,  'active'),
        (v_tenant_id, 'SL', 'Sick Leave',    10, true, false, 0,  'active'),
        (v_tenant_id, 'EL', 'Earned Leave',  18, true, true,  30, 'active')
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT id INTO v_lt_cl FROM public.leave_types WHERE tenant_id = v_tenant_id AND code = 'CL' LIMIT 1;
    SELECT id INTO v_lt_sl FROM public.leave_types WHERE tenant_id = v_tenant_id AND code = 'SL' LIMIT 1;
    SELECT id INTO v_lt_el FROM public.leave_types WHERE tenant_id = v_tenant_id AND code = 'EL' LIMIT 1;

    -- ------------------------------------------------------------------------
    -- 3. 40 PRODUCTS (SKUs) + OPENING STOCK ACROSS WH-MAIN & WH-WEST
    --    Includes ~8 deliberately LOW STOCK SKUs for AI replenishment alerts
    -- ------------------------------------------------------------------------
    FOR v_i IN 1..40 LOOP
        v_unit_cost  := 250 + (v_i * 85);
        v_sell_price := round((v_unit_cost * 1.42)::numeric, 2);

        INSERT INTO public.products (
            tenant_id, sku, name, category_id, base_uom_id, product_type,
            standard_cost, selling_price, reorder_level, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id,
            'T-SKU-' || lpad(v_i::text, 3, '0'),
            (ARRAY[
                'LED Floodlight 100W','Armoured Cable 4C','Safety Helmet Class-E','Stretch Wrap Roll 500mm','Angle Grinder 4-inch',
                'Axial Exhaust Fan 12"','MCB 32A Double Pole','Reflective Safety Vest','Corrugated Box 5-Ply','Cordless Drill 18V',
                'Industrial Fan 24"','Distribution Board 8W','Nitrile Work Gloves','BOPP Packing Tape','Torque Wrench Set',
                'Air Curtain 4ft','Cable Tray Perforated','Full Body Harness','Bubble Wrap Roll 1m','Impact Driver Pro',
                'Duct Inline Fan','Surge Protector 3-Phase','Steel Toe Boots #9','Pallet Strapping PET','Laser Distance Meter',
                'Exhaust Louver Grille','Timer Relay Digital','Ear Muff Noise-Block','Kraft Mailer Pack','Heat Gun 2000W',
                'Centrifugal Blower','Panel Meter Digital','Safety Goggles Anti-Fog','Edge Protector Corner','Crimping Tool Heavy',
                'Ventilation Flexible Duct','Contactor 40A AC','Respirator N95 Box','Void Fill Cushion','Hydraulic Jack 5T'
            ])[v_i],
            v_cat_ids[((v_i - 1) % array_length(v_cat_ids, 1)) + 1],
            v_uom_pcs,
            'goods',
            v_unit_cost,
            v_sell_price,
            CASE WHEN v_i % 5 = 0 THEN 40 ELSE 15 END,
            'active',
            v_user_id,
            v_user_id
        )
        ON CONFLICT (tenant_id, sku) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.products WHERE tenant_id = v_tenant_id AND sku = 'T-SKU-' || lpad(v_i::text, 3, '0');
        v_prod_ids := array_append(v_prod_ids, v_tmp_id);

        -- Opening stock (every 5th SKU is LOW STOCK below reorder_level=40)
        IF NOT EXISTS (
            SELECT 1 FROM public.stock_movements
            WHERE tenant_id = v_tenant_id AND product_id = v_tmp_id AND warehouse_id = v_wh_main
              AND source_type = 'seed_opening' AND movement_line_key = 'main'
        ) THEN
            v_qty := CASE WHEN v_i % 5 = 0 THEN 6 + (v_i % 7) ELSE 65 + (v_i * 3) END;
            PERFORM app.post_stock_movement(
                v_tenant_id, v_wh_main, v_tmp_id, 'opening_balance', v_qty, v_unit_cost,
                'seed_opening', v_tmp_id, 'main', 'INR', v_user_id, 'Full test seed opening stock',
                now() - interval '45 days'
            );
        END IF;

        IF v_wh_west <> v_wh_main AND v_i <= 20 AND NOT EXISTS (
            SELECT 1 FROM public.stock_movements
            WHERE tenant_id = v_tenant_id AND product_id = v_tmp_id AND warehouse_id = v_wh_west
              AND source_type = 'seed_opening' AND movement_line_key = 'west'
        ) THEN
            PERFORM app.post_stock_movement(
                v_tenant_id, v_wh_west, v_tmp_id, 'opening_balance', 25 + v_i, v_unit_cost * 1.02,
                'seed_opening', v_tmp_id, 'west', 'INR', v_user_id, 'Mumbai Hub opening stock',
                now() - interval '40 days'
            );
        END IF;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 4. 25 CUSTOMERS & 12 VENDORS
    -- ------------------------------------------------------------------------
    FOR v_i IN 1..25 LOOP
        INSERT INTO public.customers (
            tenant_id, customer_code, name, customer_type, email, phone, tax_id,
            credit_limit, payment_terms_days, status, owner_user_id, created_by, updated_by
        )
        VALUES (
            v_tenant_id,
            'T-CUST-' || lpad(v_i::text, 3, '0'),
            (ARRAY[
                'Apex Infra Solutions','Bharat Logistics Ltd','Crest Electro Works','Deccan Trade Corp','Everest BuildMart',
                'Frontier Industrial Co','Galaxy Supply Chain','Horizon Warehousing','Indus Hardware Hub','Jupiter Distributors',
                'Kaveri Engineering','Lotus Retail Network','Metro Packaging Ltd','Nexus Facility Tech','Orion MEP Services',
                'Pinnacle Steel & Tools','Quantum Wholesale','Redwood Enterprises','Shree Ganesh Traders','Titan Cold Chain',
                'Unity Builders Group','Vanguard Safety Pvt','Western Coast Traders','Xenon Automation','Zenith Commerce Hub'
            ])[v_i],
            'company',
            'accounts' || v_i || '@synthetic-cust.example',
            '+91-98000' || lpad(v_i::text, 5, '0'),
            '29AABCT' || lpad((1000 + v_i)::text, 4, '0') || 'A1Z5',
            150000 + (v_i * 45000),
            CASE WHEN v_i % 3 = 0 THEN 45 ELSE 30 END,
            CASE WHEN v_i = 24 THEN 'on_hold' ELSE 'active' END,
            v_user_id, v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, customer_code) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.customers WHERE tenant_id = v_tenant_id AND customer_code = 'T-CUST-' || lpad(v_i::text, 3, '0');
        v_cust_ids := array_append(v_cust_ids, v_tmp_id);
    END LOOP;

    FOR v_i IN 1..12 LOOP
        INSERT INTO public.vendors (
            tenant_id, vendor_code, name, email, phone, tax_id,
            payment_terms_days, lead_time_days, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id,
            'T-VEND-' || lpad(v_i::text, 3, '0'),
            (ARRAY[
                'Shakti Cables & Wires','Krypton LED India','SafeGuard PPE Mfg','PackPro Polymers','VoltMax Switchgear',
                'AeroFlow HVAC Systems','IronGrip Tools Corp','PrimeBox Corrugators','Nordic Fasteners IN','EcoShield Coatings',
                'Dynamic Motors Ltd','Precision Gauges Co'
            ])[v_i],
            'orders' || v_i || '@synthetic-vendor.example',
            '+91-97000' || lpad(v_i::text, 5, '0'),
            '27AABCV' || lpad((2000 + v_i)::text, 4, '0') || 'B1Z9',
            30,
            5 + (v_i * 2),
            CASE WHEN v_i = 12 THEN 'on_hold' ELSE 'active' END,
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, vendor_code) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.vendors WHERE tenant_id = v_tenant_id AND vendor_code = 'T-VEND-' || lpad(v_i::text, 3, '0');
        v_vend_ids := array_append(v_vend_ids, v_tmp_id);
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 5. 6 MARKETING LEAD SOURCES / CAMPAIGNS (2 WITHOUT SPEND -> ROI OMITTED)
    -- ------------------------------------------------------------------------
    INSERT INTO public.lead_sources (tenant_id, code, name, channel, campaign_code, campaign_spend, currency_code, status, created_by)
    VALUES
        (v_tenant_id, 'TS-EXPO26',   'India Industrial Expo 2026', 'Events',   'CMP-EXPO-26',  180000, 'INR', 'active', v_user_id),
        (v_tenant_id, 'TS-GADS-Q4',  'Google Search B2B Q4',       'Paid Ads', 'CMP-GADS-Q4',  120000, 'INR', 'active', v_user_id),
        (v_tenant_id, 'TS-LINKEDIN', 'LinkedIn ABM Distributors',  'Social',   'CMP-LI-ABM',    95000, 'INR', 'active', v_user_id),
        (v_tenant_id, 'TS-PARTNER',  'Dealer Referral Network',    'Referral', 'CMP-REF-26',    40000, 'INR', 'active', v_user_id),
        (v_tenant_id, 'TS-ORGANIC',  'Organic Website Inquiry',    'Organic',  NULL,             NULL, 'INR', 'active', v_user_id),
        (v_tenant_id, 'TS-COLD',     'Field Sales Cold Outreach',  'Direct',   NULL,             NULL, 'INR', 'active', v_user_id)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT array_agg(id ORDER BY code) INTO v_src_ids FROM public.lead_sources WHERE tenant_id = v_tenant_id AND code LIKE 'TS-%';

    -- ------------------------------------------------------------------------
    -- 6. 35 SYNTHETIC LEADS, 20 OPPORTUNITIES, 18 FOLLOW-UPS
    -- ------------------------------------------------------------------------
    SELECT count(*) INTO v_cnt FROM public.leads WHERE tenant_id = v_tenant_id AND notes LIKE '%[FULL_SEED]%';
    IF v_cnt = 0 THEN
        FOR v_i IN 1..35 LOOP
            v_status := (ARRAY['new','contacted','qualified','qualified','converted','disqualified'])[((v_i - 1) % 6) + 1];
            INSERT INTO public.leads (
                tenant_id, branch_id, source_id, company_name, contact_name, email, phone,
                priority, estimated_value, currency_code, owner_user_id, status,
                next_action_at, notes, created_by, updated_by
            )
            VALUES (
                v_tenant_id, v_br_hq,
                v_src_ids[((v_i - 1) % array_length(v_src_ids, 1)) + 1],
                (ARRAY['Aarohi Electricals','Narmada Traders','Konkan Switchgear','Deccan Cable House','Sahyadri Industrial','Malabar Tools','Godavari Controls','Vindhya Hardware'])[((v_i - 1) % 8) + 1] || ' #' || lpad(v_i::text, 2, '0'),
                'Contact Person ' || v_i,
                'lead' || v_i || '@prospect.example',
                '+91-99100' || lpad(v_i::text, 5, '0'),
                (ARRAY['low','medium','high','urgent'])[((v_i - 1) % 4) + 1],
                45000 + (v_i * 18500),
                'INR', v_user_id, v_status,
                now() + ((v_i - 12) || ' days')::interval,
                'Inbound prospect for distributor follow-up [FULL_SEED]',
                v_user_id, v_user_id
            )
            RETURNING id INTO v_tmp_id;

            IF v_i <= 20 THEN
                INSERT INTO public.opportunities (
                    tenant_id, branch_id, customer_id, lead_id, source_id, title,
                    stage, amount, currency_code, probability_pct, expected_close_date,
                    lost_reason, owner_user_id, created_by, updated_by
                )
                VALUES (
                    v_tenant_id, v_br_hq,
                    v_cust_ids[((v_i - 1) % array_length(v_cust_ids, 1)) + 1],
                    v_tmp_id,
                    v_src_ids[((v_i - 1) % array_length(v_src_ids, 1)) + 1],
                    'Annual Supply Contract #' || v_i,
                    (ARRAY['new','qualified','proposal','negotiation','won','lost'])[((v_i - 1) % 6) + 1],
                    120000 + (v_i * 32000),
                    'INR',
                    (ARRAY[15, 35, 55, 75, 100, 0])[((v_i - 1) % 6) + 1],
                    CURRENT_DATE + ((v_i * 4 - 20) || ' days')::interval,
                    CASE WHEN ((v_i - 1) % 6) + 1 = 6 THEN 'Price mismatch vs local vendor' ELSE NULL END,
                    v_user_id, v_user_id, v_user_id
                );
            END IF;

            IF v_i <= 18 THEN
                INSERT INTO public.follow_ups (
                    tenant_id, entity_type, entity_id, title, channel, priority,
                    draft_message, owner_user_id, due_at, status, created_by, updated_by
                )
                VALUES (
                    v_tenant_id, 'lead', v_tmp_id,
                    CASE WHEN v_i <= 7 THEN 'OVERDUE: Quote follow-up #' || v_i ELSE 'Scheduled check-in #' || v_i END,
                    (ARRAY['email','whatsapp','call','meeting'])[((v_i - 1) % 4) + 1],
                    (ARRAY['urgent','high','medium','low'])[((v_i - 1) % 4) + 1],
                    'Hi Contact Person ' || v_i || ', checking in on your Trading & Distribution requirement. (Draft only — not sent)',
                    v_user_id,
                    now() + ((v_i - 9) || ' days')::interval,
                    CASE WHEN v_i > 15 THEN 'completed' ELSE 'pending' END,
                    v_user_id, v_user_id
                );
            END IF;
        END LOOP;
    END IF;

    -- ------------------------------------------------------------------------
    -- 7. ORDER-TO-CASH: 10 QUOTES, 12 ORDERS, 6 PICKS, 6 DISPATCHES,
    --    15 INVOICES (ALL AGEING BUCKETS), AR, RECEIPTS & 3 SALES RETURNS
    -- ------------------------------------------------------------------------
    FOR v_i IN 1..10 LOOP
        v_line_amt := 55000 + (v_i * 14000);
        v_tax_amt  := round((v_line_amt * 0.18)::numeric, 2);
        v_tot_amt  := v_line_amt + v_tax_amt;
        INSERT INTO public.quotations (
            tenant_id, branch_id, customer_id, quotation_number, quote_date, valid_until,
            currency_code, subtotal_amount, discount_percent, discount_amount, tax_amount, total_amount,
            approval_required, status, owner_user_id, notes, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, v_cust_ids[((v_i - 1) % 20) + 1],
            'T-QT-' || lpad(v_i::text, 4, '0'),
            CURRENT_DATE - ((25 - v_i) || ' days')::interval,
            CURRENT_DATE + interval '30 days',
            'INR', v_line_amt, CASE WHEN v_i % 4 = 0 THEN 14 ELSE 5 END, 0, v_tax_amt, v_tot_amt,
            (v_i % 4 = 0),
            (ARRAY['draft','submitted','approved','accepted','rejected'])[((v_i - 1) % 5) + 1],
            v_user_id, 'Distributor quotation for review [FULL_SEED]', v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, branch_id, quotation_number) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.quotations WHERE tenant_id = v_tenant_id AND quotation_number = 'T-QT-' || lpad(v_i::text, 4, '0');
        IF NOT EXISTS (SELECT 1 FROM public.quotation_items WHERE tenant_id = v_tenant_id AND quotation_id = v_tmp_id) THEN
            INSERT INTO public.quotation_items (
                tenant_id, quotation_id, line_no, product_id, description, uom_id,
                quantity, unit_price, discount_pct, discount_amount, tax_amount, line_total
            )
            VALUES (
                v_tenant_id, v_tmp_id, 1, v_prod_ids[((v_i - 1) % 30) + 1],
                'Bulk Industrial Supply Line', v_uom_pcs, 20, round((v_line_amt / 20)::numeric, 2),
                0, 0, v_tax_amt, v_tot_amt
            );
        END IF;
    END LOOP;

    FOR v_i IN 1..12 LOOP
        v_line_amt := 48000 + (v_i * 19500);
        v_tax_amt  := round((v_line_amt * 0.18)::numeric, 2);
        v_tot_amt  := v_line_amt + v_tax_amt;
        INSERT INTO public.sales_orders (
            tenant_id, branch_id, customer_id, order_number, order_date,
            currency_code, subtotal_amount, discount_amount, tax_amount, total_amount,
            status, owner_user_id, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, v_cust_ids[((v_i - 1) % 20) + 1],
            'T-SO-' || lpad(v_i::text, 4, '0'),
            CURRENT_DATE - ((35 - v_i * 2) || ' days')::interval,
            'INR', v_line_amt, 0, v_tax_amt, v_tot_amt,
            (ARRAY['confirmed','partially_fulfilled','fulfilled','invoiced'])[((v_i - 1) % 4) + 1],
            v_user_id, v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, branch_id, order_number) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.sales_orders WHERE tenant_id = v_tenant_id AND order_number = 'T-SO-' || lpad(v_i::text, 4, '0');
        v_so_ids := array_append(v_so_ids, v_tmp_id);

        IF NOT EXISTS (SELECT 1 FROM public.sales_order_items WHERE tenant_id = v_tenant_id AND sales_order_id = v_tmp_id) THEN
            INSERT INTO public.sales_order_items (
                tenant_id, sales_order_id, line_no, product_id, description, uom_id,
                ordered_qty, dispatched_qty, invoiced_qty, unit_price, discount_amount, tax_amount, line_total
            )
            VALUES (
                v_tenant_id, v_tmp_id, 1, v_prod_ids[((v_i - 1) % 25) + 1],
                'Order Line Item #' || v_i, v_uom_pcs, 10,
                CASE WHEN v_i <= 6 THEN 6 ELSE 0 END,
                CASE WHEN v_i <= 4 THEN 6 ELSE 0 END,
                round((v_line_amt / 10)::numeric, 2), 0, v_tax_amt, v_tot_amt
            );
        END IF;
    END LOOP;

    -- 6 Pick Lists & 6 Dispatches
    FOR v_i IN 1..6 LOOP
        INSERT INTO public.pick_lists (tenant_id, sales_order_id, warehouse_id, pick_number, assigned_to, status, created_by, updated_by)
        VALUES (
            v_tenant_id, v_so_ids[v_i], v_wh_main, 'T-PK-' || lpad(v_i::text, 4, '0'), v_user_id,
            (ARRAY['draft','picking','picked','packed','picked','packed'])[v_i],
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, pick_number) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.pick_lists WHERE tenant_id = v_tenant_id AND pick_number = 'T-PK-' || lpad(v_i::text, 4, '0');
        v_pick_ids := array_append(v_pick_ids, v_tmp_id);

        SELECT id, product_id INTO v_item_id, v_tmp_id2 FROM public.sales_order_items WHERE tenant_id = v_tenant_id AND sales_order_id = v_so_ids[v_i] LIMIT 1;
        IF v_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.pick_list_items WHERE tenant_id = v_tenant_id AND pick_list_id = v_tmp_id) THEN
            INSERT INTO public.pick_list_items (tenant_id, pick_list_id, sales_order_item_id, product_id, requested_qty, picked_qty)
            VALUES (v_tenant_id, v_tmp_id, v_item_id, v_tmp_id2, 6, CASE WHEN v_i >= 3 THEN 6 ELSE 0 END);
        END IF;

        INSERT INTO public.dispatches (
            tenant_id, branch_id, warehouse_id, sales_order_id, pick_list_id, dispatch_number,
            carrier_name, tracking_number, proof_reference, status, dispatched_at, delivered_at, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, v_wh_main, v_so_ids[v_i], v_tmp_id,
            'T-DSP-' || lpad(v_i::text, 4, '0'),
            (ARRAY['BlueDart','Delhivery B2B','Gati Express','Own Fleet','Safexpress','TCI Freight'])[v_i],
            'TRK-2026-' || lpad(v_i::text, 5, '0'),
            CASE WHEN v_i IN (5,6) THEN 'POD-SIGNED-00' || v_i ELSE NULL END,
            (ARRAY['packed','packed','dispatched','in_transit','delivered','delivered'])[v_i],
            CASE WHEN v_i >= 3 THEN now() - ((10 - v_i) || ' days')::interval ELSE NULL END,
            CASE WHEN v_i >= 5 THEN now() - ((6 - v_i) || ' days')::interval ELSE NULL END,
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, dispatch_number) DO NOTHING;
    END LOOP;

    -- 15 Invoices spanning Current, 1-30d, 31-60d, 61-90d, 90+d ageing + AR + Receipts
    FOR v_i IN 1..15 LOOP
        v_line_amt := 42000 + (v_i * 15500);
        v_tax_amt  := round((v_line_amt * 0.18)::numeric, 2);
        v_tot_amt  := v_line_amt + v_tax_amt;
        v_inv_dt   := CURRENT_DATE - ((CASE
            WHEN v_i <= 3 THEN 5
            WHEN v_i <= 6 THEN 42
            WHEN v_i <= 9 THEN 74
            WHEN v_i <= 12 THEN 105
            ELSE 145
        END) || ' days')::interval;
        v_due_dt   := v_inv_dt + interval '30 days';
        v_paid_amt := CASE
            WHEN v_i IN (1, 2, 13) THEN v_tot_amt
            WHEN v_i IN (4, 7, 10) THEN round((v_tot_amt * 0.4)::numeric, 2)
            ELSE 0
        END;
        v_status := CASE
            WHEN v_paid_amt >= v_tot_amt THEN 'paid'
            WHEN v_paid_amt > 0 THEN 'partially_paid'
            WHEN v_due_dt < CURRENT_DATE THEN 'overdue'
            ELSE 'posted'
        END;

        INSERT INTO public.invoices (
            tenant_id, branch_id, customer_id, sales_order_id, invoice_number,
            invoice_date, due_date, currency_code, subtotal_amount, discount_amount,
            tax_amount, total_amount, paid_amount, status, posted_at, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, v_cust_ids[((v_i - 1) % 15) + 1],
            CASE WHEN v_i <= 12 THEN v_so_ids[v_i] ELSE NULL END,
            'T-INV-' || lpad(v_i::text, 4, '0'),
            v_inv_dt, v_due_dt, 'INR', v_line_amt, 0, v_tax_amt, v_tot_amt, v_paid_amt,
            v_status, now() - ((15 - v_i) || ' days')::interval, v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, branch_id, invoice_number) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.invoices WHERE tenant_id = v_tenant_id AND invoice_number = 'T-INV-' || lpad(v_i::text, 4, '0');

        INSERT INTO public.accounts_receivable (
            tenant_id, branch_id, customer_id, invoice_id, invoice_date, due_date,
            currency_code, original_amount, settled_amount, status
        )
        VALUES (
            v_tenant_id, v_br_hq, v_cust_ids[((v_i - 1) % 15) + 1], v_tmp_id,
            v_inv_dt, v_due_dt, 'INR', v_tot_amt, v_paid_amt,
            CASE WHEN v_paid_amt >= v_tot_amt THEN 'settled' WHEN v_paid_amt > 0 THEN 'partially_settled' WHEN v_due_dt < CURRENT_DATE THEN 'overdue' ELSE 'open' END
        )
        ON CONFLICT (tenant_id, invoice_id) DO NOTHING;

        IF v_paid_amt > 0 THEN
            INSERT INTO public.customer_receipts (
                tenant_id, branch_id, customer_id, receipt_number, receipt_date,
                amount, allocated_amount, payment_method, reference_number, status, posted_at, created_by, updated_by
            )
            VALUES (
                v_tenant_id, v_br_hq, v_cust_ids[((v_i - 1) % 15) + 1],
                'T-RCP-' || lpad(v_i::text, 4, '0'), v_inv_dt + interval '10 days',
                v_paid_amt, v_paid_amt, 'bank_transfer', 'UTR-TEST-' || v_i, 'posted', now(), v_user_id, v_user_id
            )
            ON CONFLICT (tenant_id, branch_id, receipt_number) DO NOTHING;

            SELECT id INTO v_tmp_id2 FROM public.customer_receipts WHERE tenant_id = v_tenant_id AND receipt_number = 'T-RCP-' || lpad(v_i::text, 4, '0');
            INSERT INTO public.receipt_allocations (tenant_id, receipt_id, invoice_id, allocated_amount, created_by)
            VALUES (v_tenant_id, v_tmp_id2, v_tmp_id, v_paid_amt, v_user_id)
            ON CONFLICT (tenant_id, receipt_id, invoice_id) DO NOTHING;
        END IF;
    END LOOP;

    -- 3 Sales Returns (restock / quarantine / scrap)
    FOR v_i IN 1..3 LOOP
        INSERT INTO public.sales_returns (
            tenant_id, branch_id, warehouse_id, customer_id, sales_order_id,
            return_number, return_date, reason, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, v_wh_main, v_cust_ids[v_i], v_so_ids[v_i],
            'T-RET-' || lpad(v_i::text, 3, '0'), CURRENT_DATE - (v_i || ' days')::interval,
            (ARRAY['Minor carton damage','Wrong variant dispatched','Transit breakage'])[v_i],
            (ARRAY['submitted','approved','received'])[v_i], v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, return_number) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.sales_returns WHERE tenant_id = v_tenant_id AND return_number = 'T-RET-' || lpad(v_i::text, 3, '0');
        IF NOT EXISTS (SELECT 1 FROM public.sales_return_items WHERE tenant_id = v_tenant_id AND sales_return_id = v_tmp_id) THEN
            INSERT INTO public.sales_return_items (tenant_id, sales_return_id, product_id, quantity, disposition, unit_refund_amount)
            VALUES (v_tenant_id, v_tmp_id, v_prod_ids[v_i], 2, (ARRAY['restock','quarantine','scrap'])[v_i], 1500);
        END IF;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 8. INVENTORY OPS: 4 TRANSFERS, 3 ADJUSTMENTS, 2 PHYSICAL COUNTS
    -- ------------------------------------------------------------------------
    IF v_wh_west <> v_wh_main THEN
        FOR v_i IN 1..4 LOOP
            INSERT INTO public.stock_transfers (
                tenant_id, transfer_number, from_warehouse_id, to_warehouse_id,
                status, transfer_date, notes, created_by, updated_by
            )
            VALUES (
                v_tenant_id, 'T-TR-' || lpad(v_i::text, 3, '0'), v_wh_main, v_wh_west,
                (ARRAY['approved','in_transit','in_transit','received'])[v_i],
                CURRENT_DATE - (v_i * 2 || ' days')::interval,
                'Hub replenishment transfer [FULL_SEED]', v_user_id, v_user_id
            )
            ON CONFLICT (tenant_id, transfer_number) DO NOTHING;

            SELECT id INTO v_tr_id FROM public.stock_transfers WHERE tenant_id = v_tenant_id AND transfer_number = 'T-TR-' || lpad(v_i::text, 3, '0');
            IF NOT EXISTS (SELECT 1 FROM public.stock_transfer_items WHERE tenant_id = v_tenant_id AND transfer_id = v_tr_id) THEN
                INSERT INTO public.stock_transfer_items (tenant_id, transfer_id, product_id, uom_id, requested_qty, dispatched_qty, received_qty, unit_cost)
                VALUES (v_tenant_id, v_tr_id, v_prod_ids[v_i], v_uom_pcs, 10, CASE WHEN v_i >= 2 THEN 10 ELSE 0 END, CASE WHEN v_i = 4 THEN 10 ELSE 0 END, 500);
            END IF;
        END LOOP;
    END IF;

    FOR v_i IN 1..3 LOOP
        INSERT INTO public.stock_adjustments (
            tenant_id, adjustment_number, warehouse_id, reason_code, status,
            adjustment_date, notes, created_by, updated_by
        )
        VALUES (
            v_tenant_id, 'T-ADJ-' || lpad(v_i::text, 3, '0'), v_wh_main,
            (ARRAY['damage','found','count_variance'])[v_i],
            (ARRAY['submitted','submitted','draft'])[v_i],
            CURRENT_DATE - (v_i || ' days')::interval,
            'Pending review adjustment [FULL_SEED]', v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, adjustment_number) DO NOTHING;

        SELECT id INTO v_adj_id FROM public.stock_adjustments WHERE tenant_id = v_tenant_id AND adjustment_number = 'T-ADJ-' || lpad(v_i::text, 3, '0');
        IF NOT EXISTS (SELECT 1 FROM public.stock_adjustment_items WHERE tenant_id = v_tenant_id AND adjustment_id = v_adj_id) THEN
            INSERT INTO public.stock_adjustment_items (tenant_id, adjustment_id, product_id, quantity_delta, unit_cost, line_notes)
            VALUES (v_tenant_id, v_adj_id, v_prod_ids[v_i + 1], (ARRAY[-3, 5, -2])[v_i], 450, 'Seed variance line');
        END IF;
    END LOOP;

    FOR v_i IN 1..2 LOOP
        INSERT INTO public.stock_counts (tenant_id, count_number, warehouse_id, count_date, status, notes, created_by, updated_by)
        VALUES (v_tenant_id, 'T-CNT-' || lpad(v_i::text, 3, '0'), v_wh_main, CURRENT_DATE - (v_i || ' days')::interval, 'submitted', 'Cycle count [FULL_SEED]', v_user_id, v_user_id)
        ON CONFLICT (tenant_id, count_number) DO NOTHING;

        SELECT id INTO v_sc_id FROM public.stock_counts WHERE tenant_id = v_tenant_id AND count_number = 'T-CNT-' || lpad(v_i::text, 3, '0');
        IF NOT EXISTS (SELECT 1 FROM public.stock_count_items WHERE tenant_id = v_tenant_id AND stock_count_id = v_sc_id) THEN
            INSERT INTO public.stock_count_items (tenant_id, stock_count_id, product_id, system_qty, counted_qty, notes)
            VALUES
                (v_tenant_id, v_sc_id, v_prod_ids[v_i],     70, 67, 'Short by 3 units'),
                (v_tenant_id, v_sc_id, v_prod_ids[v_i + 3], 80, 82, 'Found 2 extra units');
        END IF;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 9. PROCUREMENT & AP: 6 PRs, 6 POs, 4 GRNs, 6 SUPPLIER INVOICES + AP
    -- ------------------------------------------------------------------------
    FOR v_i IN 1..6 LOOP
        v_line_amt := 38000 + (v_i * 21000);
        v_tax_amt  := round((v_line_amt * 0.18)::numeric, 2);
        v_tot_amt  := v_line_amt + v_tax_amt;

        INSERT INTO public.purchase_requisitions (
            tenant_id, branch_id, requisition_number, requester_user_id, required_by_date,
            reason, estimated_total, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, 'T-PR-' || lpad(v_i::text, 4, '0'), v_user_id,
            CURRENT_DATE + interval '14 days', 'Low-stock replenishment batch #' || v_i,
            v_tot_amt, (ARRAY['submitted','approved','converted','submitted','approved','draft'])[v_i],
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, branch_id, requisition_number) DO NOTHING;

        INSERT INTO public.purchase_orders (
            tenant_id, branch_id, warehouse_id, vendor_id, po_number, po_date,
            currency_code, subtotal_amount, tax_amount, total_amount, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, v_wh_main, v_vend_ids[((v_i - 1) % 10) + 1],
            'T-PO-' || lpad(v_i::text, 4, '0'), CURRENT_DATE - ((20 - v_i * 2) || ' days')::interval,
            'INR', v_line_amt, v_tax_amt, v_tot_amt,
            (ARRAY['approved','partially_received','received','received','submitted','approved'])[v_i],
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, branch_id, po_number) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.purchase_orders WHERE tenant_id = v_tenant_id AND po_number = 'T-PO-' || lpad(v_i::text, 4, '0');
        v_po_ids := array_append(v_po_ids, v_tmp_id);

        IF NOT EXISTS (SELECT 1 FROM public.purchase_order_items WHERE tenant_id = v_tenant_id AND purchase_order_id = v_tmp_id) THEN
            INSERT INTO public.purchase_order_items (
                tenant_id, purchase_order_id, line_no, product_id, uom_id, ordered_qty, received_qty, unit_price, tax_amount, line_total
            )
            VALUES (v_tenant_id, v_tmp_id, 1, v_prod_ids[v_i * 2], v_uom_pcs, 25, CASE WHEN v_i <= 4 THEN 25 ELSE 0 END, round((v_line_amt / 25)::numeric, 2), v_tax_amt, v_tot_amt);
        END IF;

        IF v_i <= 4 THEN
            INSERT INTO public.goods_receipts (
                tenant_id, branch_id, warehouse_id, vendor_id, purchase_order_id, grn_number, status, received_at, created_by, updated_by
            )
            VALUES (
                v_tenant_id, v_br_hq, v_wh_main, v_vend_ids[((v_i - 1) % 10) + 1], v_tmp_id,
                'T-GRN-' || lpad(v_i::text, 4, '0'), 'posted', now() - ((10 - v_i) || ' days')::interval, v_user_id, v_user_id
            )
            ON CONFLICT (tenant_id, grn_number) DO NOTHING;

            SELECT id INTO v_tmp_id3 FROM public.goods_receipts
            WHERE tenant_id = v_tenant_id AND grn_number = 'T-GRN-' || lpad(v_i::text, 4, '0');
            SELECT id, product_id, uom_id, received_qty, unit_price
            INTO v_item_id, v_grn_prod, v_grn_uom, v_qty, v_unit_cost
            FROM public.purchase_order_items
            WHERE tenant_id = v_tenant_id AND purchase_order_id = v_tmp_id
            LIMIT 1;
            IF v_tmp_id3 IS NOT NULL AND v_item_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.goods_receipt_items WHERE tenant_id = v_tenant_id AND goods_receipt_id = v_tmp_id3
            ) THEN
                INSERT INTO public.goods_receipt_items (
                    tenant_id, goods_receipt_id, purchase_order_item_id, product_id, uom_id,
                    received_qty, accepted_qty, rejected_qty, unit_cost
                )
                VALUES (
                    v_tenant_id, v_tmp_id3, v_item_id, v_grn_prod, v_grn_uom,
                    GREATEST(v_qty, 1), GREATEST(v_qty, 1), 0, COALESCE(v_unit_cost, 0)
                );
            END IF;
        END IF;

        v_inv_dt := CURRENT_DATE - ((v_i * 22) || ' days')::interval;
        v_due_dt := v_inv_dt + interval '30 days';
        INSERT INTO public.supplier_invoices (
            tenant_id, branch_id, vendor_id, purchase_order_id, internal_number, supplier_invoice_number,
            invoice_date, due_date, subtotal_amount, tax_amount, total_amount, match_status, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, v_vend_ids[((v_i - 1) % 10) + 1], v_tmp_id,
            'T-BILL-' || lpad(v_i::text, 4, '0'), 'SUP-2026-' || lpad(v_i::text, 4, '0'),
            v_inv_dt, v_due_dt, v_line_amt, v_tax_amt, v_tot_amt + CASE WHEN v_i = 5 THEN 4500 ELSE 0 END,
            CASE WHEN v_i = 5 THEN 'variance_flagged' ELSE 'matched' END,
            CASE WHEN v_i = 5 THEN 'disputed' WHEN v_i <= 2 THEN 'posted' ELSE 'submitted' END,
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, vendor_id, supplier_invoice_number) DO NOTHING;

        SELECT id INTO v_tmp_id2 FROM public.supplier_invoices WHERE tenant_id = v_tenant_id AND internal_number = 'T-BILL-' || lpad(v_i::text, 4, '0');
        IF v_tmp_id2 IS NOT NULL THEN
            INSERT INTO public.accounts_payable (
                tenant_id, branch_id, vendor_id, supplier_invoice_id, invoice_date, due_date,
                currency_code, original_amount, settled_amount, status
            )
            VALUES (
                v_tenant_id, v_br_hq, v_vend_ids[((v_i - 1) % 10) + 1], v_tmp_id2,
                v_inv_dt, v_due_dt, 'INR', v_tot_amt + CASE WHEN v_i = 5 THEN 4500 ELSE 0 END, 0,
                CASE WHEN v_due_dt < CURRENT_DATE THEN 'overdue' ELSE 'open' END
            )
            ON CONFLICT (tenant_id, supplier_invoice_id) DO NOTHING;
        END IF;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 10. FINANCE: POSTED BALANCED JOURNALS (TRIAL BALANCE & P&L) + EXPENSES
    -- ------------------------------------------------------------------------
    FOR v_i IN 1..6 LOOP
        IF NOT EXISTS (SELECT 1 FROM public.journal_entries WHERE tenant_id = v_tenant_id AND journal_number = 'T-JE-' || lpad(v_i::text, 4, '0')) THEN
            v_line_amt := (ARRAY[480000, 290000, 350000, 85000, 62000, 410000])[v_i];
            INSERT INTO public.journal_entries (
                tenant_id, branch_id, period_id, journal_number, posting_date, entry_kind,
                source_type, currency_code, description, total_debit, total_credit,
                status, posted_by, posted_at, created_by, updated_by
            )
            VALUES (
                v_tenant_id, v_br_hq, v_period_id, 'T-JE-' || lpad(v_i::text, 4, '0'),
                v_post_date, 'original', 'manual', 'INR',
                (ARRAY['B2B Trading Revenue Batch','Cost of Goods Dispatched','Monthly Payroll Accrual','Warehouse Rent & Power','Freight & Packaging Ops','Customer Bank Receipts'])[v_i],
                v_line_amt, v_line_amt, 'draft', NULL, NULL, v_user_id, v_user_id
            )
            RETURNING id INTO v_je_id;

            INSERT INTO public.journal_lines (tenant_id, journal_entry_id, line_no, account_id, description, debit, credit)
            VALUES
                (v_tenant_id, v_je_id, 1,
                 (ARRAY[v_acc_ar, v_acc_cogs, v_acc_sal_exp, v_acc_ops_exp, v_acc_ops_exp, v_acc_cash])[v_i],
                 'Debit leg', v_line_amt, 0),
                (v_tenant_id, v_je_id, 2,
                 (ARRAY[v_acc_rev, v_acc_inv, v_acc_sal_pay, v_acc_cash, v_acc_ap, v_acc_ar])[v_i],
                 'Credit leg', 0, v_line_amt);

            UPDATE public.journal_entries
               SET status = 'posted', posted_by = v_user_id, posted_at = now()
             WHERE id = v_je_id;
        END IF;
    END LOOP;

    FOR v_i IN 1..6 LOOP
        INSERT INTO public.expenses (
            tenant_id, branch_id, account_id, expense_number, expense_date, category,
            description, amount, tax_amount, total_amount, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_br_hq, v_acc_ops_exp, 'T-EXP-' || lpad(v_i::text, 4, '0'),
            CURRENT_DATE - (v_i * 4 || ' days')::interval,
            (ARRAY['Logistics','Rent','Utilities','Software','Travel','Maintenance'])[v_i],
            (ARRAY['Warehouse freight','Office rent','Power and utilities','ERP subscription','Sales travel','Equipment maintenance'])[v_i],
            12000 + (v_i * 6500), 0, 12000 + (v_i * 6500),
            (ARRAY['approved','approved','submitted','draft','approved','submitted'])[v_i],
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, expense_number) DO NOTHING;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 11. HR: 28 EMPLOYEES (2 EXITED, 1 PROBATION), COMP, ATTENDANCE (200+ ROWS),
    --     12 LEAVES, RECRUITMENT (6 JOBS, 18 CANDIDATES), 8 EXPENSE CLAIMS
    -- ------------------------------------------------------------------------
    FOR v_i IN 1..28 LOOP
        INSERT INTO public.employees (
            tenant_id, branch_id, department_id, employee_code, first_name, last_name,
            work_email, designation, joining_date, employment_type, status, created_by, updated_by
        )
        VALUES (
            v_tenant_id,
            CASE WHEN v_i % 4 = 0 THEN v_br_west ELSE v_br_hq END,
            v_dept_ids[((v_i - 1) % array_length(v_dept_ids, 1)) + 1],
            'T-EMP-' || lpad(v_i::text, 3, '0'),
            (ARRAY['Aarav','Diya','Rohan','Sneha','Vikram','Meera','Kabir','Ananya','Siddharth','Priya','Arjun','Nisha','Karan','Kavya','Nikhil','Ritu','Varun','Pooja','Manish','Swati','Deepak','Shruti','Rajesh','Neha','Amit','Tanvi','Suresh','Divya'])[v_i],
            (ARRAY['Sharma','Verma','Patel','Nair','Iyer','Reddy','Kapoor','Gupta','Menon','Joshi','Rao','Mehta','Bhat','Desai','Kulkarni','Sinha','Chauhan','Malhotra','Pillai','Agarwal','Sethi','Banerjee','Das','Kaur','Tiwari','Saxena','Mishra','Ghosh'])[v_i],
            'emp' || v_i || '@synthetic-gnanova.example',
            (ARRAY['Sales Executive','Warehouse Associate','Procurement Analyst','Accountant','HR Coordinator','Marketing Specialist'])[((v_i - 1) % 6) + 1],
            CURRENT_DATE - ((120 + v_i * 25) || ' days')::interval,
            CASE WHEN v_i = 25 THEN 'intern' WHEN v_i = 26 THEN 'contract' ELSE 'full_time' END,
            CASE WHEN v_i IN (27, 28) THEN 'exited' WHEN v_i = 24 THEN 'probation' ELSE 'active' END,
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, employee_code) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.employees WHERE tenant_id = v_tenant_id AND employee_code = 'T-EMP-' || lpad(v_i::text, 3, '0');
        v_emp_ids := array_append(v_emp_ids, v_tmp_id);

        INSERT INTO public.leave_balances (
            tenant_id, employee_id, leave_type_id, period_year, opening_days, accrued_days, used_days, pending_days
        )
        VALUES
            (v_tenant_id, v_tmp_id, v_lt_cl, EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT, 12, 0, CASE WHEN v_i % 5 = 0 THEN 2 ELSE 0 END, 0),
            (v_tenant_id, v_tmp_id, v_lt_sl, EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT, 10, 0, CASE WHEN v_i % 7 = 0 THEN 1 ELSE 0 END, 0),
            (v_tenant_id, v_tmp_id, v_lt_el, EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT, 18, 0, 0, CASE WHEN v_i % 4 = 0 THEN 2 ELSE 0 END)
        ON CONFLICT (tenant_id, employee_id, leave_type_id, period_year) DO NOTHING;

        IF NOT EXISTS (SELECT 1 FROM public.employee_compensation WHERE tenant_id = v_tenant_id AND employee_id = v_tmp_id) THEN
            INSERT INTO public.employee_compensation (
                tenant_id, employee_id, effective_from, currency_code,
                base_salary_monthly, annual_ctc, components, bank_masked_ref, created_by, updated_by
            )
            VALUES (
                v_tenant_id, v_tmp_id, CURRENT_DATE - interval '180 days', 'INR',
                38000 + (v_i * 3500), (38000 + (v_i * 3500)) * 12,
                jsonb_build_object('hra', round((38000 + v_i * 3500) * 0.4), 'special_allowance', 8000, 'pf_deduction', 1800),
                'XXXX-XXXX-' || lpad((1000 + v_i)::text, 4, '0'),
                v_user_id, v_user_id
            );
        END IF;

        -- 9 recent days of attendance (~216 rows; skip last 3 active employees today to show MISSING ATTENDANCE)
        IF v_i <= 26 THEN
            FOR v_j IN 0..8 LOOP
                IF v_j = 0 AND v_i IN (21, 22, 23) THEN
                    CONTINUE; -- deliberately missing attendance today
                END IF;
                INSERT INTO public.attendance (tenant_id, employee_id, attendance_date, status, source, created_by, updated_by)
                VALUES (
                    v_tenant_id, v_tmp_id, CURRENT_DATE - (v_j || ' days')::interval,
                    CASE
                        WHEN v_i IN (3, 7, 11) AND v_j IN (1, 3, 5) THEN 'late'
                        WHEN v_i % 6 = 2 AND v_j IN (2, 4) THEN 'absent'
                        WHEN v_i IN (4, 9) AND v_j = 0 THEN 'leave'
                        ELSE 'present'
                    END,
                    'csv_import', v_user_id, v_user_id
                )
                ON CONFLICT (tenant_id, employee_id, attendance_date) DO NOTHING;
            END LOOP;
        END IF;
    END LOOP;

    -- 12 Leave Requests
    SELECT count(*) INTO v_cnt FROM public.leave_requests WHERE tenant_id = v_tenant_id AND reason LIKE '%[FULL_SEED]%';
    IF v_cnt = 0 THEN
        FOR v_i IN 1..12 LOOP
            INSERT INTO public.leave_requests (
                tenant_id, employee_id, leave_type_id, start_date, end_date, days_count,
                reason, status, created_by, updated_by
            )
            VALUES (
                v_tenant_id, v_emp_ids[v_i],
                (ARRAY[v_lt_cl, v_lt_sl, v_lt_el])[((v_i - 1) % 3) + 1],
                CURRENT_DATE + ((v_i - 3) || ' days')::interval,
                CURRENT_DATE + ((v_i - 2) || ' days')::interval,
                2, (ARRAY['Family function','Medical appointment','Personal work','Festival travel'])[((v_i - 1) % 4) + 1] || ' [FULL_SEED]',
                (ARRAY['submitted','submitted','approved','rejected'])[((v_i - 1) % 4) + 1],
                v_user_id, v_user_id
            );
        END LOOP;
    END IF;

    -- 6 Job Openings, 18 Candidates, 18 Applications, 8 Interviews
    FOR v_i IN 1..6 LOOP
        INSERT INTO public.job_openings (tenant_id, branch_id, department_id, code, title, openings_count, status, opened_at, created_by, updated_by)
        VALUES (
            v_tenant_id, v_br_hq, v_dept_ids[((v_i - 1) % array_length(v_dept_ids, 1)) + 1],
            'T-JOB-' || lpad(v_i::text, 3, '0'),
            (ARRAY['Regional Sales Manager','Warehouse Supervisor','Senior Buyer','Finance Executive','HRBP','Digital Marketing Lead'])[v_i],
            CASE WHEN v_i <= 2 THEN 2 ELSE 1 END, 'open',
            CURRENT_DATE - ((12 + v_i * 7) || ' days')::interval, v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, code) DO NOTHING;

        SELECT id INTO v_tmp_id FROM public.job_openings WHERE tenant_id = v_tenant_id AND code = 'T-JOB-' || lpad(v_i::text, 3, '0');
        v_job_ids := array_append(v_job_ids, v_tmp_id);
    END LOOP;

    SELECT count(*) INTO v_cnt FROM public.candidates WHERE tenant_id = v_tenant_id AND email LIKE '%@synthetic-candidate.example';
    IF v_cnt = 0 THEN
        FOR v_i IN 1..18 LOOP
            INSERT INTO public.candidates (tenant_id, full_name, email, phone, source, created_by)
            VALUES (
                v_tenant_id, 'Candidate ' || v_i, 'cand' || v_i || '@synthetic-candidate.example',
                '+91-96000' || lpad(v_i::text, 5, '0'),
                (ARRAY['LinkedIn','Naukri','Referral','Careers Page'])[((v_i - 1) % 4) + 1],
                v_user_id
            )
            RETURNING id INTO v_tmp_id;

            INSERT INTO public.job_applications (tenant_id, job_opening_id, candidate_id, stage, offer_status, created_by, updated_by)
            VALUES (
                v_tenant_id, v_job_ids[((v_i - 1) % 6) + 1], v_tmp_id,
                (ARRAY['applied','screening','interview','offer','hired','rejected'])[((v_i - 1) % 6) + 1],
                CASE WHEN ((v_i - 1) % 6) + 1 = 4 THEN 'extended' WHEN ((v_i - 1) % 6) + 1 = 5 THEN 'accepted' ELSE NULL END,
                v_user_id, v_user_id
            )
            RETURNING id INTO v_tmp_id2;

            IF v_i <= 8 THEN
                INSERT INTO public.interviews (tenant_id, job_application_id, round_name, interviewer_id, scheduled_at, recommendation, feedback, status, created_by)
                VALUES (
                    v_tenant_id, v_tmp_id2, 'Round 1 Technical', v_emp_ids[((v_i - 1) % 6) + 1],
                    now() + ((v_i - 4) || ' days')::interval,
                    CASE WHEN v_i <= 4 THEN 'hire' ELSE NULL END,
                    CASE WHEN v_i <= 4 THEN 'Strong domain fundamentals.' ELSE NULL END,
                    CASE WHEN v_i <= 4 THEN 'completed' ELSE 'scheduled' END, v_user_id
                );
            END IF;
        END LOOP;
    END IF;

    -- 8 Employee Expense Claims
    FOR v_i IN 1..8 LOOP
        INSERT INTO public.employee_expenses (
            tenant_id, employee_id, claim_number, expense_date, category, description,
            amount, status, finance_handover_status, created_by, updated_by
        )
        VALUES (
            v_tenant_id, v_emp_ids[v_i], 'T-CLM-' || lpad(v_i::text, 4, '0'),
            CURRENT_DATE - (v_i * 2 || ' days')::interval,
            (ARRAY['Travel','Client Meal','Fuel','Courier','Lodging','Supplies'])[((v_i - 1) % 6) + 1],
            'Field expense claim #' || v_i,
            1800 + (v_i * 1250),
            (ARRAY['submitted','submitted','approved','approved','rejected','submitted','approved','submitted'])[v_i],
            (ARRAY['not_started','not_started','pending','pending','not_started','not_started','handed_over','not_started'])[v_i],
            v_user_id, v_user_id
        )
        ON CONFLICT (tenant_id, claim_number) DO NOTHING;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 12. SAMPLE HR POLICY DOCUMENTS, SIMULATED INTEGRATIONS & AI AGENTS
    -- ------------------------------------------------------------------------
    IF NOT EXISTS (SELECT 1 FROM public.documents WHERE tenant_id = v_tenant_id AND title IN ('Employee Handbook 2026', 'Employee Handbook 2026 (Synthetic)')) THEN
        INSERT INTO public.documents (tenant_id, bucket_name, title, document_type, classification, owner_user_id, created_by, updated_by)
        VALUES
            (v_tenant_id, 'employee-documents', 'Employee Handbook 2026', 'hr_handbook',    'restricted_hr', v_user_id, v_user_id, v_user_id),
            (v_tenant_id, 'employee-documents', 'Leave & Attendance Policy', 'leave_policy', 'restricted_hr', v_user_id, v_user_id, v_user_id),
            (v_tenant_id, 'employee-documents', 'Travel & Expense Policy',   'expense_policy','restricted_hr', v_user_id, v_user_id, v_user_id);
    END IF;

    -- 4 Sandbox/Simulated Integrations + Events
    INSERT INTO public.integrations (tenant_id, provider, name, mode, status, created_by, updated_by)
    VALUES
        (v_tenant_id, 'n8n',       'n8n Outbox Webhook Adapter', 'simulated', 'active', v_user_id, v_user_id),
        (v_tenant_id, 'tally',     'TallyPrime XML Adapter',     'simulated', 'active', v_user_id, v_user_id),
        (v_tenant_id, 'hubspot',   'HubSpot CRM',                'simulated', 'active', v_user_id, v_user_id),
        (v_tenant_id, 'darwinbox', 'Darwinbox HRMS',             'simulated', 'active', v_user_id, v_user_id)
    ON CONFLICT (tenant_id, provider, name) DO NOTHING;

    SELECT id INTO v_tmp_id FROM public.integrations WHERE tenant_id = v_tenant_id AND provider = 'n8n' LIMIT 1;
    IF v_tmp_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.integration_events WHERE tenant_id = v_tenant_id AND event_type = 'seed.n8n.hr_leave_notify.v1') THEN
        INSERT INTO public.integration_events (tenant_id, integration_id, direction, event_type, payload_summary, status, attempts, started_at, finished_at)
        VALUES
            (v_tenant_id, v_tmp_id, 'outbound', 'seed.n8n.hr_leave_notify.v1', '{"simulated":true,"note":"Demo leave alert"}', 'succeeded', 1, now() - interval '2 hours', now() - interval '2 hours'),
            (v_tenant_id, v_tmp_id, 'outbound', 'seed.n8n.sales_followup.v1',  '{"simulated":true,"note":"Demo sales draft"}', 'succeeded', 1, now() - interval '1 hour',  now() - interval '1 hour');
    END IF;

    -- Ensure core AI agents & active policies exist (capped at L2, keyed by agent_key;
    -- Collections runs under the finance DB domain, so domain alone is not unique)
    FOR v_i IN 1..8 LOOP
        IF NOT EXISTS (
            SELECT 1 FROM public.ai_agents
            WHERE tenant_id = v_tenant_id
              AND agent_key = (ARRAY['business_orchestrator','sales_agent','hr_assistant','cfo_agent','procurement_agent','inventory_agent','collections_agent','document_agent'])[v_i]
        ) THEN
            INSERT INTO public.ai_agents (tenant_id, agent_key, name, agent_domain, description, is_enabled, status, created_by, updated_by)
            VALUES (
                v_tenant_id,
                (ARRAY['business_orchestrator','sales_agent','hr_assistant','cfo_agent','procurement_agent','inventory_agent','collections_agent','document_agent'])[v_i],
                (ARRAY['Business Orchestrator','Sales Agent','HR Assistant','CFO Agent','Procurement Agent','Inventory Agent','Collections Agent','Document Agent'])[v_i],
                (ARRAY['orchestrator','sales','hr','finance','procurement','inventory','finance','documents'])[v_i],
                (ARRAY['Cross-department executive planner & router','Pipeline, overdue follow-ups, quote drafts, customer intelligence.','Attendance, leave, payroll variance, and cited policy Q&A.','Cash position, payables/receivables pressure, expenses, and posted-journal profit summary.','Open requisitions, purchase orders, vendor concentration, and supplier-invoice match exceptions.','Available stock, low-stock replenishment, stock movements, slow-moving ageing, counts and adjustments.','Ageing-bucketed overdue receivables worklist and payment-reminder drafts for human review.','Document register, classification, versions, and missing-file exceptions. OCR text extraction is not enabled.'])[v_i],
                true, 'active', v_user_id, v_user_id
            )
            ON CONFLICT (tenant_id, agent_key) DO NOTHING;
        END IF;

        SELECT id INTO v_tmp_id FROM public.ai_agents WHERE tenant_id = v_tenant_id AND agent_key = (ARRAY['business_orchestrator','sales_agent','hr_assistant','cfo_agent','procurement_agent','inventory_agent','collections_agent','document_agent'])[v_i] ORDER BY created_at ASC LIMIT 1;
        IF v_tmp_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.agent_policies WHERE tenant_id = v_tenant_id AND agent_id = v_tmp_id AND is_active = true) THEN
            INSERT INTO public.agent_policies (tenant_id, agent_id, policy_version, max_autonomy_level, kill_switch_enabled, is_active, created_by, updated_by)
            VALUES (v_tenant_id, v_tmp_id, 1, 'L2', false, true, v_user_id, v_user_id);
        END IF;
    END LOOP;

    RAISE NOTICE 'FULL TEST DATA SEED COMPLETE!';
END $$;

COMMIT;
