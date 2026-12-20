# Gnanova Agentic Business OS — Staging Deployment & Operations Runbook

## 1. Environment Variables (`.env`)

Never commit `.env` files or service keys to source control. Use `.env.example` templates:
- **Backend (`gnanova-api/.env`):**
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`
  - `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` / `GEMINI_API_KEY` (server-side only for LangGraph agents & document extraction)
  - `CORS_ORIGINS` (comma-separated allowed origins, e.g. `http://localhost:5173`)
  - `ENVIRONMENT=staging`
- **Frontend (`gnanova-web/.env`):**
  - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
  - `VITE_API_BASE_URL` (e.g. `http://127.0.0.1:8000` locally or `/api` behind Nginx)

---

## 2. Local & Containerized Staging Startup

### Option A: Docker Compose (Staging-like local stack)
```bash
docker compose up --build -d
```
- `gnanova-web` is served via Nginx (`gnanova-web/nginx.conf`) on port `80` / `8080` and proxies `/api/` to `gnanova-api:8000`.
- `gnanova-api` runs Uvicorn with graceful lifespan startup/shutdown for the pooled Supabase HTTP client and in-process automation scheduler.

### Option B: Local Development
- **Backend:**
  ```powershell
  cd gnanova-api
  .venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
  ```
- **Frontend:**
  ```powershell
  cd gnanova-web
  npm run dev
  ```

---

## 3. Database Migrations & Seed Scripts

1. Apply schema SQL files in `database/` to the dedicated staging Supabase project.
2. Seed synthetic Trading & Distribution demo data using `database/DATABASE_SEED.sql` / `database/FULL_TEST_DATA_SEED.sql` (fictional companies only — never production customer data).
3. Verify RLS policies are enabled on tenant-owned tables before opening staging access.

---

## 4. Health Checks & Monitoring

- **Liveness:** `GET /healthz` → returns `200 OK` when FastAPI is running.
- **Readiness:** `GET /readyz` → verifies Supabase configuration and connectivity.
- **Automation & AI Safety:**
  - Use `POST /api/v1/agents/emergency-stop` (or the UI **Emergency Stop** button) to immediately pause all AI agent execution across the tenant.
  - Check `audit_logs` and `agent_runs` for correlation IDs, latency, and error traces.

---

## 5. Backup & Restore Notes

- Enable daily automated Supabase PostgreSQL backups (PITR recommended for staging/pilot).
- Before running schema migrations, take a manual snapshot/dump via Supabase dashboard or `pg_dump`.
- Private document storage buckets should have versioning enabled and tenant-scoped path prefixes (`{tenant_id}/...`).

---

## 6. Verification Checklist (Pre-Pilot Sign-Off)

- [ ] Backend automated suite passes (`pytest -q`).
- [ ] Frontend typecheck & production build pass (`npm run typecheck && npm run build`).
- [ ] Cross-tenant isolation verified (Tenant A cannot read/write Tenant B records).
- [ ] Maker-Checker verified (creator cannot approve their own quotation/PO/journal/leave).
- [ ] AI Agents capped at L0–L2; high-impact proposals require human approval.

---

## 7. Known MVP Limitations & Future Scope

1. **Industry Packs:** Only **Trading & Distribution** is active in MVP; Manufacturing, Construction, Retail, Education, Healthcare, Professional Services, and Real Estate are planned future packs.
2. **Payroll Execution & Statutory Filings:** HR Payroll computes payroll inputs and reports only; live bank salary disbursement and statutory e-filing are out of MVP scope.
3. **External Payment Gateways:** Banking/payment connectors operate in sandbox/manual verification mode in MVP.
