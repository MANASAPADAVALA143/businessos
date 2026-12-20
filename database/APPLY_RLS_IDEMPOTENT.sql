-- ============================================================================
-- GNANOVA — Idempotent RLS reset helper
--
-- Use this on a STAGING database before re-applying RLS_POLICIES.sql.
-- Do NOT run this on the live project unless you will immediately re-apply
-- RLS_POLICIES.sql in the same session. Dropping policies without recreating
-- them leaves tables locked (RLS enabled, no policies = deny all).
--
-- After this script succeeds, run RLS_POLICIES.sql. Standard tenant policies
-- already DROP IF EXISTS; named policies in RLS_POLICIES.sql do not.
-- ============================================================================

DO $$
DECLARE
    rec RECORD;
BEGIN
    FOR rec IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
           OR (schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'st_%')
    LOOP
        EXECUTE format(
            'DROP POLICY IF EXISTS %I ON %I.%I',
            rec.policyname,
            rec.schemaname,
            rec.tablename
        );
    END LOOP;
END
$$;
