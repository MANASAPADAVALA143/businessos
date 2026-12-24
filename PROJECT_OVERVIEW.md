# Gnanova Agentic Business OS — Project Overview

**Last Updated:** 2026-12-25  
**Repository:** https://github.com/MANASAPADAVALA143/businessos.git  
**Branch:** `main`  
**Demo Workspace:** `Gnanova Demo Traders Pvt. Ltd.` (`http://localhost:5173/` · API `http://localhost:8000/`)  
**Current Stage:** Strong working MVP / Client Demo Ready (~90% of Doc 1 HR + Sales scope complete; production/infra items listed separately below)

---

## 1. Architecture Summary

| Layer | Stack & Role |
|---|---|
| **Frontend** (`gnanova-web`) | React + Vite + TypeScript + Tailwind + TanStack Query + Recharts |
| **Backend** (`gnanova-api`) | FastAPI + Python + Pydantic + Supabase REST/Auth client |
| **Database & Auth** (`database`) | Supabase PostgreSQL with Row-Level Security (RLS), multi-tenant isolation, audit logs |
| **AI Engine** (`gnanova-api/app/services/langgraph_agent.py`) | LangGraph ReAct agent loop with **Claude Haiku 5.5 (`claude-haiku-5-5`)** default, SSE token streaming, parallel tool execution (`asyncio.gather`), L0–L2 autonomy, Maker-Checker human review queue |
| **Automation** (`n8n/`) | Importable HR & Sales n8n workflow JSONs + built-in in-process asyncio engine |

---

## 2. Role-Based Access Control (10 Roles)

Enforced in `gnanova-api/app/core/rbac_seed.py`, `gnanova-api/app/api/agents.py`, and frontend navigation/command palette:

| Role | Access Scope | AI Agent Chat Access |
|---|---|---|
| **Owner** | Full workspace + Settings + Agent Governance | All agents + Business Orchestrator |
| **Sales Manager** | Sales (approve quotes & convert to SO), Documents | Sales Agent |
| **Salesperson** | Sales (leads, quotes, customers read), Documents | Sales Agent |
| **Procurement Manager** | Procurement, Vendors, Inventory read/receive, Workflows, Documents | Procurement Agent |
| **Warehouse Manager** | Inventory, Pick Lists, Dispatch, Deliveries, Sales Orders/Customers read, Documents | Inventory Agent |
| **Finance Manager** | Finance (Journals, AR/AP, Expenses, Bank), Invoices, Documents | CFO & Collections Agents |
| **HR Manager** | People (Employees, Compensation, Attendance, Leave, Recruitment, Interviews, Payroll), Documents | HR Assistant |
| **Employee** | Self-service HR (read-only employees, leave, attendance, expenses), Documents | None |
| **Approver** | Approvals / Review Queue, Documents, read-only Finance | **None** (review queue only) |
| **Auditor** | Read-only across business records + Audit Logs | None |

---

## 3. Everything Completed & Added

### Priority 0 Fixes
- **Approver AI access / RBAC fix** (`gnanova-api/app/api/agents.py`): CFO & Collections chat now require write permissions (`finance.*.write` / `finance.ar.write`), keeping Approver strictly review-queue-only.
- **Payroll handover duplicate guard** (`gnanova-api/app/api/hr_extensions.py`): Added `Idempotency-Key` header support, `409 PAYROLL_ALREADY_HANDED_OVER` check per period, and real `period_start` / `period_end` bounds via `payroll_period_bounds`.
- **Quotation idempotency** (`gnanova-web/src/features/sales/SalesWorkflows.tsx`): Added `Idempotency-Key` headers on quotation creation and workflow actions (`submit`, `approve`, `convert-to-order`).
- **n8n Workflow Deliverables** (`n8n/`):
  - `n8n/workflows/hr-leave-approval-workflow.json` — Weekday 10:00 AM trigger checking `/api/v1/hr/attendance/summary` and drafting an HR exception digest.
  - `n8n/workflows/sales-lead-followup-workflow.json` — Webhook receiver creating deduplicated leads via `POST /api/v1/sales/leads` and drafting follow-ups via Sales Agent.
  - `n8n/README.md` — Import & env var guide.

