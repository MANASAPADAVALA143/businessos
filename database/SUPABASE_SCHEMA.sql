-- ============================================================================
-- GNANOVA Agentic Business OS — Production PostgreSQL / Supabase Schema
-- File: SUPABASE_SCHEMA.sql
-- Version: 1.0.0
-- Target: PostgreSQL 15+ (Supabase)
-- Costing Method: Weighted Average (stock_movements ledger + stock_balances)
-- Recruitment Model: Normalized (job_openings, candidates, job_applications, interviews)
--
-- EXECUTION ORDER:
--   1. SUPABASE_SCHEMA.sql      (this file — extensions, helpers, tables, constraints, triggers, RPCs)
--   2. DATABASE_INDEXES.sql     (secondary, composite, partial & GIN/trigram indexes)
--   3. RLS_POLICIES.sql         (auth/RBAC helper functions, RLS policies, private storage buckets)
--   4. DATABASE_SEED.sql        (global permissions + synthetic demo Trading & Distribution seed)
--
-- IMPORTANT:
--   * Do NOT run directly against production without staging rehearsal & approval.
--   * In production, split this file into the 8 phase migrations documented in DATABASE_MIGRATIONS.md.
--   * Every tenant-owned table enforces UUID PK, tenant_id NOT NULL, TIMESTAMPTZ audit columns,
--     and composite FOREIGN KEY (tenant_id, parent_id) REFERENCES parent(tenant_id, id).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. EXTENSIONS & SCHEMAS
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SCHEMA IF NOT EXISTS app;

COMMENT ON SCHEMA app IS
    'Internal schema for Gnanova security, RLS, trigger, and transactional helper functions.';

-- ----------------------------------------------------------------------------
-- 0.1 COMMON UTILITY TRIGGER FUNCTIONS
-- ----------------------------------------------------------------------------

-- Safe UUID validator for storage path parsing and polymorphic references
CREATE OR REPLACE FUNCTION app.try_cast_uuid(p_text TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
SET search_path = app, pg_temp
AS $$
BEGIN
    IF p_text IS NULL OR p_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN NULL;
    END IF;
    RETURN p_text::UUID;
END;
$$;

-- Automatically update updated_at on row modification
CREATE OR REPLACE FUNCTION app.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = app, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

-- Automatically update updated_at and bump optimistic concurrency version
CREATE OR REPLACE FUNCTION app.touch_row_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = app, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    NEW.version := OLD.version + 1;
    RETURN NEW;
END;
$$;

-- Strictly prevent UPDATE or DELETE on append-only ledgers (audit, stock, approval history)
CREATE OR REPLACE FUNCTION app.prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = app, pg_temp
AS $$
BEGIN
    RAISE EXCEPTION 'Table %.% is append-only: % operations are prohibited.',
        TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

-- Enforce immutability once a document header reaches a locked/posted state
CREATE OR REPLACE FUNCTION app.prevent_posted_header_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = app, pg_temp
AS $$
BEGIN
    IF OLD.status IN ('posted', 'reversed', 'completed', 'dispatched', 'received', 'closed') THEN
        RAISE EXCEPTION 'Cannot delete %.% row % while status is %.',
            TG_TABLE_SCHEMA, TG_TABLE_NAME, OLD.id, OLD.status
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
END;
$$;

-- ============================================================================
-- PHASE 1: SAAS FOUNDATION, IDENTITY, RBAC, AUDIT & IDEMPOTENCY (15 tables)
-- ============================================================================

-- 1. tenants (root entity; id IS the tenant_id)
CREATE TABLE public.tenants (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug                TEXT NOT NULL,
    legal_name          TEXT NOT NULL,
    display_name        TEXT NOT NULL,
    tax_registration_no TEXT,
    industry_pack       TEXT NOT NULL DEFAULT 'trading_distribution',
    base_currency       CHAR(3) NOT NULL DEFAULT 'INR',
    timezone            TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    fiscal_year_start_month SMALLINT NOT NULL DEFAULT 4 CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
    contact_email       TEXT,
    contact_phone       TEXT,
    registered_address  JSONB NOT NULL DEFAULT '{}'::jsonb,
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('trial', 'active', 'suspended', 'archived')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_tenants_slug UNIQUE (slug),
    CONSTRAINT chk_tenants_currency_iso CHECK (base_currency ~ '^[A-Z]{3}$')
);

CREATE TRIGGER trg_tenants_version
    BEFORE UPDATE ON public.tenants
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 2. tenant_settings
CREATE TABLE public.tenant_settings (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    inventory_costing_method    TEXT NOT NULL DEFAULT 'weighted_average'
                                CHECK (inventory_costing_method IN ('weighted_average', 'fifo')),
    allow_negative_stock        BOOLEAN NOT NULL DEFAULT false,
    allow_partial_fulfilment    BOOLEAN NOT NULL DEFAULT true,
    allow_backorders            BOOLEAN NOT NULL DEFAULT false,
    discount_approval_threshold NUMERIC(9, 4) NOT NULL DEFAULT 10.0000
                                CHECK (discount_approval_threshold BETWEEN 0 AND 100),
    po_approval_threshold       NUMERIC(19, 4) NOT NULL DEFAULT 50000.0000
                                CHECK (po_approval_threshold >= 0),
    require_maker_checker       BOOLEAN NOT NULL DEFAULT true,
    ai_max_autonomy_level       TEXT NOT NULL DEFAULT 'L2'
                                CHECK (ai_max_autonomy_level IN ('L0', 'L1', 'L2', 'L3')),
    default_payment_terms_days  INTEGER NOT NULL DEFAULT 30 CHECK (default_payment_terms_days >= 0),
    duplicate_lead_match_fields TEXT[] NOT NULL DEFAULT ARRAY['email', 'phone'],
    date_format                 TEXT NOT NULL DEFAULT 'DD-MM-YYYY',
    extra_config                JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by                  UUID REFERENCES auth.users(id),
    updated_by                  UUID REFERENCES auth.users(id),
    version                     INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_tenant_settings_tenant UNIQUE (tenant_id),
    CONSTRAINT uq_tenant_settings_tenant_id UNIQUE (tenant_id, id)
);

CREATE TRIGGER trg_tenant_settings_version
    BEFORE UPDATE ON public.tenant_settings
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 3. branches
CREATE TABLE public.branches (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    code        TEXT NOT NULL,
    name        TEXT NOT NULL,
    is_headquarters BOOLEAN NOT NULL DEFAULT false,
    tax_id      TEXT,
    phone       TEXT,
    email       TEXT,
    address     JSONB NOT NULL DEFAULT '{}'::jsonb,
    timezone    TEXT,
    status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID REFERENCES auth.users(id),
    updated_by  UUID REFERENCES auth.users(id),
    version     INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_branches_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_branches_tenant_code UNIQUE (tenant_id, code)
);

CREATE TRIGGER trg_branches_version
    BEFORE UPDATE ON public.branches
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 4. locations (physical/operational sites under a branch)
CREATE TABLE public.locations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id       UUID NOT NULL,
    code            TEXT NOT NULL,
    name            TEXT NOT NULL,
    location_type   TEXT NOT NULL DEFAULT 'office'
                    CHECK (location_type IN ('office', 'warehouse', 'retail', 'yard', 'remote', 'other')),
    address         JSONB NOT NULL DEFAULT '{}'::jsonb,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_locations_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_locations_tenant_code UNIQUE (tenant_id, code),
    CONSTRAINT fk_locations_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_locations_updated_at
    BEFORE UPDATE ON public.locations
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 5. departments (head_employee_id FK attached in Phase 7 after employees table exists)
CREATE TABLE public.departments (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id        UUID,
    parent_id        UUID,
    code             TEXT NOT NULL,
    name             TEXT NOT NULL,
    head_employee_id UUID,
    status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by       UUID REFERENCES auth.users(id),
    updated_by       UUID REFERENCES auth.users(id),
    CONSTRAINT uq_departments_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_departments_tenant_code UNIQUE (tenant_id, code),
    CONSTRAINT fk_departments_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_departments_parent FOREIGN KEY (tenant_id, parent_id)
        REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_departments_not_self_parent CHECK (parent_id IS DISTINCT FROM id)
);

CREATE TRIGGER trg_departments_updated_at
    BEFORE UPDATE ON public.departments
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 6. user_profiles (global identity mirror of auth.users — no credentials stored)
CREATE TABLE public.user_profiles (
    id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name       TEXT NOT NULL,
    display_name    TEXT,
    email           TEXT NOT NULL,
    phone           TEXT,
    avatar_path     TEXT,
    locale          TEXT NOT NULL DEFAULT 'en-IN',
    timezone        TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    is_active       BOOLEAN NOT NULL DEFAULT true,
    last_seen_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_user_profiles_updated_at
    BEFORE UPDATE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- Auto-provision user_profiles when a user signs up via Supabase Auth
CREATE OR REPLACE FUNCTION app.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
    INSERT INTO public.user_profiles (id, full_name, email)
    VALUES (
        NEW.id,
        COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), split_part(NEW.email, '@', 1)),
        NEW.email
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

-- Note: Attach on auth.users inside Supabase SQL editor / privileged migration:
-- CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
--     FOR EACH ROW EXECUTE FUNCTION app.handle_new_auth_user();

-- 7. permissions (global platform permission catalog)
CREATE TABLE public.permissions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key         TEXT NOT NULL,
    module      TEXT NOT NULL,
    description TEXT NOT NULL,
    is_sensitive BOOLEAN NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_permissions_key UNIQUE (key)
);

CREATE TRIGGER trg_permissions_updated_at
    BEFORE UPDATE ON public.permissions
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 8. roles
CREATE TABLE public.roles (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    code        TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT,
    is_system   BOOLEAN NOT NULL DEFAULT false,
    status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID REFERENCES auth.users(id),
    updated_by  UUID REFERENCES auth.users(id),
    CONSTRAINT uq_roles_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_roles_tenant_code UNIQUE (tenant_id, code)
);

