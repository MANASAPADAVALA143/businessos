# GNANOVA Agentic Business OS — Production Readiness Guide

## 1. Architecture Summary
- **Frontend (`gnanova-web/`):** React 18 + TypeScript + Vite + Tailwind CSS + TanStack Query + Supabase Auth (`@supabase/supabase-js`). Uses **publishable/anon key ONLY**.
- **Backend (`gnanova-api/`):** FastAPI modular monolith (`uvicorn`), strict Supabase JWT verification, server-side RBAC resolution, rate limiting, security headers, structured JSON logging, audit logging, idempotency keys, and narrow typed AI tools (`L0`–`L2`, zero SQL).
- **Database (`database/`):** 111 PostgreSQL tables in Supabase with composite `(tenant_id, id)` foreign keys, RLS on all 111 tables, weighted-average stock ledger RPC, deferred double-entry validation trigger, immutable audit/stock/approval logs, and 4 private storage buckets.

## 2. Multi-User Security Controls
1. **Authentication & Tenancy:** Every protected request verifies the Supabase JWT and resolves active membership + RBAC permissions from `public.memberships` (never trusting client `tenant_id` or `user_metadata`).
2. **Team Invitations:** Invites store SHA-256 `token_hash` only (7-day expiry, email-locked redemption, instant revoke, sole-owner self-suspension guard).
3. **API Hardening:** `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/v1/*`, correlation IDs, and sliding-window rate limiting (`120/min` API, `20/min` auth/invite).
4. **Error Resilience:** Global React `ErrorBoundary` + standardized FastAPI error envelope `{ error: { code, message, details, correlation_id } }`.

## 3. Running Locally or with Docker
```powershell
# Local Dev
# Terminal 1 (API)
cd gnanova-api; .venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
# Terminal 2 (Web)
cd gnanova-web; npx vite --port 5173

# Docker Compose
docker compose up --build
```

## 4. Before Going Live to External Customers
1. **Multi-replica Rate Limiting:** Replace `SlidingWindowRateLimiter` in `gnanova-api/app/core/rate_limit.py` with Redis-backed limits before scaling past 1 API container.
2. **Backups & PITR:** Enable Supabase Point-in-Time Recovery (PITR) and test a restore drill.
3. **Staging Security Tests:** Run all 9 SQL tests from [DATABASE_SECURITY.md](file:///c:/Users/choud/Downloads/BUSSINESS%20OS/database/DATABASE_SECURITY.md).
4. **Auth Email & Invite SMTP:** Configure custom SMTP in Supabase Auth + transactional email sender for automated invite delivery (currently one-time manual copyable link).
5. **HTTPS & Domains:** Terminate TLS at your reverse proxy / load balancer and restrict `ALLOWED_ORIGINS` + `FRONTEND_BASE_URL` in `gnanova-api/.env` to your real domain.
6. **Secrets:** Rotate keys if ever shared; ensure `.env` remains git-ignored.
7. **Phase SQL:** Run `database/APPLY_PHASE_IMPROVEMENTS.sql` so public demo requests persist. Do **not** re-run full `RLS_POLICIES.sql` on a live project (`42710` duplicate policy). For staging rebuilds, run `database/APPLY_RLS_IDEMPOTENT.sql` first, then `RLS_POLICIES.sql`.
8. **Production process flags:** Set `APP_ENV=production`. OpenAPI `/docs` is disabled and CORS drops `*`, `localhost`, and `127.0.0.1`.

## 5. Known Issues Register
| ID | Area | Status | Notes |
| --- | --- | --- | --- |
| KI-01 | Demo email/CRM | Open | `/public/demo-request` stores the inquiry when `demo_requests` exists; outbound delivery stays simulated. |
| KI-02 | Document extraction | Open | Uploaded files are stored privately. OCR/extraction is not live; missing files show `NO FILE`. |
| KI-03 | Connectors | Open | Bank, WhatsApp, and similar connectors remain labelled simulated until credentials and contracts exist. |
| KI-04 | RFQ / n8n / industry packs | Deferred | Out of current publish scope. |
| KI-05 | Rate limiting | Open | In-memory limiter is single-process only. |
| KI-06 | Seeded documents | Open | Historical seed rows may lack storage objects; UI shows `No file` instead of a fake verified extract. |
| KI-07 | Live RLS re-apply | Guarded | Full `RLS_POLICIES.sql` is not idempotent for named policies. Use the idempotent helper only on staging. |