### Core Platform
- Multi-tenant Supabase JWT auth, membership/role resolution, RLS, audit logs, security headers, rate limiting, correlation IDs.
- Company onboarding/settings, branches, users & invitations, permissions matrix, audit logs viewer.
- Public landing page, Book a Demo form, login/onboarding flow, role-aware Home dashboard (`roleDashboard.ts`).

### Sales & CRM
- **Dashboard** (`SalesPages.tsx`): Added **Total Leads**, **Monthly Revenue**, and **Overdue Invoices** KPIs; updated **Top Customers by Revenue** to sort by actual invoiced revenue (instead of credit limit).
- **Leads**: Create (with duplicate check), CSV import preview/commit (with address extraction & quote-aware CSV parsing), export, stage updates, convert to customer (no duplicates, propagates address to `customer_addresses`).
- **Lead Edit & Sources**:
  - Backend: `PATCH /api/v1/sales/leads/{lead_id}`, `GET /api/v1/sales/lead-sources`, `POST/PATCH /api/v1/sales/opportunities`.
  - Frontend: Inline **Edit Lead** form in the lead drawer (company, contact, email, phone, value, notes) and tenant lead sources lookup.
- **Quotations** (`SalesWorkflows.tsx`):
  - Line items, tax, validity date, Maker-Checker approval workflow, and convert-to-SO.
  - Configurable **Approval Discount Threshold (%)** inside the Create Quotation modal (replacing hard-coded `10%`).
  - **Preview** button opening a formatted quote preview modal with Terms & Conditions and **Print / Save PDF**.

### Operations, Inventory & Procurement
- **Pick Lists** (`OperationsPages.tsx`): Shows `Products to Pick` (`SKU × Qty`); dropdown excludes orders that already have active Pick Lists (preventing duplicate pick lists).
- **Dispatch** (`OperationsPages.tsx`): `Ship To` preview box with customer name + address; dropdown excludes already-dispatched or actively picking orders; atomic stock deduction on confirm.
- **Deliveries (POD)**, **Stock Adjustments**, **Stock Counts**, **Transfers**, **Returns**.
- **Procurement**: Vendors, Purchase Requisitions (PR), Purchase Orders (PO), Goods Receipt Notes (GRN), supplier invoices, and 3-way match checks.

### Finance
- Balanced double-entry journals (debit = credit validation), approval/posting/reversal.
- Accounts Receivable (AR), Accounts Payable (AP), Expenses, Cash & Bank, customer payment receipts, and financial reports.
- Employee expense approval → Finance handover.

### HR Assistant & Workforce Management
- **HR Dashboard** (`HRPages.tsx`): Total/active employees, **New Joiners (30d)**, present today / attendance %, on leave today, pending leaves, **Pending Expenses** (live `/api/v1/hr/expenses`), open positions, monthly payroll, Department Distribution chart, and **Department-wise Employee Cost (Monthly)** chart.
- **Employees**: Add/edit (including **Work Phone** & **Manager Assignment**), search/filter, CSV import preview/commit, formula-safe CSV export.
- **Attendance**: Daily register, mark attendance, CSV import with duplicate/unknown validation, missing-today alerts, repeated-late flags, department absenteeism.
- **Leave Management**: Apply, balance check, approve/reject with ledger update, duplicate-decision block, **Department Leave Summary** badges, **Calendar View / Table View** toggle, and **Reject Leave Request** modal requiring a real rejection reason.
- **Recruitment & Interviews** (`HRWorkflows.tsx`, `hr_extensions.py`):
  - Job openings, candidates, application stage pipeline.
  - **Interviews API & UI**: `GET /api/v1/hr/interviews`, `POST /api/v1/hr/interviews`, `PATCH /api/v1/hr/interviews/{id}` + **Interviews & Feedback** section with **Schedule Interview** and **Feedback** modals.