CREATE TRIGGER trg_roles_updated_at
    BEFORE UPDATE ON public.roles
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 9. role_permissions
CREATE TABLE public.role_permissions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    role_id         UUID NOT NULL,
    permission_id   UUID NOT NULL REFERENCES public.permissions(id) ON DELETE RESTRICT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_role_permissions_pair UNIQUE (tenant_id, role_id, permission_id),
    CONSTRAINT fk_role_permissions_role FOREIGN KEY (tenant_id, role_id)
        REFERENCES public.roles(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_role_permissions_updated_at
    BEFORE UPDATE ON public.role_permissions
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 10. memberships (authoritative user <-> tenant link)
CREATE TABLE public.memberships (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    user_id           UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    default_branch_id UUID,
    all_branches      BOOLEAN NOT NULL DEFAULT false,
    is_owner          BOOLEAN NOT NULL DEFAULT false,
    status            TEXT NOT NULL DEFAULT 'active'
                      CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
    joined_at         TIMESTAMPTZ,
    revoked_at        TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by        UUID REFERENCES auth.users(id),
    updated_by        UUID REFERENCES auth.users(id),
    version           INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_memberships_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_memberships_tenant_user UNIQUE (tenant_id, user_id),
    CONSTRAINT fk_memberships_default_branch FOREIGN KEY (tenant_id, default_branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_memberships_version
    BEFORE UPDATE ON public.memberships
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 11. membership_roles (multi-role support per membership)
CREATE TABLE public.membership_roles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    membership_id   UUID NOT NULL,
    role_id         UUID NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_membership_roles_pair UNIQUE (tenant_id, membership_id, role_id),
    CONSTRAINT fk_membership_roles_membership FOREIGN KEY (tenant_id, membership_id)
        REFERENCES public.memberships(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_membership_roles_role FOREIGN KEY (tenant_id, role_id)
        REFERENCES public.roles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_membership_roles_updated_at
    BEFORE UPDATE ON public.membership_roles
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 12. membership_branch_access (explicit branch scoping when all_branches = false)
CREATE TABLE public.membership_branch_access (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    membership_id   UUID NOT NULL,
    branch_id       UUID NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_membership_branch_pair UNIQUE (tenant_id, membership_id, branch_id),
    CONSTRAINT fk_mba_membership FOREIGN KEY (tenant_id, membership_id)
        REFERENCES public.memberships(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_mba_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_mba_updated_at
    BEFORE UPDATE ON public.membership_branch_access
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 13. user_invitations
CREATE TABLE public.user_invitations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    email           TEXT NOT NULL,
    role_ids        UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    branch_ids      UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    all_branches    BOOLEAN NOT NULL DEFAULT false,
    token_hash      TEXT NOT NULL,
    invited_by      UUID NOT NULL REFERENCES auth.users(id),
    status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
    expires_at      TIMESTAMPTZ NOT NULL,
    accepted_at     TIMESTAMPTZ,
    accepted_by     UUID REFERENCES auth.users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_user_invitations_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_user_invitations_token_hash UNIQUE (token_hash),
    CONSTRAINT chk_user_invitations_expiry CHECK (expires_at > created_at)
);

CREATE TRIGGER trg_user_invitations_updated_at
    BEFORE UPDATE ON public.user_invitations
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 14. audit_logs (append-only immutable trail)
CREATE TABLE public.audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    actor_id        UUID REFERENCES auth.users(id),
    actor_type      TEXT NOT NULL DEFAULT 'user'
                    CHECK (actor_type IN ('user', 'agent', 'system', 'integration')),
    action          TEXT NOT NULL,
    entity_type     TEXT NOT NULL,
    entity_id       UUID,
    before_state    JSONB,
    after_state     JSONB,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address      INET,
    user_agent      TEXT,
    correlation_id  TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW EXECUTE FUNCTION app.prevent_mutation();

-- 15. idempotency_keys
CREATE TABLE public.idempotency_keys (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    operation           TEXT NOT NULL,
    idempotency_key     TEXT NOT NULL,
    request_hash        TEXT,
    status              TEXT NOT NULL DEFAULT 'processing'
                        CHECK (status IN ('processing', 'completed', 'failed')),
    response_status     INTEGER,
    response_body       JSONB,
    resource_type       TEXT,
    resource_id         UUID,
    created_by          UUID REFERENCES auth.users(id),
    expires_at          TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_idempotency_keys_scope UNIQUE (tenant_id, operation, idempotency_key)
);

CREATE TRIGGER trg_idempotency_keys_updated_at
    BEFORE UPDATE ON public.idempotency_keys
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- ============================================================================
-- PHASE 2: BUSINESS MASTER DATA (14 tables)
-- ============================================================================

-- 16. document_sequences (atomic gap-controlled numbering per tenant/branch/type)
CREATE TABLE public.document_sequences (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id       UUID,
    document_type   TEXT NOT NULL,
    prefix          TEXT NOT NULL,
    suffix          TEXT NOT NULL DEFAULT '',
    padding_length  SMALLINT NOT NULL DEFAULT 5 CHECK (padding_length BETWEEN 1 AND 12),
    fiscal_year     TEXT,
    next_number     BIGINT NOT NULL DEFAULT 1 CHECK (next_number >= 1),
    reset_policy    TEXT NOT NULL DEFAULT 'fiscal_year'
                    CHECK (reset_policy IN ('never', 'calendar_year', 'fiscal_year', 'monthly')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_doc_sequences_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_doc_sequences_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX uq_doc_sequences_natural
    ON public.document_sequences (
        tenant_id,
        COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid),
        document_type,
        COALESCE(fiscal_year, '')
    );

CREATE TRIGGER trg_document_sequences_updated_at
    BEFORE UPDATE ON public.document_sequences
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- Atomic sequence allocator RPC
CREATE OR REPLACE FUNCTION app.next_document_number(
    p_tenant_id     UUID,
    p_document_type TEXT,
    p_branch_id     UUID DEFAULT NULL,
    p_fiscal_year   TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
DECLARE
    v_seq public.document_sequences%ROWTYPE;
    v_num BIGINT;
BEGIN
    SELECT * INTO v_seq
    FROM public.document_sequences
    WHERE tenant_id = p_tenant_id
      AND document_type = p_document_type
      AND COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid) =
          COALESCE(p_branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
      AND COALESCE(fiscal_year, '') = COALESCE(p_fiscal_year, '')
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Document sequence not configured for tenant %, type %, branch %, FY %.',
            p_tenant_id, p_document_type, p_branch_id, p_fiscal_year;
    END IF;

    v_num := v_seq.next_number;
    UPDATE public.document_sequences
    SET next_number = next_number + 1
    WHERE id = v_seq.id;

    RETURN v_seq.prefix || lpad(v_num::TEXT, v_seq.padding_length, '0') || v_seq.suffix;
END;
$$;

-- 17. tax_codes
CREATE TABLE public.tax_codes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    code            TEXT NOT NULL,
    name            TEXT NOT NULL,
    jurisdiction    TEXT,
    rate_percent    NUMERIC(9, 6) NOT NULL CHECK (rate_percent BETWEEN 0 AND 100),
    is_compound     BOOLEAN NOT NULL DEFAULT false,
    effective_from  DATE NOT NULL DEFAULT CURRENT_DATE,
    effective_to    DATE,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_tax_codes_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_tax_codes_tenant_code UNIQUE (tenant_id, code),
    CONSTRAINT chk_tax_codes_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE TRIGGER trg_tax_codes_updated_at
    BEFORE UPDATE ON public.tax_codes
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 18. cost_centres
CREATE TABLE public.cost_centres (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id       UUID,
    department_id   UUID,
    parent_id       UUID,
    code            TEXT NOT NULL,
    name            TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_cost_centres_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_cost_centres_tenant_code UNIQUE (tenant_id, code),
    CONSTRAINT fk_cost_centres_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_cost_centres_department FOREIGN KEY (tenant_id, department_id)
        REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_cost_centres_parent FOREIGN KEY (tenant_id, parent_id)
        REFERENCES public.cost_centres(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_cost_centres_not_self_parent CHECK (parent_id IS DISTINCT FROM id)
);

CREATE TRIGGER trg_cost_centres_updated_at
    BEFORE UPDATE ON public.cost_centres
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 19. units_of_measure
CREATE TABLE public.units_of_measure (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    code                TEXT NOT NULL,
    name                TEXT NOT NULL,
    category            TEXT NOT NULL DEFAULT 'quantity'
                        CHECK (category IN ('quantity', 'weight', 'volume', 'length', 'area', 'time', 'package')),
    decimal_precision   SMALLINT NOT NULL DEFAULT 2 CHECK (decimal_precision BETWEEN 0 AND 6),
    is_system           BOOLEAN NOT NULL DEFAULT false,
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_uom_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_uom_tenant_code UNIQUE (tenant_id, code)
);

CREATE TRIGGER trg_uom_updated_at
    BEFORE UPDATE ON public.units_of_measure
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 20. product_categories
CREATE TABLE public.product_categories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    parent_id   UUID,
    code        TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT,
    status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID REFERENCES auth.users(id),
    updated_by  UUID REFERENCES auth.users(id),
    CONSTRAINT uq_product_categories_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_product_categories_tenant_code UNIQUE (tenant_id, code),
    CONSTRAINT fk_product_categories_parent FOREIGN KEY (tenant_id, parent_id)
        REFERENCES public.product_categories(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_product_categories_not_self_parent CHECK (parent_id IS DISTINCT FROM id)
);

CREATE TRIGGER trg_product_categories_updated_at
    BEFORE UPDATE ON public.product_categories
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 21. products
CREATE TABLE public.products (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    sku                 TEXT NOT NULL,
    barcode             TEXT,
    name                TEXT NOT NULL,
    description         TEXT,
    product_type        TEXT NOT NULL DEFAULT 'goods'
                        CHECK (product_type IN ('goods', 'service', 'consumable', 'bundle')),
    category_id         UUID,
    base_uom_id         UUID NOT NULL,
    default_tax_code_id UUID,
    hsn_sac_code        TEXT,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    standard_cost       NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (standard_cost >= 0),
    selling_price       NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
    reorder_level       NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
    reorder_qty         NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (reorder_qty >= 0),
    track_inventory     BOOLEAN NOT NULL DEFAULT true,
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    attributes          JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_products_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_products_tenant_sku UNIQUE (tenant_id, sku),
    CONSTRAINT fk_products_category FOREIGN KEY (tenant_id, category_id)
        REFERENCES public.product_categories(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_products_uom FOREIGN KEY (tenant_id, base_uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_products_tax_code FOREIGN KEY (tenant_id, default_tax_code_id)
        REFERENCES public.tax_codes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_products_currency_iso CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE TRIGGER trg_products_version
    BEFORE UPDATE ON public.products
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 22. product_uom_conversions
CREATE TABLE public.product_uom_conversions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    product_id          UUID NOT NULL,
    from_uom_id         UUID NOT NULL,
    to_uom_id           UUID NOT NULL,
    conversion_factor   NUMERIC(18, 8) NOT NULL CHECK (conversion_factor > 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_prod_uom_conv_pair UNIQUE (tenant_id, product_id, from_uom_id, to_uom_id),
    CONSTRAINT fk_prod_uom_conv_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_prod_uom_conv_from FOREIGN KEY (tenant_id, from_uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_prod_uom_conv_to FOREIGN KEY (tenant_id, to_uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_prod_uom_conv_distinct CHECK (from_uom_id <> to_uom_id)
);

CREATE TRIGGER trg_prod_uom_conv_updated_at
    BEFORE UPDATE ON public.product_uom_conversions
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 23. warehouses
CREATE TABLE public.warehouses (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    location_id         UUID,
    code                TEXT NOT NULL,
    name                TEXT NOT NULL,
    warehouse_type      TEXT NOT NULL DEFAULT 'main'
                        CHECK (warehouse_type IN ('main', 'transit', 'quarantine', 'scrap', 'virtual')),
    is_default          BOOLEAN NOT NULL DEFAULT false,
    allow_negative_stock BOOLEAN,
    address             JSONB NOT NULL DEFAULT '{}'::jsonb,
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_warehouses_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_warehouses_tenant_code UNIQUE (tenant_id, code),
    CONSTRAINT fk_warehouses_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_warehouses_location FOREIGN KEY (tenant_id, location_id)
        REFERENCES public.locations(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_warehouses_updated_at
    BEFORE UPDATE ON public.warehouses
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 24. customers
CREATE TABLE public.customers (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID,
    customer_code       TEXT NOT NULL,
    name                TEXT NOT NULL,
    legal_name          TEXT,
    customer_type       TEXT NOT NULL DEFAULT 'company' CHECK (customer_type IN ('company', 'individual')),
    tax_id              TEXT,
    email               TEXT,
    phone               TEXT,
    website             TEXT,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    credit_limit        NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    payment_terms_days  INTEGER NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0),
    owner_user_id       UUID REFERENCES auth.users(id),
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'on_hold', 'inactive', 'archived')),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_customers_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_customers_tenant_code UNIQUE (tenant_id, customer_code),
    CONSTRAINT fk_customers_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_customers_currency_iso CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE TRIGGER trg_customers_version
    BEFORE UPDATE ON public.customers
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 25. customer_contacts
CREATE TABLE public.customer_contacts (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL,
    full_name   TEXT NOT NULL,
    designation TEXT,
    email       TEXT,
    phone       TEXT,
    is_primary  BOOLEAN NOT NULL DEFAULT false,
    status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID REFERENCES auth.users(id),
    updated_by  UUID REFERENCES auth.users(id),
    CONSTRAINT uq_customer_contacts_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_customer_contacts_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_customer_contacts_updated_at
    BEFORE UPDATE ON public.customer_contacts
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 26. customer_addresses
CREATE TABLE public.customer_addresses (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    customer_id     UUID NOT NULL,
    address_type    TEXT NOT NULL CHECK (address_type IN ('billing', 'shipping', 'registered', 'other')),
    label           TEXT,
    line1           TEXT NOT NULL,
    line2           TEXT,
    city            TEXT NOT NULL,
    state_region    TEXT,
    postal_code     TEXT,
    country_code    CHAR(2) NOT NULL DEFAULT 'IN',
    is_default      BOOLEAN NOT NULL DEFAULT false,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_customer_addresses_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_customer_addresses_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_customer_addresses_updated_at
    BEFORE UPDATE ON public.customer_addresses
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 27. vendors
CREATE TABLE public.vendors (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID,
    vendor_code         TEXT NOT NULL,
    name                TEXT NOT NULL,
    legal_name          TEXT,
    tax_id              TEXT,
    email               TEXT,
    phone               TEXT,
    website             TEXT,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    payment_terms_days  INTEGER NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0),
    lead_time_days      INTEGER NOT NULL DEFAULT 7 CHECK (lead_time_days >= 0),
    address             JSONB NOT NULL DEFAULT '{}'::jsonb,
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'on_hold', 'blocked', 'inactive', 'archived')),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_vendors_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_vendors_tenant_code UNIQUE (tenant_id, vendor_code),
    CONSTRAINT fk_vendors_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_vendors_currency_iso CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE TRIGGER trg_vendors_version
    BEFORE UPDATE ON public.vendors
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 28. vendor_contacts
CREATE TABLE public.vendor_contacts (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    vendor_id   UUID NOT NULL,
    full_name   TEXT NOT NULL,
    designation TEXT,
    email       TEXT,
    phone       TEXT,
    is_primary  BOOLEAN NOT NULL DEFAULT false,
    status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID REFERENCES auth.users(id),
    updated_by  UUID REFERENCES auth.users(id),
    CONSTRAINT uq_vendor_contacts_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_vendor_contacts_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_vendor_contacts_updated_at
    BEFORE UPDATE ON public.vendor_contacts
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 29. vendor_bank_accounts (restricted RLS — masked refs only, no plaintext secrets)
CREATE TABLE public.vendor_bank_accounts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    vendor_id           UUID NOT NULL,
    bank_name           TEXT NOT NULL,
    account_holder_name TEXT NOT NULL,
    masked_account_no   TEXT NOT NULL,
    encrypted_ref_key   TEXT,
    routing_ifsc_code   TEXT,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    is_primary          BOOLEAN NOT NULL DEFAULT false,
    verified_at         TIMESTAMPTZ,
    verified_by         UUID REFERENCES auth.users(id),
    status              TEXT NOT NULL DEFAULT 'pending_verification'
                        CHECK (status IN ('pending_verification', 'verified', 'inactive')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_vendor_bank_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_vendor_bank_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_vendor_bank_updated_at
    BEFORE UPDATE ON public.vendor_bank_accounts
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- ============================================================================
-- PHASE 3: INVENTORY & STOCK MANAGEMENT — WEIGHTED AVERAGE COSTING (11 tables)
-- ============================================================================

-- 30. stock_balances (transactional projection; updated only via locked RPC/service)
CREATE TABLE public.stock_balances (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    warehouse_id    UUID NOT NULL,
    product_id      UUID NOT NULL,
    on_hand_qty     NUMERIC(18, 6) NOT NULL DEFAULT 0,
    reserved_qty    NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
    in_transit_qty  NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (in_transit_qty >= 0),
    available_qty   NUMERIC(18, 6) GENERATED ALWAYS AS (on_hand_qty - reserved_qty) STORED,
    avg_unit_cost   NUMERIC(19, 6) NOT NULL DEFAULT 0 CHECK (avg_unit_cost >= 0),
    inventory_value NUMERIC(19, 4) NOT NULL DEFAULT 0,
    last_movement_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_stock_balances_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_stock_balances_key UNIQUE (tenant_id, warehouse_id, product_id),
    CONSTRAINT fk_stock_balances_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_stock_balances_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_stock_balances_version
    BEFORE UPDATE ON public.stock_balances
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 31. stock_movements (authoritative APPEND-ONLY inventory ledger)
CREATE TABLE public.stock_movements (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    warehouse_id        UUID NOT NULL,
    product_id          UUID NOT NULL,
    movement_type       TEXT NOT NULL
                        CHECK (movement_type IN (
                            'opening_balance', 'goods_receipt', 'sales_dispatch',
                            'sales_return', 'purchase_return', 'transfer_out',
                            'transfer_in', 'adjustment_in', 'adjustment_out',
                            'count_variance', 'reversal'
                        )),
    quantity_delta      NUMERIC(18, 6) NOT NULL CHECK (quantity_delta <> 0),
    unit_cost           NUMERIC(19, 6) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    total_cost          NUMERIC(19, 4) NOT NULL,
    balance_after_qty   NUMERIC(18, 6) NOT NULL,
    avg_cost_after      NUMERIC(19, 6) NOT NULL CHECK (avg_cost_after >= 0),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    source_type         TEXT NOT NULL,
    source_id           UUID NOT NULL,
    movement_line_key   TEXT NOT NULL DEFAULT 'default',
    reverses_movement_id UUID,
    notes               TEXT,
    occurred_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_stock_movements_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_stock_movements_source_idem
        UNIQUE (tenant_id, source_type, source_id, product_id, warehouse_id, movement_line_key),
    CONSTRAINT fk_stock_movements_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_stock_movements_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_stock_movements_reversal FOREIGN KEY (tenant_id, reverses_movement_id)
        REFERENCES public.stock_movements(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_stock_movements_immutable
    BEFORE UPDATE OR DELETE ON public.stock_movements
    FOR EACH ROW EXECUTE FUNCTION app.prevent_mutation();

-- Concurrency-safe Weighted Average Stock Movement posting RPC
CREATE OR REPLACE FUNCTION app.post_stock_movement(
    p_tenant_id         UUID,
    p_warehouse_id      UUID,
    p_product_id        UUID,
    p_movement_type     TEXT,
    p_quantity_delta    NUMERIC(18, 6),
    p_unit_cost         NUMERIC(19, 6),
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
SET search_path = public, app, pg_temp
AS $$
DECLARE
    v_existing      public.stock_movements%ROWTYPE;
    v_balance       public.stock_balances%ROWTYPE;
    v_allow_neg     BOOLEAN := false;
    v_new_qty       NUMERIC(18, 6);
    v_new_avg_cost  NUMERIC(19, 6);
    v_eff_unit_cost NUMERIC(19, 6);
    v_total_cost    NUMERIC(19, 4);
    v_new_value     NUMERIC(19, 4);
    v_movement      public.stock_movements%ROWTYPE;
BEGIN
    -- Idempotency check
    SELECT * INTO v_existing
    FROM public.stock_movements
    WHERE tenant_id = p_tenant_id
      AND source_type = p_source_type
      AND source_id = p_source_id
      AND product_id = p_product_id
      AND warehouse_id = p_warehouse_id
      AND movement_line_key = p_movement_line_key;

    IF FOUND THEN
        RETURN v_existing;
    END IF;

    IF p_quantity_delta = 0 THEN
        RAISE EXCEPTION 'quantity_delta cannot be zero.';
    END IF;

    -- Ensure balance row exists, then lock FOR UPDATE
    INSERT INTO public.stock_balances (tenant_id, warehouse_id, product_id)
    VALUES (p_tenant_id, p_warehouse_id, p_product_id)
    ON CONFLICT (tenant_id, warehouse_id, product_id) DO NOTHING;

    SELECT * INTO v_balance
    FROM public.stock_balances
    WHERE tenant_id = p_tenant_id
      AND warehouse_id = p_warehouse_id
      AND product_id = p_product_id
    FOR UPDATE;

    -- Resolve negative-stock policy (warehouse override -> tenant default -> false)
    SELECT COALESCE(w.allow_negative_stock, ts.allow_negative_stock, false)
      INTO v_allow_neg
    FROM public.warehouses w
    LEFT JOIN public.tenant_settings ts ON ts.tenant_id = w.tenant_id
    WHERE w.tenant_id = p_tenant_id AND w.id = p_warehouse_id;

    v_new_qty := v_balance.on_hand_qty + p_quantity_delta;
    IF NOT v_allow_neg AND v_new_qty < 0 THEN
        RAISE EXCEPTION 'Insufficient stock for product % in warehouse % (on_hand=%, delta=%).',
            p_product_id, p_warehouse_id, v_balance.on_hand_qty, p_quantity_delta
            USING ERRCODE = 'check_violation';
    END IF;

    -- Weighted average costing calculation
    IF p_quantity_delta > 0 THEN
        v_eff_unit_cost := COALESCE(NULLIF(p_unit_cost, 0), v_balance.avg_unit_cost);
        IF v_balance.on_hand_qty <= 0 THEN
            v_new_avg_cost := v_eff_unit_cost;
        ELSE
            v_new_avg_cost := round(
                ((v_balance.on_hand_qty * v_balance.avg_unit_cost) + (p_quantity_delta * v_eff_unit_cost))
                / v_new_qty,
                6
            );
        END IF;
    ELSE
        -- Outbound movements consume stock at the current weighted average unit cost
        v_eff_unit_cost := v_balance.avg_unit_cost;
        v_new_avg_cost := v_balance.avg_unit_cost;
    END IF;

    v_total_cost := round(p_quantity_delta * v_eff_unit_cost, 4);
    v_new_value := round(v_new_qty * v_new_avg_cost, 4);

    UPDATE public.stock_balances
    SET on_hand_qty      = v_new_qty,
        avg_unit_cost    = v_new_avg_cost,
        inventory_value  = v_new_value,
        last_movement_at = p_occurred_at
    WHERE id = v_balance.id;

    INSERT INTO public.stock_movements (
        tenant_id, warehouse_id, product_id, movement_type, quantity_delta,
        unit_cost, total_cost, balance_after_qty, avg_cost_after,
        currency_code, source_type, source_id, movement_line_key,
        notes, occurred_at, created_by
    )
    VALUES (
        p_tenant_id, p_warehouse_id, p_product_id, p_movement_type, p_quantity_delta,
        v_eff_unit_cost, v_total_cost, v_new_qty, v_new_avg_cost,
        p_currency_code, p_source_type, p_source_id, p_movement_line_key,
        p_notes, p_occurred_at, p_actor_id
    )
    RETURNING * INTO v_movement;

    RETURN v_movement;
END;
$$;

-- 32. stock_reservations (sales_order_item_id FK added in Phase 4)
CREATE TABLE public.stock_reservations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    warehouse_id        UUID NOT NULL,
    product_id          UUID NOT NULL,
    sales_order_item_id UUID,
    source_type         TEXT NOT NULL DEFAULT 'sales_order',
    source_id           UUID NOT NULL,
    reserved_qty        NUMERIC(18, 6) NOT NULL CHECK (reserved_qty > 0),
    consumed_qty        NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (consumed_qty >= 0 AND consumed_qty <= reserved_qty),
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'partially_consumed', 'consumed', 'released', 'expired')),
    expires_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_stock_reservations_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_stock_res_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_stock_res_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_stock_reservations_version
    BEFORE UPDATE ON public.stock_reservations
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 33. stock_transfers
CREATE TABLE public.stock_transfers (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    transfer_number     TEXT NOT NULL,
    from_warehouse_id   UUID NOT NULL,
    to_warehouse_id     UUID NOT NULL,
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'approved', 'in_transit', 'received', 'cancelled')),
    transfer_date       DATE NOT NULL DEFAULT CURRENT_DATE,
    dispatched_at       TIMESTAMPTZ,
    received_at         TIMESTAMPTZ,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_stock_transfers_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_stock_transfers_number UNIQUE (tenant_id, transfer_number),
    CONSTRAINT fk_stock_transfers_from FOREIGN KEY (tenant_id, from_warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_stock_transfers_to FOREIGN KEY (tenant_id, to_warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_stock_transfers_distinct_wh CHECK (from_warehouse_id <> to_warehouse_id)
);

CREATE TRIGGER trg_stock_transfers_version
    BEFORE UPDATE ON public.stock_transfers
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 34. stock_transfer_items
CREATE TABLE public.stock_transfer_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    transfer_id     UUID NOT NULL,
    product_id      UUID NOT NULL,
    uom_id          UUID NOT NULL,
    requested_qty   NUMERIC(18, 6) NOT NULL CHECK (requested_qty > 0),
    dispatched_qty  NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (dispatched_qty >= 0),
    received_qty    NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
    unit_cost       NUMERIC(19, 6) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_stock_transfer_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_sti_transfer FOREIGN KEY (tenant_id, transfer_id)
        REFERENCES public.stock_transfers(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_sti_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sti_uom FOREIGN KEY (tenant_id, uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_stock_transfer_items_updated_at
    BEFORE UPDATE ON public.stock_transfer_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 35. stock_adjustments
CREATE TABLE public.stock_adjustments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    adjustment_number   TEXT NOT NULL,
    warehouse_id        UUID NOT NULL,
    reason_code         TEXT NOT NULL
                        CHECK (reason_code IN ('damage', 'shrinkage', 'expiry', 'found', 'opening', 'count_variance', 'other')),
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'approved', 'posted', 'rejected', 'cancelled')),
    adjustment_date     DATE NOT NULL DEFAULT CURRENT_DATE,
    notes               TEXT,
    approved_by         UUID REFERENCES auth.users(id),
    approved_at         TIMESTAMPTZ,
    posted_at           TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_stock_adjustments_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_stock_adjustments_number UNIQUE (tenant_id, adjustment_number),
    CONSTRAINT fk_stock_adj_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_stock_adjustments_version
    BEFORE UPDATE ON public.stock_adjustments
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_stock_adjustments_no_del
    BEFORE DELETE ON public.stock_adjustments
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 36. stock_adjustment_items
CREATE TABLE public.stock_adjustment_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    adjustment_id   UUID NOT NULL,
    product_id      UUID NOT NULL,
    quantity_delta  NUMERIC(18, 6) NOT NULL CHECK (quantity_delta <> 0),
    unit_cost       NUMERIC(19, 6) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    line_notes      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_stock_adj_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_sai_adjustment FOREIGN KEY (tenant_id, adjustment_id)
        REFERENCES public.stock_adjustments(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_sai_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_stock_adj_items_updated_at
    BEFORE UPDATE ON public.stock_adjustment_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 37. stock_counts
CREATE TABLE public.stock_counts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    count_number    TEXT NOT NULL,
    warehouse_id    UUID NOT NULL,
    count_date      DATE NOT NULL DEFAULT CURRENT_DATE,
    status          TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'in_progress', 'submitted', 'approved', 'posted', 'cancelled')),
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_stock_counts_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_stock_counts_number UNIQUE (tenant_id, count_number),
    CONSTRAINT fk_stock_counts_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_stock_counts_version
    BEFORE UPDATE ON public.stock_counts
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 38. stock_count_items
CREATE TABLE public.stock_count_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    stock_count_id  UUID NOT NULL,
    product_id      UUID NOT NULL,
    system_qty      NUMERIC(18, 6) NOT NULL,
    counted_qty     NUMERIC(18, 6) NOT NULL CHECK (counted_qty >= 0),
    variance_qty    NUMERIC(18, 6) GENERATED ALWAYS AS (counted_qty - system_qty) STORED,
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_stock_count_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_stock_count_items_pair UNIQUE (tenant_id, stock_count_id, product_id),
    CONSTRAINT fk_sci_count FOREIGN KEY (tenant_id, stock_count_id)
        REFERENCES public.stock_counts(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_sci_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_stock_count_items_updated_at
    BEFORE UPDATE ON public.stock_count_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 39. goods_receipts (PO FK added in Phase 5)
CREATE TABLE public.goods_receipts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    warehouse_id        UUID NOT NULL,
    vendor_id           UUID NOT NULL,
    purchase_order_id   UUID,
    grn_number          TEXT NOT NULL,
    vendor_challan_no   TEXT,
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'posted', 'reversed', 'cancelled')),
    received_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_goods_receipts_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_goods_receipts_number UNIQUE (tenant_id, grn_number),
    CONSTRAINT fk_grn_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_grn_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_grn_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_goods_receipts_version
    BEFORE UPDATE ON public.goods_receipts
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_goods_receipts_no_del
    BEFORE DELETE ON public.goods_receipts
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 40. goods_receipt_items (PO item FK added in Phase 5)
CREATE TABLE public.goods_receipt_items (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    goods_receipt_id        UUID NOT NULL,
    purchase_order_item_id  UUID,
    product_id              UUID NOT NULL,
    uom_id                  UUID NOT NULL,
    received_qty            NUMERIC(18, 6) NOT NULL CHECK (received_qty > 0),
    accepted_qty            NUMERIC(18, 6) NOT NULL CHECK (accepted_qty >= 0),
    rejected_qty            NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (rejected_qty >= 0),
    unit_cost               NUMERIC(19, 6) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    quality_notes           TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_grn_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_grni_grn FOREIGN KEY (tenant_id, goods_receipt_id)
        REFERENCES public.goods_receipts(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_grni_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_grni_uom FOREIGN KEY (tenant_id, uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_grni_qty_split CHECK (accepted_qty + rejected_qty = received_qty)
);

CREATE TRIGGER trg_grn_items_updated_at
    BEFORE UPDATE ON public.goods_receipt_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- ============================================================================
-- PHASE 4: SALES & CRM (20 tables)
-- ============================================================================

-- 41. lead_sources
CREATE TABLE public.lead_sources (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    code            TEXT NOT NULL,
    name            TEXT NOT NULL,
    channel         TEXT,
    campaign_code   TEXT,
    campaign_spend  NUMERIC(19, 4) CHECK (campaign_spend IS NULL OR campaign_spend >= 0),
    currency_code   CHAR(3) NOT NULL DEFAULT 'INR',
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_lead_sources_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_lead_sources_tenant_code UNIQUE (tenant_id, code)
);

CREATE TRIGGER trg_lead_sources_updated_at
    BEFORE UPDATE ON public.lead_sources
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 42. leads (converted_opportunity_id FK attached right after opportunities)
CREATE TABLE public.leads (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id                   UUID,
    source_id                   UUID,
    company_name                TEXT,
    contact_name                TEXT NOT NULL,
    email                       TEXT,
    phone                       TEXT,
    priority                    TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    estimated_value             NUMERIC(19, 4) CHECK (estimated_value IS NULL OR estimated_value >= 0),
    currency_code               CHAR(3) NOT NULL DEFAULT 'INR',
    owner_user_id               UUID REFERENCES auth.users(id),
    status                      TEXT NOT NULL DEFAULT 'new'
                                CHECK (status IN ('new', 'contacted', 'qualified', 'disqualified', 'converted')),
    next_action_at              TIMESTAMPTZ,
    converted_customer_id       UUID,
    converted_opportunity_id    UUID,
    converted_at                TIMESTAMPTZ,
    notes                       TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by                  UUID REFERENCES auth.users(id),
    updated_by                  UUID REFERENCES auth.users(id),
    version                     INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_leads_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_leads_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_leads_source FOREIGN KEY (tenant_id, source_id)
        REFERENCES public.lead_sources(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_leads_customer FOREIGN KEY (tenant_id, converted_customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_leads_version
    BEFORE UPDATE ON public.leads
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 43. lead_activities
CREATE TABLE public.lead_activities (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    lead_id         UUID NOT NULL,
    activity_type   TEXT NOT NULL
                    CHECK (activity_type IN ('call', 'email', 'whatsapp', 'meeting', 'note', 'task', 'import')),
    subject         TEXT,
    notes           TEXT,
    outcome         TEXT,
    owner_user_id   UUID REFERENCES auth.users(id),
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_lead_activities_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_lead_activities_lead FOREIGN KEY (tenant_id, lead_id)
        REFERENCES public.leads(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_lead_activities_updated_at
    BEFORE UPDATE ON public.lead_activities
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 44. opportunities
CREATE TABLE public.opportunities (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID,
    customer_id         UUID,
    lead_id             UUID,
    source_id           UUID,
    title               TEXT NOT NULL,
    stage               TEXT NOT NULL DEFAULT 'new'
                        CHECK (stage IN ('new', 'qualified', 'proposal', 'negotiation', 'won', 'lost')),
    amount              NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (amount >= 0),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    probability_pct     NUMERIC(5, 2) NOT NULL DEFAULT 10 CHECK (probability_pct BETWEEN 0 AND 100),
    expected_close_date DATE,
    lost_reason         TEXT,
    owner_user_id       UUID REFERENCES auth.users(id),
    closed_at           TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_opportunities_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_opportunities_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_opportunities_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_opportunities_lead FOREIGN KEY (tenant_id, lead_id)
        REFERENCES public.leads(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_opportunities_source FOREIGN KEY (tenant_id, source_id)
        REFERENCES public.lead_sources(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_opportunities_version
    BEFORE UPDATE ON public.opportunities
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

ALTER TABLE public.leads
    ADD CONSTRAINT fk_leads_opportunity FOREIGN KEY (tenant_id, converted_opportunity_id)
    REFERENCES public.opportunities(tenant_id, id) ON DELETE RESTRICT;

-- 45. opportunity_stage_history
CREATE TABLE public.opportunity_stage_history (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    opportunity_id  UUID NOT NULL,
    from_stage      TEXT,
    to_stage        TEXT NOT NULL,
    changed_by      UUID REFERENCES auth.users(id),
    reason          TEXT,
    changed_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_osh_opportunity FOREIGN KEY (tenant_id, opportunity_id)
        REFERENCES public.opportunities(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_osh_immutable
    BEFORE UPDATE OR DELETE ON public.opportunity_stage_history
    FOR EACH ROW EXECUTE FUNCTION app.prevent_mutation();

-- 46. follow_ups (polymorphic reminder for leads, opportunities, customers, invoices)
CREATE TABLE public.follow_ups (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    entity_type     TEXT NOT NULL
                    CHECK (entity_type IN ('lead', 'opportunity', 'customer', 'quotation', 'sales_order', 'invoice')),
    entity_id       UUID NOT NULL,
    title           TEXT NOT NULL,
    channel         TEXT NOT NULL DEFAULT 'call' CHECK (channel IN ('call', 'email', 'whatsapp', 'meeting', 'task')),
    priority        TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    draft_message   TEXT,
    owner_user_id   UUID REFERENCES auth.users(id),
    due_at          TIMESTAMPTZ NOT NULL,
    completed_at    TIMESTAMPTZ,
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled', 'snoozed')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_follow_ups_tenant_id UNIQUE (tenant_id, id)
);

CREATE TRIGGER trg_follow_ups_updated_at
    BEFORE UPDATE ON public.follow_ups
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 47. quotations
CREATE TABLE public.quotations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    customer_id         UUID NOT NULL,
    opportunity_id      UUID,
    quotation_number    TEXT NOT NULL,
    quote_date          DATE NOT NULL DEFAULT CURRENT_DATE,
    valid_until         DATE,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    subtotal_amount     NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
    discount_amount     NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    discount_percent    NUMERIC(9, 4) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
    tax_amount          NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount        NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'returned', 'sent', 'accepted', 'expired', 'cancelled')),
    approval_required   BOOLEAN NOT NULL DEFAULT false,
    owner_user_id       UUID REFERENCES auth.users(id),
    terms_and_conditions TEXT,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_quotations_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_quotations_number UNIQUE (tenant_id, branch_id, quotation_number),
    CONSTRAINT fk_quotations_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_quotations_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_quotations_opportunity FOREIGN KEY (tenant_id, opportunity_id)
        REFERENCES public.opportunities(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_quotations_dates CHECK (valid_until IS NULL OR valid_until >= quote_date)
);

CREATE TRIGGER trg_quotations_version
    BEFORE UPDATE ON public.quotations
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 48. quotation_items
CREATE TABLE public.quotation_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    quotation_id    UUID NOT NULL,
    line_no         INTEGER NOT NULL CHECK (line_no >= 1),
    product_id      UUID,
    description     TEXT NOT NULL,
    uom_id          UUID NOT NULL,
    quantity        NUMERIC(18, 6) NOT NULL CHECK (quantity > 0),
    unit_price      NUMERIC(19, 4) NOT NULL CHECK (unit_price >= 0),
    discount_pct    NUMERIC(9, 4) NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
    discount_amount NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_code_id     UUID,
    tax_amount      NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    line_total      NUMERIC(19, 4) NOT NULL CHECK (line_total >= 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_quotation_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_quotation_items_line UNIQUE (tenant_id, quotation_id, line_no),
    CONSTRAINT fk_qi_quotation FOREIGN KEY (tenant_id, quotation_id)
        REFERENCES public.quotations(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_qi_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_qi_uom FOREIGN KEY (tenant_id, uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_qi_tax FOREIGN KEY (tenant_id, tax_code_id)
        REFERENCES public.tax_codes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_quotation_items_updated_at
    BEFORE UPDATE ON public.quotation_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 49. sales_orders
CREATE TABLE public.sales_orders (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id               UUID NOT NULL,
    warehouse_id            UUID,
    customer_id             UUID NOT NULL,
    quotation_id            UUID,
    shipping_address_id     UUID,
    billing_address_id      UUID,
    order_number            TEXT NOT NULL,
    customer_po_number      TEXT,
    order_date              DATE NOT NULL DEFAULT CURRENT_DATE,
    promised_delivery_date  DATE,
    currency_code           CHAR(3) NOT NULL DEFAULT 'INR',
    subtotal_amount         NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
    discount_amount         NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_amount              NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount            NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    status                  TEXT NOT NULL DEFAULT 'draft'
                            CHECK (status IN ('draft', 'confirmed', 'partially_fulfilled', 'fulfilled', 'invoiced', 'closed', 'cancelled')),
    owner_user_id           UUID REFERENCES auth.users(id),
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    updated_by              UUID REFERENCES auth.users(id),
    version                 INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_sales_orders_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_sales_orders_number UNIQUE (tenant_id, branch_id, order_number),
    CONSTRAINT fk_so_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_so_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_so_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_so_quotation FOREIGN KEY (tenant_id, quotation_id)
        REFERENCES public.quotations(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_so_ship_addr FOREIGN KEY (tenant_id, shipping_address_id)
        REFERENCES public.customer_addresses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_so_bill_addr FOREIGN KEY (tenant_id, billing_address_id)
        REFERENCES public.customer_addresses(tenant_id, id) ON DELETE RESTRICT
);

-- Enforce single active sales order per accepted quotation
CREATE UNIQUE INDEX uq_sales_orders_active_quotation
    ON public.sales_orders (tenant_id, quotation_id)
    WHERE quotation_id IS NOT NULL AND status <> 'cancelled';

CREATE TRIGGER trg_sales_orders_version
    BEFORE UPDATE ON public.sales_orders
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_sales_orders_no_del
    BEFORE DELETE ON public.sales_orders
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 50. sales_order_items
CREATE TABLE public.sales_order_items (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    sales_order_id          UUID NOT NULL,
    quotation_item_id       UUID,
    line_no                 INTEGER NOT NULL CHECK (line_no >= 1),
    product_id              UUID NOT NULL,
    description             TEXT NOT NULL,
    uom_id                  UUID NOT NULL,
    ordered_qty             NUMERIC(18, 6) NOT NULL CHECK (ordered_qty > 0),
    reserved_qty            NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
    dispatched_qty          NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (dispatched_qty >= 0),
    invoiced_qty            NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (invoiced_qty >= 0),
    unit_price              NUMERIC(19, 4) NOT NULL CHECK (unit_price >= 0),
    discount_amount         NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_code_id             UUID,
    tax_amount              NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    line_total              NUMERIC(19, 4) NOT NULL CHECK (line_total >= 0),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_sales_order_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_sales_order_items_line UNIQUE (tenant_id, sales_order_id, line_no),
    CONSTRAINT fk_soi_order FOREIGN KEY (tenant_id, sales_order_id)
        REFERENCES public.sales_orders(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_soi_quote_item FOREIGN KEY (tenant_id, quotation_item_id)
        REFERENCES public.quotation_items(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_soi_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_soi_uom FOREIGN KEY (tenant_id, uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_soi_tax FOREIGN KEY (tenant_id, tax_code_id)
        REFERENCES public.tax_codes(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_soi_dispatched_bounds CHECK (dispatched_qty <= ordered_qty),
    CONSTRAINT chk_soi_invoiced_bounds CHECK (invoiced_qty <= ordered_qty)
);

CREATE TRIGGER trg_sales_order_items_updated_at
    BEFORE UPDATE ON public.sales_order_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- Attach forward FK from Phase 3 stock_reservations
ALTER TABLE public.stock_reservations
    ADD CONSTRAINT fk_stock_res_so_item FOREIGN KEY (tenant_id, sales_order_item_id)
    REFERENCES public.sales_order_items(tenant_id, id) ON DELETE RESTRICT;

-- 51. pick_lists
CREATE TABLE public.pick_lists (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    sales_order_id  UUID NOT NULL,
    warehouse_id    UUID NOT NULL,
    pick_number     TEXT NOT NULL,
    assigned_to     UUID REFERENCES auth.users(id),
    status          TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'assigned', 'picking', 'picked', 'packed', 'cancelled')),
    picked_at       TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_pick_lists_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_pick_lists_number UNIQUE (tenant_id, pick_number),
    CONSTRAINT fk_pick_lists_so FOREIGN KEY (tenant_id, sales_order_id)
        REFERENCES public.sales_orders(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pick_lists_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_pick_lists_version
    BEFORE UPDATE ON public.pick_lists
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 52. pick_list_items
CREATE TABLE public.pick_list_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    pick_list_id        UUID NOT NULL,
    sales_order_item_id UUID NOT NULL,
    product_id          UUID NOT NULL,
    requested_qty       NUMERIC(18, 6) NOT NULL CHECK (requested_qty > 0),
    picked_qty          NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (picked_qty >= 0 AND picked_qty <= requested_qty),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_pick_list_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_pli_pick_list FOREIGN KEY (tenant_id, pick_list_id)
        REFERENCES public.pick_lists(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_pli_so_item FOREIGN KEY (tenant_id, sales_order_item_id)
        REFERENCES public.sales_order_items(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pli_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_pick_list_items_updated_at
    BEFORE UPDATE ON public.pick_list_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 53. dispatches
CREATE TABLE public.dispatches (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    warehouse_id        UUID NOT NULL,
    sales_order_id      UUID NOT NULL,
    pick_list_id        UUID,
    dispatch_number     TEXT NOT NULL,
    carrier_name        TEXT,
    tracking_number     TEXT,
    proof_reference     TEXT,
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'packed', 'dispatched', 'in_transit', 'delivered', 'exception', 'cancelled')),
    dispatched_at       TIMESTAMPTZ,
    delivered_at        TIMESTAMPTZ,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_dispatches_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_dispatches_number UNIQUE (tenant_id, dispatch_number),
    CONSTRAINT fk_dispatches_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_dispatches_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_dispatches_so FOREIGN KEY (tenant_id, sales_order_id)
        REFERENCES public.sales_orders(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_dispatches_pick FOREIGN KEY (tenant_id, pick_list_id)
        REFERENCES public.pick_lists(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_dispatches_version
    BEFORE UPDATE ON public.dispatches
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_dispatches_no_del
    BEFORE DELETE ON public.dispatches
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 54. dispatch_items
CREATE TABLE public.dispatch_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    dispatch_id         UUID NOT NULL,
    sales_order_item_id UUID NOT NULL,
    product_id          UUID NOT NULL,
    quantity            NUMERIC(18, 6) NOT NULL CHECK (quantity > 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_dispatch_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_di_dispatch FOREIGN KEY (tenant_id, dispatch_id)
        REFERENCES public.dispatches(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_di_so_item FOREIGN KEY (tenant_id, sales_order_item_id)
        REFERENCES public.sales_order_items(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_di_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_dispatch_items_updated_at
    BEFORE UPDATE ON public.dispatch_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 55. invoices (sales invoices)
CREATE TABLE public.invoices (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    customer_id         UUID NOT NULL,
    sales_order_id      UUID,
    dispatch_id         UUID,
    invoice_number      TEXT NOT NULL,
    invoice_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    due_date            DATE NOT NULL,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    subtotal_amount     NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
    discount_amount     NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_amount          NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount        NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    paid_amount         NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= total_amount),
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'posted', 'partially_paid', 'paid', 'overdue', 'void', 'reversed')),
    posted_at           TIMESTAMPTZ,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_invoices_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_invoices_number UNIQUE (tenant_id, branch_id, invoice_number),
    CONSTRAINT fk_invoices_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_invoices_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_invoices_so FOREIGN KEY (tenant_id, sales_order_id)
        REFERENCES public.sales_orders(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_invoices_dispatch FOREIGN KEY (tenant_id, dispatch_id)
        REFERENCES public.dispatches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_invoices_dates CHECK (due_date >= invoice_date)
);

CREATE TRIGGER trg_invoices_version
    BEFORE UPDATE ON public.invoices
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_invoices_no_del
    BEFORE DELETE ON public.invoices
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 56. invoice_items
CREATE TABLE public.invoice_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    invoice_id          UUID NOT NULL,
    sales_order_item_id UUID,
    line_no             INTEGER NOT NULL CHECK (line_no >= 1),
    product_id          UUID,
    description         TEXT NOT NULL,
    uom_id              UUID NOT NULL,
    quantity            NUMERIC(18, 6) NOT NULL CHECK (quantity > 0),
    unit_price          NUMERIC(19, 4) NOT NULL CHECK (unit_price >= 0),
    discount_amount     NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_code_id         UUID,
    tax_amount          NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    line_total          NUMERIC(19, 4) NOT NULL CHECK (line_total >= 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_invoice_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_invoice_items_line UNIQUE (tenant_id, invoice_id, line_no),
    CONSTRAINT fk_ii_invoice FOREIGN KEY (tenant_id, invoice_id)
        REFERENCES public.invoices(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_ii_so_item FOREIGN KEY (tenant_id, sales_order_item_id)
        REFERENCES public.sales_order_items(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ii_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ii_uom FOREIGN KEY (tenant_id, uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ii_tax FOREIGN KEY (tenant_id, tax_code_id)
        REFERENCES public.tax_codes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_invoice_items_updated_at
    BEFORE UPDATE ON public.invoice_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 57. customer_receipts
CREATE TABLE public.customer_receipts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    customer_id         UUID NOT NULL,
    receipt_number      TEXT NOT NULL,
    receipt_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    amount              NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
    allocated_amount    NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0 AND allocated_amount <= amount),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    payment_method      TEXT NOT NULL
                        CHECK (payment_method IN ('bank_transfer', 'cash', 'cheque', 'upi', 'card', 'other')),
    reference_number    TEXT,
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'posted', 'reversed', 'cancelled')),
    notes               TEXT,
    posted_at           TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_customer_receipts_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_customer_receipts_number UNIQUE (tenant_id, branch_id, receipt_number),
    CONSTRAINT fk_cr_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_cr_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_customer_receipts_version
    BEFORE UPDATE ON public.customer_receipts
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_customer_receipts_no_del
    BEFORE DELETE ON public.customer_receipts
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 58. receipt_allocations
CREATE TABLE public.receipt_allocations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    receipt_id          UUID NOT NULL,
    invoice_id          UUID NOT NULL,
    allocated_amount    NUMERIC(19, 4) NOT NULL CHECK (allocated_amount > 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_receipt_alloc_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_receipt_alloc_pair UNIQUE (tenant_id, receipt_id, invoice_id),
    CONSTRAINT fk_ra_receipt FOREIGN KEY (tenant_id, receipt_id)
        REFERENCES public.customer_receipts(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ra_invoice FOREIGN KEY (tenant_id, invoice_id)
        REFERENCES public.invoices(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_receipt_allocations_updated_at
    BEFORE UPDATE ON public.receipt_allocations
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 59. sales_returns
CREATE TABLE public.sales_returns (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id       UUID NOT NULL,
    warehouse_id    UUID NOT NULL,
    customer_id     UUID NOT NULL,
    sales_order_id  UUID NOT NULL,
    invoice_id      UUID,
    return_number   TEXT NOT NULL,
    return_date     DATE NOT NULL DEFAULT CURRENT_DATE,
    reason          TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'submitted', 'approved', 'received', 'credited', 'rejected', 'cancelled')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_sales_returns_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_sales_returns_number UNIQUE (tenant_id, return_number),
    CONSTRAINT fk_sr_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sr_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sr_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sr_so FOREIGN KEY (tenant_id, sales_order_id)
        REFERENCES public.sales_orders(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sr_invoice FOREIGN KEY (tenant_id, invoice_id)
        REFERENCES public.invoices(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_sales_returns_version
    BEFORE UPDATE ON public.sales_returns
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 60. sales_return_items
CREATE TABLE public.sales_return_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    sales_return_id     UUID NOT NULL,
    sales_order_item_id UUID,
    product_id          UUID NOT NULL,
    quantity            NUMERIC(18, 6) NOT NULL CHECK (quantity > 0),
    disposition         TEXT NOT NULL DEFAULT 'restock'
                        CHECK (disposition IN ('restock', 'quarantine', 'scrap')),
    unit_refund_amount  NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (unit_refund_amount >= 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_sales_return_items_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_sri_return FOREIGN KEY (tenant_id, sales_return_id)
        REFERENCES public.sales_returns(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_sri_so_item FOREIGN KEY (tenant_id, sales_order_item_id)
        REFERENCES public.sales_order_items(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sri_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_sales_return_items_updated_at
    BEFORE UPDATE ON public.sales_return_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- ============================================================================
-- PHASE 5: PROCUREMENT (10 tables)
-- ============================================================================

-- 61. purchase_requisitions
CREATE TABLE public.purchase_requisitions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    department_id       UUID,
    cost_centre_id      UUID,
    requisition_number  TEXT NOT NULL,
    requester_user_id   UUID NOT NULL REFERENCES auth.users(id),
    required_by_date    DATE,
    reason              TEXT NOT NULL,
    estimated_total     NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (estimated_total >= 0),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'converted', 'cancelled')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_pr_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_pr_number UNIQUE (tenant_id, branch_id, requisition_number),
    CONSTRAINT fk_pr_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pr_department FOREIGN KEY (tenant_id, department_id)
        REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pr_cost_centre FOREIGN KEY (tenant_id, cost_centre_id)
        REFERENCES public.cost_centres(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_pr_version
    BEFORE UPDATE ON public.purchase_requisitions
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 62. purchase_requisition_items
CREATE TABLE public.purchase_requisition_items (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    purchase_requisition_id UUID NOT NULL,
    line_no                 INTEGER NOT NULL CHECK (line_no >= 1),
    product_id              UUID NOT NULL,
    uom_id                  UUID NOT NULL,
    requested_qty           NUMERIC(18, 6) NOT NULL CHECK (requested_qty > 0),
    estimated_unit_price    NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (estimated_unit_price >= 0),
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_pri_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_pri_line UNIQUE (tenant_id, purchase_requisition_id, line_no),
    CONSTRAINT fk_pri_pr FOREIGN KEY (tenant_id, purchase_requisition_id)
        REFERENCES public.purchase_requisitions(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_pri_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pri_uom FOREIGN KEY (tenant_id, uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_pri_updated_at
    BEFORE UPDATE ON public.purchase_requisition_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 63. vendor_quotations (RFQ / quote comparison)
CREATE TABLE public.vendor_quotations (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    purchase_requisition_id UUID,
    vendor_id               UUID NOT NULL,
    vendor_quote_ref        TEXT,
    quote_date              DATE NOT NULL DEFAULT CURRENT_DATE,
    valid_until             DATE,
    currency_code           CHAR(3) NOT NULL DEFAULT 'INR',
    total_amount            NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    is_selected             BOOLEAN NOT NULL DEFAULT false,
    status                  TEXT NOT NULL DEFAULT 'received'
                            CHECK (status IN ('requested', 'received', 'selected', 'rejected', 'expired')),
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    CONSTRAINT uq_vq_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_vq_pr FOREIGN KEY (tenant_id, purchase_requisition_id)
        REFERENCES public.purchase_requisitions(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_vq_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_vq_updated_at
    BEFORE UPDATE ON public.vendor_quotations
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 64. vendor_quotation_items
CREATE TABLE public.vendor_quotation_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    vendor_quotation_id UUID NOT NULL,
    product_id          UUID NOT NULL,
    uom_id              UUID NOT NULL,
    quantity            NUMERIC(18, 6) NOT NULL CHECK (quantity > 0),
    unit_price          NUMERIC(19, 4) NOT NULL CHECK (unit_price >= 0),
    lead_time_days      INTEGER CHECK (lead_time_days IS NULL OR lead_time_days >= 0),
    line_total          NUMERIC(19, 4) NOT NULL CHECK (line_total >= 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_vqi_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_vqi_vq FOREIGN KEY (tenant_id, vendor_quotation_id)
        REFERENCES public.vendor_quotations(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_vqi_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_vqi_uom FOREIGN KEY (tenant_id, uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_vqi_updated_at
    BEFORE UPDATE ON public.vendor_quotation_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 65. purchase_orders
CREATE TABLE public.purchase_orders (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id               UUID NOT NULL,
    warehouse_id            UUID NOT NULL,
    vendor_id               UUID NOT NULL,
    purchase_requisition_id UUID,
    vendor_quotation_id     UUID,
    po_number               TEXT NOT NULL,
    po_date                 DATE NOT NULL DEFAULT CURRENT_DATE,
    expected_delivery_date  DATE,
    currency_code           CHAR(3) NOT NULL DEFAULT 'INR',
    subtotal_amount         NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
    tax_amount              NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount            NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    status                  TEXT NOT NULL DEFAULT 'draft'
                            CHECK (status IN ('draft', 'submitted', 'approved', 'partially_received', 'received', 'closed', 'cancelled')),
    approved_by             UUID REFERENCES auth.users(id),
    approved_at             TIMESTAMPTZ,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    updated_by              UUID REFERENCES auth.users(id),
    version                 INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_po_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_po_number UNIQUE (tenant_id, branch_id, po_number),
    CONSTRAINT fk_po_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_po_warehouse FOREIGN KEY (tenant_id, warehouse_id)
        REFERENCES public.warehouses(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_po_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_po_pr FOREIGN KEY (tenant_id, purchase_requisition_id)
        REFERENCES public.purchase_requisitions(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_po_vq FOREIGN KEY (tenant_id, vendor_quotation_id)
        REFERENCES public.vendor_quotations(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_po_version
    BEFORE UPDATE ON public.purchase_orders
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_po_no_del
    BEFORE DELETE ON public.purchase_orders
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 66. purchase_order_items
CREATE TABLE public.purchase_order_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    purchase_order_id   UUID NOT NULL,
    line_no             INTEGER NOT NULL CHECK (line_no >= 1),
    product_id          UUID NOT NULL,
    uom_id              UUID NOT NULL,
    ordered_qty         NUMERIC(18, 6) NOT NULL CHECK (ordered_qty > 0),
    received_qty        NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (received_qty >= 0 AND received_qty <= ordered_qty),
    unit_price          NUMERIC(19, 4) NOT NULL CHECK (unit_price >= 0),
    tax_code_id         UUID,
    tax_amount          NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    line_total          NUMERIC(19, 4) NOT NULL CHECK (line_total >= 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_poi_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_poi_line UNIQUE (tenant_id, purchase_order_id, line_no),
    CONSTRAINT fk_poi_po FOREIGN KEY (tenant_id, purchase_order_id)
        REFERENCES public.purchase_orders(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_poi_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_poi_uom FOREIGN KEY (tenant_id, uom_id)
        REFERENCES public.units_of_measure(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_poi_tax FOREIGN KEY (tenant_id, tax_code_id)
        REFERENCES public.tax_codes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_poi_updated_at
    BEFORE UPDATE ON public.purchase_order_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- Attach forward FKs from Phase 3 goods_receipts / goods_receipt_items
ALTER TABLE public.goods_receipts
    ADD CONSTRAINT fk_grn_po FOREIGN KEY (tenant_id, purchase_order_id)
    REFERENCES public.purchase_orders(tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE public.goods_receipt_items
    ADD CONSTRAINT fk_grni_po_item FOREIGN KEY (tenant_id, purchase_order_item_id)
    REFERENCES public.purchase_order_items(tenant_id, id) ON DELETE RESTRICT;

-- 67. supplier_invoices
CREATE TABLE public.supplier_invoices (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id               UUID NOT NULL,
    vendor_id               UUID NOT NULL,
    purchase_order_id       UUID,
    goods_receipt_id        UUID,
    internal_number         TEXT NOT NULL,
    supplier_invoice_number TEXT NOT NULL,
    invoice_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    currency_code           CHAR(3) NOT NULL DEFAULT 'INR',
    subtotal_amount         NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
    tax_amount              NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount            NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    paid_amount             NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= total_amount),
    match_status            TEXT NOT NULL DEFAULT 'unmatched'
                            CHECK (match_status IN ('unmatched', 'matched', 'variance_flagged', 'override_approved')),
    status                  TEXT NOT NULL DEFAULT 'draft'
                            CHECK (status IN ('draft', 'submitted', 'approved', 'posted', 'partially_paid', 'paid', 'disputed', 'reversed', 'void')),
    posted_at               TIMESTAMPTZ,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    updated_by              UUID REFERENCES auth.users(id),
    version                 INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_supplier_invoices_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_supplier_invoices_internal UNIQUE (tenant_id, branch_id, internal_number),
    CONSTRAINT uq_supplier_invoices_vendor_bill UNIQUE (tenant_id, vendor_id, supplier_invoice_number),
    CONSTRAINT fk_si_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_si_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_si_po FOREIGN KEY (tenant_id, purchase_order_id)
        REFERENCES public.purchase_orders(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_si_grn FOREIGN KEY (tenant_id, goods_receipt_id)
        REFERENCES public.goods_receipts(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_si_dates CHECK (due_date >= invoice_date)
);

CREATE TRIGGER trg_supplier_invoices_version
    BEFORE UPDATE ON public.supplier_invoices
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_supplier_invoices_no_del
    BEFORE DELETE ON public.supplier_invoices
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 68. supplier_invoice_items
CREATE TABLE public.supplier_invoice_items (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    supplier_invoice_id     UUID NOT NULL,
    purchase_order_item_id  UUID,
    product_id              UUID,
    description             TEXT NOT NULL,
    quantity                NUMERIC(18, 6) NOT NULL CHECK (quantity > 0),
    unit_price              NUMERIC(19, 4) NOT NULL CHECK (unit_price >= 0),
    tax_code_id             UUID,
    tax_amount              NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    line_total              NUMERIC(19, 4) NOT NULL CHECK (line_total >= 0),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_sii_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_sii_si FOREIGN KEY (tenant_id, supplier_invoice_id)
        REFERENCES public.supplier_invoices(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_sii_po_item FOREIGN KEY (tenant_id, purchase_order_item_id)
        REFERENCES public.purchase_order_items(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sii_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES public.products(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sii_tax FOREIGN KEY (tenant_id, tax_code_id)
        REFERENCES public.tax_codes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_sii_updated_at
    BEFORE UPDATE ON public.supplier_invoice_items
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 69. supplier_payments (recording/approval only; live bank execution out of MVP scope)
CREATE TABLE public.supplier_payments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    vendor_id           UUID NOT NULL,
    payment_number      TEXT NOT NULL,
    payment_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    amount              NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
    allocated_amount    NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0 AND allocated_amount <= amount),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    payment_method      TEXT NOT NULL
                        CHECK (payment_method IN ('bank_transfer', 'cash', 'cheque', 'upi', 'other')),
    reference_number    TEXT,
    execution_mode      TEXT NOT NULL DEFAULT 'manual_record'
                        CHECK (execution_mode IN ('manual_record', 'simulated', 'external_approved')),
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'approved', 'posted', 'reversed', 'cancelled')),
    posted_at           TIMESTAMPTZ,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_supplier_payments_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_supplier_payments_number UNIQUE (tenant_id, branch_id, payment_number),
    CONSTRAINT fk_sp_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_sp_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_supplier_payments_version
    BEFORE UPDATE ON public.supplier_payments
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

CREATE TRIGGER trg_supplier_payments_no_del
    BEFORE DELETE ON public.supplier_payments
    FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_header_delete();

-- 70. supplier_payment_allocations
CREATE TABLE public.supplier_payment_allocations (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    supplier_payment_id     UUID NOT NULL,
    supplier_invoice_id     UUID NOT NULL,
    allocated_amount        NUMERIC(19, 4) NOT NULL CHECK (allocated_amount > 0),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    CONSTRAINT uq_spa_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_spa_pair UNIQUE (tenant_id, supplier_payment_id, supplier_invoice_id),
    CONSTRAINT fk_spa_payment FOREIGN KEY (tenant_id, supplier_payment_id)
        REFERENCES public.supplier_payments(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_spa_invoice FOREIGN KEY (tenant_id, supplier_invoice_id)
        REFERENCES public.supplier_invoices(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_spa_updated_at
    BEFORE UPDATE ON public.supplier_payment_allocations
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- ============================================================================
-- PHASE 6: FINANCE — DOUBLE-ENTRY ACCOUNTING & SUB-LEDGERS (9 tables)
-- ============================================================================

-- 71. chart_of_accounts
CREATE TABLE public.chart_of_accounts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    parent_id       UUID,
    code            TEXT NOT NULL,
    name            TEXT NOT NULL,
    account_type    TEXT NOT NULL
                    CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
    normal_balance  TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
    is_group        BOOLEAN NOT NULL DEFAULT false,
    is_system       BOOLEAN NOT NULL DEFAULT false,
    is_active       BOOLEAN NOT NULL DEFAULT true,
    currency_code   CHAR(3),
    description     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_coa_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_coa_tenant_code UNIQUE (tenant_id, code),
    CONSTRAINT fk_coa_parent FOREIGN KEY (tenant_id, parent_id)
        REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_coa_not_self_parent CHECK (parent_id IS DISTINCT FROM id)
);

CREATE TRIGGER trg_coa_updated_at
    BEFORE UPDATE ON public.chart_of_accounts
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 72. accounting_periods
CREATE TABLE public.accounting_periods (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    fiscal_year     TEXT NOT NULL,
    period_name     TEXT NOT NULL,
    start_date      DATE NOT NULL,
    end_date        DATE NOT NULL,
    status          TEXT NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'soft_closed', 'closed')),
    closed_at       TIMESTAMPTZ,
    closed_by       UUID REFERENCES auth.users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_acc_periods_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_acc_periods_name UNIQUE (tenant_id, fiscal_year, period_name),
    CONSTRAINT chk_acc_periods_dates CHECK (end_date >= start_date)
);

CREATE TRIGGER trg_acc_periods_updated_at
    BEFORE UPDATE ON public.accounting_periods
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 73. journal_entries
CREATE TABLE public.journal_entries (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id               UUID,
    period_id               UUID NOT NULL,
    journal_number          TEXT NOT NULL,
    posting_date            DATE NOT NULL,
    entry_kind              TEXT NOT NULL DEFAULT 'original'
                            CHECK (entry_kind IN ('original', 'reversal', 'adjustment')),
    source_type             TEXT NOT NULL DEFAULT 'manual',
    source_id               UUID,
    reverses_journal_id     UUID,
    currency_code           CHAR(3) NOT NULL DEFAULT 'INR',
    description             TEXT NOT NULL,
    total_debit             NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_debit >= 0),
    total_credit            NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_credit >= 0),
    status                  TEXT NOT NULL DEFAULT 'draft'
                            CHECK (status IN ('draft', 'submitted', 'approved', 'posted', 'reversed', 'cancelled')),
    approved_by             UUID REFERENCES auth.users(id),
    approved_at             TIMESTAMPTZ,
    posted_by               UUID REFERENCES auth.users(id),
    posted_at               TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    updated_by              UUID REFERENCES auth.users(id),
    version                 INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_je_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_je_number UNIQUE (tenant_id, journal_number),
    CONSTRAINT fk_je_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_je_period FOREIGN KEY (tenant_id, period_id)
        REFERENCES public.accounting_periods(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_je_reverses FOREIGN KEY (tenant_id, reverses_journal_id)
        REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

-- Prevent duplicate original journal for the same operational source record
CREATE UNIQUE INDEX uq_je_original_source
    ON public.journal_entries (tenant_id, source_type, source_id)
    WHERE source_id IS NOT NULL AND entry_kind = 'original' AND status <> 'cancelled';

CREATE TRIGGER trg_je_version
    BEFORE UPDATE ON public.journal_entries
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- Prevent editing/deleting posted journal entries (allow only posted -> reversed transition)
CREATE OR REPLACE FUNCTION app.enforce_journal_entry_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = app, pg_temp
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status IN ('posted', 'reversed') THEN
            RAISE EXCEPTION 'Posted journal entry % cannot be deleted. Create a reversal entry instead.', OLD.journal_number
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RETURN OLD;
    END IF;

    IF OLD.status = 'reversed' THEN
        RAISE EXCEPTION 'Reversed journal entry % is immutable.', OLD.journal_number
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF OLD.status = 'posted' THEN
        IF NEW.status <> 'reversed'
           OR NEW.posting_date <> OLD.posting_date
           OR NEW.period_id <> OLD.period_id
           OR NEW.total_debit <> OLD.total_debit
           OR NEW.total_credit <> OLD.total_credit
           OR NEW.source_type IS DISTINCT FROM OLD.source_type
           OR NEW.source_id IS DISTINCT FROM OLD.source_id THEN
            RAISE EXCEPTION 'Posted journal entry % is immutable except transitioning status to reversed.', OLD.journal_number
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_je_immutability
    BEFORE UPDATE OR DELETE ON public.journal_entries
    FOR EACH ROW EXECUTE FUNCTION app.enforce_journal_entry_immutability();

-- 74. journal_lines
CREATE TABLE public.journal_lines (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    journal_entry_id    UUID NOT NULL,
    line_no             INTEGER NOT NULL CHECK (line_no >= 1),
    account_id          UUID NOT NULL,
    cost_centre_id      UUID,
    party_type          TEXT CHECK (party_type IS NULL OR party_type IN ('customer', 'vendor', 'employee', 'other')),
    party_id            UUID,
    description         TEXT,
    debit               NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit              NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (credit >= 0),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    fx_rate             NUMERIC(12, 6) NOT NULL DEFAULT 1.000000 CHECK (fx_rate > 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_jl_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_jl_line UNIQUE (tenant_id, journal_entry_id, line_no),
    CONSTRAINT fk_jl_entry FOREIGN KEY (tenant_id, journal_entry_id)
        REFERENCES public.journal_entries(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_jl_account FOREIGN KEY (tenant_id, account_id)
        REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_jl_cost_centre FOREIGN KEY (tenant_id, cost_centre_id)
        REFERENCES public.cost_centres(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_jl_one_sided_entry CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);

CREATE TRIGGER trg_jl_updated_at
    BEFORE UPDATE ON public.journal_lines
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- Block line mutations once parent journal is posted or reversed
CREATE OR REPLACE FUNCTION app.enforce_journal_lines_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
DECLARE
    v_status TEXT;
    v_je_id  UUID;
BEGIN
    v_je_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.journal_entry_id ELSE NEW.journal_entry_id END;
    SELECT status INTO v_status FROM public.journal_entries WHERE id = v_je_id;
    IF v_status IN ('posted', 'reversed') THEN
        RAISE EXCEPTION 'Cannot % journal_lines for posted/reversed journal entry %.', TG_OP, v_je_id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_jl_immutability
    BEFORE INSERT OR UPDATE OR DELETE ON public.journal_lines
    FOR EACH ROW EXECUTE FUNCTION app.enforce_journal_lines_immutability();

-- Deferred double-entry validation trigger (runs at COMMIT time)
CREATE OR REPLACE FUNCTION app.validate_posted_journal_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
DECLARE
    v_je            public.journal_entries%ROWTYPE;
    v_period_status TEXT;
    v_line_count    INTEGER;
    v_sum_debit     NUMERIC(19, 4);
    v_sum_credit    NUMERIC(19, 4);
    v_bad_accounts  INTEGER;
BEGIN
    SELECT * INTO v_je FROM public.journal_entries WHERE id = NEW.id;
    IF NOT FOUND OR v_je.status <> 'posted' THEN
        RETURN NULL;
    END IF;

    -- Period must be open
    SELECT status INTO v_period_status
    FROM public.accounting_periods
    WHERE tenant_id = v_je.tenant_id AND id = v_je.period_id;

    IF v_period_status IS DISTINCT FROM 'open' THEN
        RAISE EXCEPTION 'Journal % cannot be posted into non-open period % (status=%).',
            v_je.journal_number, v_je.period_id, v_period_status
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    -- Posting date must lie within the selected accounting period
    IF NOT EXISTS (
        SELECT 1 FROM public.accounting_periods
        WHERE tenant_id = v_je.tenant_id
          AND id = v_je.period_id
          AND v_je.posting_date BETWEEN start_date AND end_date
    ) THEN
        RAISE EXCEPTION 'Journal % posting_date % falls outside accounting period %.',
            v_je.journal_number, v_je.posting_date, v_je.period_id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    -- Double-entry balance check
    SELECT COUNT(*), COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
      INTO v_line_count, v_sum_debit, v_sum_credit
    FROM public.journal_lines
    WHERE tenant_id = v_je.tenant_id AND journal_entry_id = v_je.id;

    IF v_line_count < 2 THEN
        RAISE EXCEPTION 'Journal % must contain at least 2 lines before posting (found %).',
            v_je.journal_number, v_line_count
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF v_sum_debit <= 0 OR v_sum_debit <> v_sum_credit THEN
        RAISE EXCEPTION 'Journal % is unbalanced: total_debit (%) <> total_credit (%).',
            v_je.journal_number, v_sum_debit, v_sum_credit
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    -- Ensure all accounts are active leaf (non-group) accounts
    SELECT COUNT(*) INTO v_bad_accounts
    FROM public.journal_lines jl
    JOIN public.chart_of_accounts coa
      ON coa.tenant_id = jl.tenant_id AND coa.id = jl.account_id
    WHERE jl.tenant_id = v_je.tenant_id
      AND jl.journal_entry_id = v_je.id
      AND (coa.is_group = true OR coa.is_active = false);

    IF v_bad_accounts > 0 THEN
        RAISE EXCEPTION 'Journal % references % inactive or group accounts.',
            v_je.journal_number, v_bad_accounts
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_je_validate_balance
    AFTER INSERT OR UPDATE OF status, period_id, posting_date ON public.journal_entries
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION app.validate_posted_journal_balance();

-- 75. accounts_receivable (open-item projection tied to sales invoices)
CREATE TABLE public.accounts_receivable (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    customer_id         UUID NOT NULL,
    invoice_id          UUID NOT NULL,
    invoice_date        DATE NOT NULL,
    due_date            DATE NOT NULL,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    original_amount     NUMERIC(19, 4) NOT NULL CHECK (original_amount >= 0),
    settled_amount      NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (settled_amount >= 0 AND settled_amount <= original_amount),
    outstanding_amount  NUMERIC(19, 4) GENERATED ALWAYS AS (original_amount - settled_amount) STORED,
    status              TEXT NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open', 'partially_settled', 'settled', 'overdue', 'written_off')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_ar_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_ar_invoice UNIQUE (tenant_id, invoice_id),
    CONSTRAINT fk_ar_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ar_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES public.customers(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ar_invoice FOREIGN KEY (tenant_id, invoice_id)
        REFERENCES public.invoices(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_ar_version
    BEFORE UPDATE ON public.accounts_receivable
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 76. accounts_payable (open-item projection tied to supplier invoices)
CREATE TABLE public.accounts_payable (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL,
    vendor_id           UUID NOT NULL,
    supplier_invoice_id UUID NOT NULL,
    invoice_date        DATE NOT NULL,
    due_date            DATE NOT NULL,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    original_amount     NUMERIC(19, 4) NOT NULL CHECK (original_amount >= 0),
    settled_amount      NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (settled_amount >= 0 AND settled_amount <= original_amount),
    outstanding_amount  NUMERIC(19, 4) GENERATED ALWAYS AS (original_amount - settled_amount) STORED,
    status              TEXT NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open', 'partially_settled', 'settled', 'overdue', 'disputed')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_ap_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_ap_supplier_invoice UNIQUE (tenant_id, supplier_invoice_id),
    CONSTRAINT fk_ap_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ap_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ap_supplier_invoice FOREIGN KEY (tenant_id, supplier_invoice_id)
        REFERENCES public.supplier_invoices(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_ap_version
    BEFORE UPDATE ON public.accounts_payable
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 77. expenses (operating & handed-over employee expenses)
CREATE TABLE public.expenses (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID,
    cost_centre_id      UUID,
    account_id          UUID NOT NULL,
    expense_number      TEXT NOT NULL,
    expense_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    category            TEXT NOT NULL,
    vendor_id           UUID,
    source_claim_id     UUID,
    description         TEXT NOT NULL,
    amount              NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
    tax_amount          NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount        NUMERIC(19, 4) NOT NULL CHECK (total_amount > 0),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    journal_entry_id    UUID,
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'approved', 'posted', 'reversed', 'cancelled')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_expenses_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_expenses_number UNIQUE (tenant_id, expense_number),
    CONSTRAINT fk_expenses_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_expenses_cc FOREIGN KEY (tenant_id, cost_centre_id)
        REFERENCES public.cost_centres(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_expenses_account FOREIGN KEY (tenant_id, account_id)
        REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_expenses_vendor FOREIGN KEY (tenant_id, vendor_id)
        REFERENCES public.vendors(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_expenses_journal FOREIGN KEY (tenant_id, journal_entry_id)
        REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_expenses_version
    BEFORE UPDATE ON public.expenses
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 78. bank_accounts (masked references only — zero plaintext credentials/secrets)
CREATE TABLE public.bank_accounts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID,
    gl_account_id       UUID,
    name                TEXT NOT NULL,
    bank_name           TEXT NOT NULL,
    account_type        TEXT NOT NULL DEFAULT 'current' CHECK (account_type IN ('current', 'savings', 'cash', 'od')),
    masked_account_no   TEXT NOT NULL,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    opening_balance     NUMERIC(19, 4) NOT NULL DEFAULT 0,
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'closed')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_bank_accounts_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_ba_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ba_gl_account FOREIGN KEY (tenant_id, gl_account_id)
        REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_bank_accounts_updated_at
    BEFORE UPDATE ON public.bank_accounts
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 79. cash_transactions
CREATE TABLE public.cash_transactions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    bank_account_id     UUID NOT NULL,
    transaction_date    DATE NOT NULL DEFAULT CURRENT_DATE,
    direction           TEXT NOT NULL CHECK (direction IN ('inflow', 'outflow')),
    amount              NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    source_type         TEXT NOT NULL,
    source_id           UUID,
    reference_number    TEXT,
    description         TEXT,
    status              TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('draft', 'posted', 'reconciled', 'reversed')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_cash_txn_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_ct_bank_account FOREIGN KEY (tenant_id, bank_account_id)
        REFERENCES public.bank_accounts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_cash_transactions_updated_at
    BEFORE UPDATE ON public.cash_transactions
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- ============================================================================
-- PHASE 7: HR, RESTRICTED COMPENSATION, RECRUITMENT & PAYROLL DRAFTS (14 tables)
-- ============================================================================

-- 80. employees (non-compensation directory profile)
CREATE TABLE public.employees (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id       UUID,
    department_id   UUID,
    location_id     UUID,
    user_id         UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
    manager_id      UUID,
    employee_code   TEXT NOT NULL,
    first_name      TEXT NOT NULL,
    last_name       TEXT NOT NULL,
    work_email      TEXT,
    work_phone      TEXT,
    designation     TEXT NOT NULL,
    employment_type TEXT NOT NULL DEFAULT 'full_time'
                    CHECK (employment_type IN ('full_time', 'part_time', 'contract', 'intern')),
    joining_date    DATE NOT NULL,
    exit_date       DATE,
    status          TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'on_leave', 'probation', 'suspended', 'exited')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_employees_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_employees_code UNIQUE (tenant_id, employee_code),
    CONSTRAINT uq_employees_tenant_user UNIQUE (tenant_id, user_id),
    CONSTRAINT fk_emp_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_emp_department FOREIGN KEY (tenant_id, department_id)
        REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_emp_location FOREIGN KEY (tenant_id, location_id)
        REFERENCES public.locations(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_emp_manager FOREIGN KEY (tenant_id, manager_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_emp_not_self_manager CHECK (manager_id IS DISTINCT FROM id),
    CONSTRAINT chk_emp_exit_date CHECK (exit_date IS NULL OR exit_date >= joining_date)
);

CREATE TRIGGER trg_employees_version
    BEFORE UPDATE ON public.employees
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- Attach forward FK from Phase 1 departments
ALTER TABLE public.departments
    ADD CONSTRAINT fk_departments_head_employee FOREIGN KEY (tenant_id, head_employee_id)
    REFERENCES public.employees(tenant_id, id) ON DELETE SET NULL;

-- 81. employee_compensation (HIGHLY RESTRICTED — dedicated RLS policy)
CREATE TABLE public.employee_compensation (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    employee_id         UUID NOT NULL,
    effective_from      DATE NOT NULL,
    effective_to        DATE,
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    base_salary_monthly NUMERIC(19, 4) NOT NULL CHECK (base_salary_monthly >= 0),
    annual_ctc          NUMERIC(19, 4) CHECK (annual_ctc IS NULL OR annual_ctc >= 0),
    components          JSONB NOT NULL DEFAULT '{}'::jsonb,
    bank_masked_ref     TEXT,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_emp_comp_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_emp_comp_effective UNIQUE (tenant_id, employee_id, effective_from),
    CONSTRAINT fk_emp_comp_employee FOREIGN KEY (tenant_id, employee_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_emp_comp_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE TRIGGER trg_emp_comp_updated_at
    BEFORE UPDATE ON public.employee_compensation
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 82. attendance
CREATE TABLE public.attendance (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    employee_id             UUID NOT NULL,
    attendance_date         DATE NOT NULL,
    status                  TEXT NOT NULL
                            CHECK (status IN ('present', 'absent', 'leave', 'half_day', 'late', 'holiday', 'weekend')),
    check_in_at             TIMESTAMPTZ,
    check_out_at            TIMESTAMPTZ,
    source                  TEXT NOT NULL DEFAULT 'manual'
                            CHECK (source IN ('manual', 'csv_import', 'biometric', 'self_service', 'leave_sync')),
    correction_reference_id UUID,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    updated_by              UUID REFERENCES auth.users(id),
    CONSTRAINT uq_attendance_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_attendance_emp_date UNIQUE (tenant_id, employee_id, attendance_date),
    CONSTRAINT fk_att_employee FOREIGN KEY (tenant_id, employee_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_att_correction FOREIGN KEY (tenant_id, correction_reference_id)
        REFERENCES public.attendance(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_att_times CHECK (check_out_at IS NULL OR check_in_at IS NULL OR check_out_at >= check_in_at)
);

CREATE TRIGGER trg_attendance_updated_at
    BEFORE UPDATE ON public.attendance
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 83. leave_types
CREATE TABLE public.leave_types (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    code                TEXT NOT NULL,
    name                TEXT NOT NULL,
    annual_quota_days   NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (annual_quota_days >= 0),
    is_paid             BOOLEAN NOT NULL DEFAULT true,
    carry_forward_allowed BOOLEAN NOT NULL DEFAULT false,
    max_carry_forward_days NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (max_carry_forward_days >= 0),
    policy_config       JSONB NOT NULL DEFAULT '{}'::jsonb,
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_leave_types_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_leave_types_code UNIQUE (tenant_id, code)
);

CREATE TRIGGER trg_leave_types_updated_at
    BEFORE UPDATE ON public.leave_types
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 84. leave_balances
CREATE TABLE public.leave_balances (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    employee_id     UUID NOT NULL,
    leave_type_id   UUID NOT NULL,
    period_year     SMALLINT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
    opening_days    NUMERIC(6, 2) NOT NULL DEFAULT 0,
    accrued_days    NUMERIC(6, 2) NOT NULL DEFAULT 0,
    used_days       NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (used_days >= 0),
    pending_days    NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (pending_days >= 0),
    available_days  NUMERIC(6, 2) GENERATED ALWAYS AS (opening_days + accrued_days - used_days - pending_days) STORED,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_leave_bal_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_leave_bal_key UNIQUE (tenant_id, employee_id, leave_type_id, period_year),
    CONSTRAINT fk_lb_employee FOREIGN KEY (tenant_id, employee_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_lb_leave_type FOREIGN KEY (tenant_id, leave_type_id)
        REFERENCES public.leave_types(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_leave_balances_version
    BEFORE UPDATE ON public.leave_balances
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 85. leave_requests
CREATE TABLE public.leave_requests (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    employee_id         UUID NOT NULL,
    leave_type_id       UUID NOT NULL,
    start_date          DATE NOT NULL,
    end_date            DATE NOT NULL,
    days_count          NUMERIC(6, 2) NOT NULL CHECK (days_count > 0),
    reason              TEXT,
    rejection_reason    TEXT,
    approver_user_id    UUID REFERENCES auth.users(id),
    decided_at          TIMESTAMPTZ,
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_leave_req_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_lr_employee FOREIGN KEY (tenant_id, employee_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_lr_leave_type FOREIGN KEY (tenant_id, leave_type_id)
        REFERENCES public.leave_types(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_lr_dates CHECK (end_date >= start_date)
);

CREATE TRIGGER trg_leave_requests_version
    BEFORE UPDATE ON public.leave_requests
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 86. employee_expenses
CREATE TABLE public.employee_expenses (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    employee_id             UUID NOT NULL,
    claim_number            TEXT NOT NULL,
    expense_date            DATE NOT NULL,
    category                TEXT NOT NULL,
    description             TEXT NOT NULL,
    amount                  NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
    currency_code           CHAR(3) NOT NULL DEFAULT 'INR',
    receipt_document_id     UUID,
    finance_expense_id      UUID,
    finance_handover_status TEXT NOT NULL DEFAULT 'not_started'
                            CHECK (finance_handover_status IN ('not_started', 'pending', 'handed_over', 'recorded')),
    status                  TEXT NOT NULL DEFAULT 'draft'
                            CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    updated_by              UUID REFERENCES auth.users(id),
    version                 INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_emp_exp_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_emp_exp_number UNIQUE (tenant_id, claim_number),
    CONSTRAINT fk_ee_employee FOREIGN KEY (tenant_id, employee_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ee_finance_expense FOREIGN KEY (tenant_id, finance_expense_id)
        REFERENCES public.expenses(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_emp_expenses_version
    BEFORE UPDATE ON public.employee_expenses
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 87. job_openings (Normalized recruitment — Blueprint choice)
CREATE TABLE public.job_openings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id       UUID,
    department_id   UUID,
    code            TEXT NOT NULL,
    title           TEXT NOT NULL,
    description     TEXT,
    openings_count  INTEGER NOT NULL DEFAULT 1 CHECK (openings_count >= 1),
    hiring_manager_id UUID,
    status          TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'open', 'on_hold', 'closed', 'cancelled')),
    opened_at       DATE,
    closed_at       DATE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_job_openings_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_job_openings_code UNIQUE (tenant_id, code),
    CONSTRAINT fk_jo_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_jo_department FOREIGN KEY (tenant_id, department_id)
        REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_jo_hiring_manager FOREIGN KEY (tenant_id, hiring_manager_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE SET NULL
);

CREATE TRIGGER trg_job_openings_updated_at
    BEFORE UPDATE ON public.job_openings
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 88. candidates
CREATE TABLE public.candidates (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    full_name           TEXT NOT NULL,
    email               TEXT NOT NULL,
    phone               TEXT,
    source              TEXT,
    resume_document_id  UUID,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_candidates_tenant_id UNIQUE (tenant_id, id)
);

CREATE TRIGGER trg_candidates_updated_at
    BEFORE UPDATE ON public.candidates
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 89. job_applications
CREATE TABLE public.job_applications (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    job_opening_id  UUID NOT NULL,
    candidate_id    UUID NOT NULL,
    stage           TEXT NOT NULL DEFAULT 'applied'
                    CHECK (stage IN ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')),
    offer_status    TEXT CHECK (offer_status IS NULL OR offer_status IN ('draft', 'extended', 'accepted', 'declined')),
    notes           TEXT,
    applied_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_job_app_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_job_app_pair UNIQUE (tenant_id, job_opening_id, candidate_id),
    CONSTRAINT fk_ja_opening FOREIGN KEY (tenant_id, job_opening_id)
        REFERENCES public.job_openings(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ja_candidate FOREIGN KEY (tenant_id, candidate_id)
        REFERENCES public.candidates(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_job_applications_version
    BEFORE UPDATE ON public.job_applications
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 90. interviews
CREATE TABLE public.interviews (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    job_application_id  UUID NOT NULL,
    round_name          TEXT NOT NULL,
    interviewer_id      UUID,
    scheduled_at        TIMESTAMPTZ NOT NULL,
    duration_minutes    INTEGER NOT NULL DEFAULT 45 CHECK (duration_minutes > 0),
    recommendation      TEXT CHECK (recommendation IS NULL OR recommendation IN ('strong_hire', 'hire', 'hold', 'no_hire')),
    feedback            TEXT,
    status              TEXT NOT NULL DEFAULT 'scheduled'
                        CHECK (status IN ('scheduled', 'completed', 'cancelled', 'no_show')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_interviews_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_int_application FOREIGN KEY (tenant_id, job_application_id)
        REFERENCES public.job_applications(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_int_interviewer FOREIGN KEY (tenant_id, interviewer_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE SET NULL
);

CREATE TRIGGER trg_interviews_updated_at
    BEFORE UPDATE ON public.interviews
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 91. payroll_import_batches (NO payment execution or statutory filing in MVP)
CREATE TABLE public.payroll_import_batches (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    period_label        TEXT NOT NULL,
    period_start        DATE NOT NULL,
    period_end          DATE NOT NULL,
    source_document_id  UUID,
    total_gross         NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_gross >= 0),
    total_deductions    NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_deductions >= 0),
    total_net           NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (total_net >= 0),
    currency_code       CHAR(3) NOT NULL DEFAULT 'INR',
    row_count           INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
    error_count         INTEGER NOT NULL DEFAULT 0 CHECK (error_count >= 0),
    status              TEXT NOT NULL DEFAULT 'uploaded'
                        CHECK (status IN ('uploaded', 'validating', 'needs_review', 'validated', 'journal_draft_created', 'handed_to_finance', 'cancelled')),
    imported_by         UUID NOT NULL REFERENCES auth.users(id),
    reviewed_by         UUID REFERENCES auth.users(id),
    reviewed_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_pib_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT chk_pib_dates CHECK (period_end >= period_start)
);

CREATE TRIGGER trg_pib_version
    BEFORE UPDATE ON public.payroll_import_batches
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 92. payroll_import_rows (RESTRICTED RLS — sensitive salary figures)
CREATE TABLE public.payroll_import_rows (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    batch_id            UUID NOT NULL,
    row_number          INTEGER NOT NULL CHECK (row_number >= 1),
    raw_employee_code   TEXT NOT NULL,
    employee_id         UUID,
    department_id       UUID,
    gross_amount        NUMERIC(19, 4) NOT NULL DEFAULT 0,
    deductions_amount   NUMERIC(19, 4) NOT NULL DEFAULT 0,
    net_amount          NUMERIC(19, 4) NOT NULL DEFAULT 0,
    components          JSONB NOT NULL DEFAULT '{}'::jsonb,
    variance_pct        NUMERIC(9, 4),
    validation_status   TEXT NOT NULL DEFAULT 'pending'
                        CHECK (validation_status IN ('pending', 'valid', 'warning', 'error', 'waived')),
    validation_errors   JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_pir_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_pir_batch_row UNIQUE (tenant_id, batch_id, row_number),
    CONSTRAINT fk_pir_batch FOREIGN KEY (tenant_id, batch_id)
        REFERENCES public.payroll_import_batches(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_pir_employee FOREIGN KEY (tenant_id, employee_id)
        REFERENCES public.employees(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pir_department FOREIGN KEY (tenant_id, department_id)
        REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_pir_updated_at
    BEFORE UPDATE ON public.payroll_import_rows
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 93. payroll_journal_drafts (HR -> Finance handoff link)
CREATE TABLE public.payroll_journal_drafts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    batch_id            UUID NOT NULL,
    journal_entry_id    UUID,
    status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'handed_to_finance', 'posted_in_finance', 'rejected')),
    handed_off_at       TIMESTAMPTZ,
    handed_off_by       UUID REFERENCES auth.users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_pjd_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_pjd_batch UNIQUE (tenant_id, batch_id),
    CONSTRAINT fk_pjd_batch FOREIGN KEY (tenant_id, batch_id)
        REFERENCES public.payroll_import_batches(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pjd_journal FOREIGN KEY (tenant_id, journal_entry_id)
        REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_pjd_updated_at
    BEFORE UPDATE ON public.payroll_journal_drafts
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- ============================================================================
-- PHASE 8: WORKFLOW, DOCUMENTS, AI AGENTS & INTEGRATIONS (18 tables)
-- ============================================================================

-- 94. workflow_definitions
CREATE TABLE public.workflow_definitions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    workflow_key            TEXT NOT NULL,
    name                    TEXT NOT NULL,
    entity_type             TEXT NOT NULL,
    version_number          INTEGER NOT NULL DEFAULT 1 CHECK (version_number >= 1),
    requires_maker_checker  BOOLEAN NOT NULL DEFAULT true,
    rules_config            JSONB NOT NULL DEFAULT '{}'::jsonb,
    status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'retired')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    updated_by              UUID REFERENCES auth.users(id),
    CONSTRAINT uq_wf_def_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_wf_def_key_ver UNIQUE (tenant_id, workflow_key, version_number)
);

CREATE TRIGGER trg_wf_def_updated_at
    BEFORE UPDATE ON public.workflow_definitions
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 95. workflow_instances
CREATE TABLE public.workflow_instances (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    definition_id       UUID NOT NULL,
    entity_type         TEXT NOT NULL,
    entity_id           UUID NOT NULL,
    requester_user_id   UUID NOT NULL REFERENCES auth.users(id),
    current_step_order  INTEGER NOT NULL DEFAULT 1,
    status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'in_progress', 'approved', 'rejected', 'returned', 'cancelled', 'escalated')),
    context_snapshot    JSONB NOT NULL DEFAULT '{}'::jsonb,
    started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_wf_inst_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_wfi_def FOREIGN KEY (tenant_id, definition_id)
        REFERENCES public.workflow_definitions(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_wf_inst_version
    BEFORE UPDATE ON public.workflow_instances
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 96. approval_steps
CREATE TABLE public.approval_steps (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    workflow_instance_id UUID NOT NULL,
    step_order          INTEGER NOT NULL CHECK (step_order >= 1),
    step_name           TEXT NOT NULL,
    approver_role_id    UUID,
    requires_all        BOOLEAN NOT NULL DEFAULT false,
    status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'active', 'approved', 'rejected', 'returned', 'skipped')),
    sla_due_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_approval_steps_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_approval_steps_order UNIQUE (tenant_id, workflow_instance_id, step_order),
    CONSTRAINT fk_as_instance FOREIGN KEY (tenant_id, workflow_instance_id)
        REFERENCES public.workflow_instances(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_as_role FOREIGN KEY (tenant_id, approver_role_id)
        REFERENCES public.roles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_approval_steps_updated_at
    BEFORE UPDATE ON public.approval_steps
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 97. approval_requests (maker-checker enforced!)
CREATE TABLE public.approval_requests (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    workflow_instance_id    UUID NOT NULL,
    approval_step_id        UUID NOT NULL,
    requester_user_id       UUID NOT NULL REFERENCES auth.users(id),
    assigned_approver_id    UUID REFERENCES auth.users(id),
    assigned_role_id        UUID,
    delegated_from_user_id  UUID REFERENCES auth.users(id),
    requires_maker_checker  BOOLEAN NOT NULL DEFAULT true,
    decision                TEXT NOT NULL DEFAULT 'pending'
                            CHECK (decision IN ('pending', 'approved', 'rejected', 'returned', 'delegated', 'cancelled')),
    decided_by_user_id      UUID REFERENCES auth.users(id),
    decision_comment        TEXT,
    decided_at              TIMESTAMPTZ,
    due_at                  TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    version                 INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_approval_req_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_areq_instance FOREIGN KEY (tenant_id, workflow_instance_id)
        REFERENCES public.workflow_instances(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_areq_step FOREIGN KEY (tenant_id, approval_step_id)
        REFERENCES public.approval_steps(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_areq_role FOREIGN KEY (tenant_id, assigned_role_id)
        REFERENCES public.roles(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_areq_maker_checker CHECK (
        NOT requires_maker_checker
        OR decided_by_user_id IS NULL
        OR decided_by_user_id <> requester_user_id
    )
);

CREATE TRIGGER trg_approval_req_version
    BEFORE UPDATE ON public.approval_requests
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 98. approval_history (append-only immutable trail)
CREATE TABLE public.approval_history (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    approval_request_id UUID NOT NULL,
    actor_user_id       UUID REFERENCES auth.users(id),
    action              TEXT NOT NULL
                        CHECK (action IN ('created', 'assigned', 'approved', 'rejected', 'returned', 'delegated', 'escalated', 'cancelled')),
    previous_state      TEXT,
    new_state           TEXT,
    comment             TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_ah_request FOREIGN KEY (tenant_id, approval_request_id)
        REFERENCES public.approval_requests(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_approval_history_immutable
    BEFORE UPDATE OR DELETE ON public.approval_history
    FOR EACH ROW EXECUTE FUNCTION app.prevent_mutation();

-- 99. documents (current_version_id FK attached right after document_versions)
CREATE TABLE public.documents (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    branch_id           UUID,
    bucket_name         TEXT NOT NULL
                        CHECK (bucket_name IN ('business-documents', 'employee-documents', 'customer-attachments', 'transaction-documents')),
    entity_type         TEXT,
    entity_id           UUID,
    title               TEXT NOT NULL,
    classification      TEXT NOT NULL DEFAULT 'internal'
                        CHECK (classification IN ('public_internal', 'internal', 'confidential', 'restricted_hr', 'restricted_finance')),
    document_type       TEXT NOT NULL DEFAULT 'general',
    current_version_id  UUID,
    owner_user_id       UUID REFERENCES auth.users(id),
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'quarantined')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_documents_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_documents_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES public.branches(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_documents_updated_at
    BEFORE UPDATE ON public.documents
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 100. document_versions
CREATE TABLE public.document_versions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    document_id     UUID NOT NULL,
    version_number  INTEGER NOT NULL CHECK (version_number >= 1),
    storage_key     TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    mime_type       TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
    sha256_checksum TEXT,
    scan_status     TEXT NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending', 'clean', 'infected', 'skipped')),
    uploaded_by     UUID NOT NULL REFERENCES auth.users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_doc_versions_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_doc_versions_num UNIQUE (tenant_id, document_id, version_number),
    CONSTRAINT uq_doc_versions_storage_key UNIQUE (storage_key),
    CONSTRAINT fk_dv_document FOREIGN KEY (tenant_id, document_id)
        REFERENCES public.documents(tenant_id, id) ON DELETE CASCADE
);

ALTER TABLE public.documents
    ADD CONSTRAINT fk_documents_current_version FOREIGN KEY (tenant_id, current_version_id)
    REFERENCES public.document_versions(tenant_id, id) ON DELETE SET NULL;

CREATE TRIGGER trg_doc_versions_updated_at
    BEFORE UPDATE ON public.document_versions
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 101. document_extraction_jobs (extracted data is NEVER auto-posted)
CREATE TABLE public.document_extraction_jobs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    document_id         UUID NOT NULL,
    document_version_id UUID NOT NULL,
    extractor_type      TEXT NOT NULL,
    job_status          TEXT NOT NULL DEFAULT 'queued'
                        CHECK (job_status IN ('queued', 'processing', 'extracted', 'failed')),
    review_status       TEXT NOT NULL DEFAULT 'pending_review'
                        CHECK (review_status IN ('pending_review', 'approved', 'rejected', 'corrected')),
    extracted_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
    reviewer_edits_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    confidence_score    NUMERIC(5, 4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
    exceptions          JSONB NOT NULL DEFAULT '[]'::jsonb,
    reviewed_by         UUID REFERENCES auth.users(id),
    reviewed_at         TIMESTAMPTZ,
    error_message       TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_dej_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_dej_document FOREIGN KEY (tenant_id, document_id)
        REFERENCES public.documents(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_dej_version FOREIGN KEY (tenant_id, document_version_id)
        REFERENCES public.document_versions(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_dej_updated_at
    BEFORE UPDATE ON public.document_extraction_jobs
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 102. ai_agents (tenant agent registry)
CREATE TABLE public.ai_agents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    agent_key       TEXT NOT NULL,
    name            TEXT NOT NULL,
    agent_domain    TEXT NOT NULL
                    CHECK (agent_domain IN ('orchestrator', 'hr', 'sales', 'inventory', 'procurement', 'finance', 'documents')),
    description     TEXT,
    is_enabled      BOOLEAN NOT NULL DEFAULT true,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'retired')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES auth.users(id),
    updated_by      UUID REFERENCES auth.users(id),
    CONSTRAINT uq_ai_agents_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_ai_agents_key UNIQUE (tenant_id, agent_key)
);

CREATE TRIGGER trg_ai_agents_updated_at
    BEFORE UPDATE ON public.ai_agents
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 103. agent_policies (versioned autonomy governance & kill switch)
CREATE TABLE public.agent_policies (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    agent_id                UUID NOT NULL,
    policy_version          INTEGER NOT NULL DEFAULT 1 CHECK (policy_version >= 1),
    max_autonomy_level      TEXT NOT NULL DEFAULT 'L2'
                            CHECK (max_autonomy_level IN ('L0', 'L1', 'L2', 'L3')),
    kill_switch_enabled     BOOLEAN NOT NULL DEFAULT false,
    allowed_tools           TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    disabled_tools          TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    approval_required_tools TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    policy_config           JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active               BOOLEAN NOT NULL DEFAULT true,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by              UUID REFERENCES auth.users(id),
    updated_by              UUID REFERENCES auth.users(id),
    CONSTRAINT uq_agent_policies_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_agent_policies_ver UNIQUE (tenant_id, agent_id, policy_version),
    CONSTRAINT fk_ap_agent FOREIGN KEY (tenant_id, agent_id)
        REFERENCES public.ai_agents(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_agent_policies_updated_at
    BEFORE UPDATE ON public.agent_policies
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 104. agent_runs
CREATE TABLE public.agent_runs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    agent_id            UUID NOT NULL,
    policy_id           UUID,
    invoked_by_user_id  UUID REFERENCES auth.users(id),
    trigger_type        TEXT NOT NULL DEFAULT 'user_chat'
                        CHECK (trigger_type IN ('user_chat', 'scheduled', 'domain_event', 'manual_retry')),
    user_request        TEXT NOT NULL,
    final_response      TEXT,
    source_references   JSONB NOT NULL DEFAULT '[]'::jsonb,
    correlation_id      TEXT,
    token_usage         INTEGER NOT NULL DEFAULT 0 CHECK (token_usage >= 0),
    status              TEXT NOT NULL DEFAULT 'running'
                        CHECK (status IN ('queued', 'running', 'awaiting_approval', 'completed', 'incomplete', 'failed', 'cancelled')),
    error_message       TEXT,
    started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_agent_runs_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_ar_agent FOREIGN KEY (tenant_id, agent_id)
        REFERENCES public.ai_agents(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_ar_policy FOREIGN KEY (tenant_id, policy_id)
        REFERENCES public.agent_policies(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_agent_runs_updated_at
    BEFORE UPDATE ON public.agent_runs
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 105. agent_tool_executions
CREATE TABLE public.agent_tool_executions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    agent_run_id    UUID NOT NULL,
    tool_name       TEXT NOT NULL,
    input_summary   JSONB NOT NULL DEFAULT '{}'::jsonb,
    output_summary  JSONB NOT NULL DEFAULT '{}'::jsonb,
    duration_ms     INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
    status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'allowed', 'denied', 'succeeded', 'failed', 'timed_out')),
    error_message   TEXT,
    executed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_ate_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_ate_run FOREIGN KEY (tenant_id, agent_run_id)
        REFERENCES public.agent_runs(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_ate_updated_at
    BEFORE UPDATE ON public.agent_tool_executions
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 106. agent_approvals
CREATE TABLE public.agent_approvals (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    agent_run_id        UUID NOT NULL,
    proposed_action     TEXT NOT NULL,
    action_payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
    impact_summary      TEXT NOT NULL,
    requested_by_user_id UUID REFERENCES auth.users(id),
    reviewer_user_id    UUID REFERENCES auth.users(id),
    status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'executed')),
    reviewer_comment    TEXT,
    decided_at          TIMESTAMPTZ,
    executed_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CONSTRAINT uq_agent_approvals_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_aa_run FOREIGN KEY (tenant_id, agent_run_id)
        REFERENCES public.agent_runs(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_agent_approvals_version
    BEFORE UPDATE ON public.agent_approvals
    FOR EACH ROW EXECUTE FUNCTION app.touch_row_version();

-- 107. agent_execution_logs (append-only telemetry)
CREATE TABLE public.agent_execution_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    agent_run_id    UUID NOT NULL,
    log_level       TEXT NOT NULL DEFAULT 'info' CHECK (log_level IN ('debug', 'info', 'warn', 'error')),
    event_name      TEXT NOT NULL,
    payload         JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_ael_run FOREIGN KEY (tenant_id, agent_run_id)
        REFERENCES public.agent_runs(tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_agent_execution_logs_immutable
    BEFORE UPDATE OR DELETE ON public.agent_execution_logs
    FOR EACH ROW EXECUTE FUNCTION app.prevent_mutation();

-- 108. integrations (external connector metadata; secrets stored in secret manager only)
CREATE TABLE public.integrations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    provider            TEXT NOT NULL,
    name                TEXT NOT NULL,
    mode                TEXT NOT NULL DEFAULT 'simulated' CHECK (mode IN ('simulated', 'live')),
    config_reference    TEXT,
    non_secret_config   JSONB NOT NULL DEFAULT '{}'::jsonb,
    status              TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('inactive', 'active', 'error', 'paused')),
    last_synced_at      TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID REFERENCES auth.users(id),
    updated_by          UUID REFERENCES auth.users(id),
    CONSTRAINT uq_integrations_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_integrations_provider_name UNIQUE (tenant_id, provider, name)
);

CREATE TRIGGER trg_integrations_updated_at
    BEFORE UPDATE ON public.integrations
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 109. integration_events
CREATE TABLE public.integration_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    integration_id  UUID NOT NULL,
    direction       TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
    event_type      TEXT NOT NULL,
    external_id     TEXT,
    payload_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'processing', 'succeeded', 'failed', 'dead_letter')),
    attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    error_message   TEXT,
    correlation_id  TEXT,
    started_at      TIMESTAMPTZ,
    finished_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_integration_events_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_ie_integration FOREIGN KEY (tenant_id, integration_id)
        REFERENCES public.integrations(tenant_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_integration_events_updated_at
    BEFORE UPDATE ON public.integration_events
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 110. webhook_events (inbound signature verification & replay protection)
CREATE TABLE public.webhook_events (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    integration_id      UUID,
    provider            TEXT NOT NULL,
    external_event_id   TEXT NOT NULL,
    event_type          TEXT NOT NULL,
    signature_valid     BOOLEAN NOT NULL DEFAULT false,
    payload             JSONB NOT NULL DEFAULT '{}'::jsonb,
    status              TEXT NOT NULL DEFAULT 'received'
                        CHECK (status IN ('received', 'verified', 'processed', 'ignored', 'failed')),
    processed_at        TIMESTAMPTZ,
    error_message       TEXT,
    received_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_webhook_events_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_webhook_events_dedupe UNIQUE (tenant_id, provider, external_event_id),
    CONSTRAINT fk_we_integration FOREIGN KEY (tenant_id, integration_id)
        REFERENCES public.integrations(tenant_id, id) ON DELETE SET NULL
);

CREATE TRIGGER trg_webhook_events_updated_at
    BEFORE UPDATE ON public.webhook_events
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- 111. outbox_events (transactional event bus backing async workers & optional n8n)
CREATE TABLE public.outbox_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    event_type      TEXT NOT NULL,
    event_version   TEXT NOT NULL DEFAULT 'v1',
    aggregate_type  TEXT NOT NULL,
    aggregate_id    UUID NOT NULL,
    payload         JSONB NOT NULL DEFAULT '{}'::jsonb,
    correlation_id  TEXT,
    status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'processing', 'published', 'failed', 'dead_letter')),
    attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts    INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
    next_retry_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    locked_by       TEXT,
    locked_at       TIMESTAMPTZ,
    published_at    TIMESTAMPTZ,
    last_error      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_outbox_events_tenant_id UNIQUE (tenant_id, id)
);

CREATE TRIGGER trg_outbox_events_updated_at
    BEFORE UPDATE ON public.outbox_events
    FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- ============================================================================
-- END OF SUPABASE_SCHEMA.sql (111 canonical tables)
-- ============================================================================
