-- ============================================================================
-- GNANOVA — Phase improvements (safe to run on the live project)
-- Does NOT recreate existing RLS policies.
-- Run this in the Supabase SQL editor after deploying the matching API.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.demo_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name       TEXT NOT NULL,
    work_email      TEXT NOT NULL,
    company_name    TEXT NOT NULL,
    industry        TEXT NOT NULL DEFAULT 'Trading & Distribution',
    notes           TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'received'
                    CHECK (status IN ('received', 'contacted', 'closed')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_demo_requests_created
    ON public.demo_requests (created_at DESC);

ALTER TABLE public.demo_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.demo_requests FROM anon, authenticated;
GRANT ALL ON TABLE public.demo_requests TO service_role;

COMMENT ON TABLE public.demo_requests IS
    'Public website demo inquiries. Inserted only by the API service role. No anon/authenticated access.';