- **Payroll Intelligence**: CSV import/validation, exceptions, department cost preview, balanced journal draft handover (no auto-payout), duplicate-period guard + idempotency.
- **HR Policy Q&A** (`POST /api/v1/hr/policy/ask`): Searches `leave_types`, `documents`, and `document_extraction_jobs.extracted_json`, returning extracted snippets and section-level citations (zero fabrication).

### AI Agents Performance & Model Upgrade
- Switched default Anthropic model to **`claude-haiku-5-5`** (`gnanova-api/.env` + `gnanova-api/app/core/config.py`).
- Fixed `thinking={"type": "disabled"}` incompatibility on Sonnet 5.5 (`output_config={"effort": "low"}` for Sonnet/Opus; omitted for Haiku).
- Parallelized authorized read-tool execution in `stream_langgraph_agent` using **`asyncio.gather`** (Orchestrator tool wait cut from ~3.8s → ~1.3s).
- Verified live latency on Haiku 5.5:
  - Plain stream: `ttft=1221ms`, `total=1239ms` (no thinking delay)
  - Tool-call stream: `1196ms`
  - Procurement Agent tool query (`procurement.get_open_prs`): `246ms`

---

## 4. Verification Summary

| Check | Result |
|---|---|
| Backend test suite (`pytest -q`) | ✅ **`63 passed, 0 failed`** |
| Frontend typecheck (`npm run typecheck`) | ✅ Passed |
| Frontend production build (`tsc -b && vite build`) | ✅ Passed |
| n8n workflow JSON validation | ✅ Valid JSON (`hr-leave-approval-workflow.json`, `sales-lead-followup-workflow.json`) |
| Live API smoke test (`127.0.0.1:8000`) | ✅ Health `ok`, `schema=True`, all new endpoints auth-gated (`401`) |
| Live Browser QA (`localhost:5173`) | ✅ **5/5 PASS** (HR Dashboard, Leave Calendar/Reject modal, Recruitment Interviews, Sales Dashboard, Quotations Preview/Threshold), `0` console errors, `92/92` requests `200`/`304` |
| Live DB accuracy cross-check (Procurement Agent) | ✅ **100% exact match** against Supabase `purchase_requisitions` (`T-PR-0001..0006`: 4 open = `₹4,76,720`, `T-PR-0003` converted, `T-PR-0006` draft) |

---

## 5. Key Pushed Commits

- `4c3db0c` — `feat: complete HR/Sales MVP gaps, Haiku 5.5 streaming, parallel tools, and n8n workflows` (37 files, `+3472 / -624`)
- `388f5d1` — `docs: update README with Haiku 5.5, 10-role matrix, n8n workflows, and HR/Sales updates`

---

## 6. Still Remaining (Optional UI / Production Go-Live)

### Extra UI Depth (Post-MVP)
- Opportunities CRUD UI connected to `POST/PATCH /api/v1/sales/opportunities`.
- Dedicated RFQ UI, Chart of Accounts page, item categories & reorder rules UI.
- Attendance correction workflow, monthly attendance export, Excel (`.xlsx`) payroll import & MoM variance report.
- Employee expense receipt attachment & approver comment field.
- Customer contact persons, activity history timeline, profitability & declining-purchase analytics.

### Production / Infrastructure
- Live OCR & malware scanning for uploaded Documents (currently simulated extraction).
- Oracle & Microsoft Dynamics connectors.
- Distributed rate limiter (currently in-memory, single process).
- SMTP automatic invite emails (currently one-time copy link).
- Automated backups / PITR restore drill, TLS / production hosting, monitoring/alerting.
- Expanded Playwright E2E acceptance tests & cleanup of legacy root `src/` duplicate frontend.
