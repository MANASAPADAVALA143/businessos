-- ============================================================================
-- GNANOVA — apply only this script on an existing Supabase project.
-- Do NOT re-run database/RLS_POLICIES.sql on a live database.
-- That file creates policies that already exist and fails with:
--   ERROR: 42710: policy "tenants_select" for table "tenants" already exists
--
-- This script is safe to run more than once.
-- It exposes the stock ledger function through the public schema so the API
-- can post goods receipts, adjustments, transfers, and dispatches.
-- ============================================================================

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

-- Confirm the wrapper is visible to the Data API.
SELECT p.proname, n.nspname
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'post_stock_movement';
