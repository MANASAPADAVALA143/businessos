# Gnanova Agentic Business OS

Gnanova is one business system for a trading and distribution company. Sales, purchasing, warehouse stock, accounts, HR, approvals, and documents live in the same place.

Every user sees only the work their role allows. AI can help the team, but it cannot change money, stock, or approvals on its own. A person still reviews those actions.

**Demo company:** Gnanova Demo Traders  
**Current stage:** local client demo. This is not a public go-live build yet.

---

## What a client can see

| Area | What it does |
|---|---|
| Home | Role-aware company snapshot: sales, invoices, stock, approvals, and charts |
| Sales | Leads (edit, CSV import/export, dedupe), lead sources, opportunities API, quotations (configurable discount threshold, printable PDF preview), orders, invoices, and follow-ups |
| Procurement | Purchase requests, purchase orders, GRNs, supplier invoices, and 3-way match checks |
| Inventory & Ops | Products, warehouses, stock movements, transfers, adjustments, counts, pick lists (SKU × Qty), dispatch (`Ship To` address), deliveries (POD), and returns |
| Finance | Balanced double-entry journals, AR/AP, expenses, cash & bank, receipts, and reports |
| People (HR) | HR dashboard KPIs (+ new joiners, pending expenses, department cost chart), employees (CSV import/export, phone & manager edit), attendance exceptions, leave calendar & rejection reasons, recruitment with interview scheduling & feedback, payroll validation & idempotent finance handover |
| Approvals | Maker-checker queue. The requester cannot approve their own request |
| Documents | Private company files and extraction review queue |
| AI Assistants | Domain-scoped LangGraph agents (Orchestrator, Sales, Procurement, Inventory, CFO, Collections, HR, Documents) with parallel tool execution, streaming responses, and human review for L2 drafts |
| Settings | Company profile, branches, users & roles, permissions matrix, integrations, and audit logs |

Two companies cannot see each other’s data.

---

## How access works

1. The user signs in.
2. The system checks the company and the user’s role.
3. The left menu shows only the modules that role can open.
4. Important actions go to Approvals.
5. Stock and accounts are saved in ledgers.
6. Important actions are written to the audit log.

| Role | Typical access |
|---|---|
| Owner | Full company workspace, including Business Orchestrator & agent governance |
| Sales Manager | Sales (approve quotes & convert to SO), documents, Sales AI Agent |
| Salesperson | Sales (leads, quotes, customers read), documents, Sales AI Agent |
| Procurement Manager | Procurement, vendors, inventory read/receive, workflows, documents, Procurement AI Agent |
| Warehouse Manager | Inventory, pick lists, dispatch, deliveries, sales orders/customers read, documents, Inventory AI Agent |
| Finance Manager | Finance (journals, AR/AP, expenses, bank), invoices, documents, CFO & Collections AI Agents |
| HR Manager | People (employees, compensation, attendance, leave, recruitment, interviews, payroll), documents, HR AI Assistant |
| Employee | Self-service HR views (employees, leave, attendance, expenses read) and documents |
| Approver | Approval/review queue, documents, read-only Finance views (**no** domain AI chat agents) |
| Auditor | Read-only view across business records and audit logs |

If a role opens a page they are not allowed to use, the screen shows **This role cannot open this module**.

---

## How to open the local demo

You need two terminals. Keep both running.

**Terminal 1 — API**

```powershell
cd gnanova-api
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Web**

```powershell
cd gnanova-web
npx vite --port 5173
```

Then open [http://localhost:5173](http://localhost:5173).

On the login page:

- Use **Owner Demo Login** to see the full company.
- Use **Test by role** to see limited access.
- Sign out before switching roles.

Passwords are not written in this README.

Health check: [http://127.0.0.1:8000/api/v1/health](http://127.0.0.1:8000/api/v1/health) should return `"status":"ok"`.

---

## What is live, and what is still simulated

**Live in the local demo**

- Sign-in, 10-role RBAC, tenant isolation (Supabase RLS), and audit logging
- End-to-end Order-to-Cash (Lead → Customer → Quotation → Sales Order → Pick List → Dispatch → Invoice → Receipt) and Procure-to-Pay basics
- HR operations including leave calendar/rejection reasons, interviews & feedback, and duplicate-safe payroll handover (`Idempotency-Key` + period guard)
- Governed LangGraph AI agents with **Claude Haiku 5.5 (`claude-haiku-5-5`)** default, SSE streaming, parallel tool execution (`asyncio.gather`), L0–L2 autonomy, and human review queue
- Importable **n8n** workflow definitions in [`n8n/workflows/`](./n8n/README.md) (HR attendance alert & Sales lead follow-up)

**Still simulated or not public-ready**

- Email, WhatsApp, bank feed, Oracle/Dynamics connectors, Excel (`.xlsx`) import, and live document OCR/malware scanning
- Public internet hosting, distributed rate limiter, and automated backups/PITR drill
- Automatic invite emails (invites currently use a one-time copy link)

If a feature is simulated, say so in the client meeting.

---

## Verification

Latest local checks:

```powershell
# Backend tests (gnanova-api)
.\.venv\Scripts\python.exe -m pytest -q   # 63 passed

# Frontend typecheck & production build (gnanova-web)
npm run typecheck
npm run build
```

---

## Project folders

| Folder | Purpose |
|---|---|
| `gnanova-web` | React + Vite + TypeScript frontend |
| `gnanova-api` | FastAPI + LangGraph backend |
| `database` | Supabase schema, RLS security rules, and seed SQL |
| `n8n` | Importable HR and Sales n8n workflow JSON files & setup guide |

There are two local settings files because there are two apps:

- `gnanova-web/.env` — public website settings
- `gnanova-api/.env` — private server keys

Do not upload either `.env` file. GitHub only needs the `.env.example` templates.

---

## First-time setup

1. Copy `gnanova-api/.env.example` to `gnanova-api/.env` and add your own keys.
2. Copy `gnanova-web/.env.example` to `gnanova-web/.env` and add your own keys.
3. Apply the SQL files in `database/` to the Supabase project.
4. Install frontend packages with `npm install` inside `gnanova-web`.
5. Start the API and the website as shown above.

---

## More guides

- [n8n/README.md](./n8n/README.md) — importing the HR and Sales n8n workflows
- [SELF_TEST.md](./SELF_TEST.md) — module-by-module local checks
- [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) — what is still needed before public launch
