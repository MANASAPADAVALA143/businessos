# Gnanova Agentic Business OS — Project Guide

Clear guide to **what this product is**, **who can do what**, **how work flows**, and **how data moves**.

| | |
|---|---|
| **Demo tenant** | Aster Trading |
| **App** | React + TypeScript (Vite) |
| **Database** | Supabase (Postgres + Auth + RLS) |
| **Automation / AI** | n8n Cloud (`WF01`–`WF06`) |
| **Not used** | LangChain / LangGraph — n8n orchestrates agents |

Also see **[README.md](./README.md)** for Quick Start, architecture diagram, and the 7-role RBAC matrix.

---

## 1. What is this project?

**Gnanova Agentic Business OS** is an **ERP + AI co-pilot** for trading and distribution companies.

You can:

- Manage customers, vendors, items, and stock  
- Run sell-side: Quotation → Sales Order → Dispatch → Invoice → Receipt  
- Run buy-side: Purchase Requisition → PO → GRN → Supplier Bill / 3-way match  
- View journals, AR/AP, and financial reports  
- Ask the AI co-pilot questions; risky actions only run after **Human Review**  

**One line:** real business records live in **Supabase**, AI/automation runs on **n8n**, and the UI is **React**.

---

## 2. Architecture (simple)

```text
┌─────────────────┐     JWT + anon key      ┌──────────────────────┐
│  React App      │ ───────────────────────► │  Supabase            │
│  (Vite / TS)    │ ◄─────────────────────── │  Tables + RLS + RPC  │
│  localhost:5173 │                          └──────────┬───────────┘
└────────┬────────┘                                     │
         │                                              │ service role
         │ webhooks (user JWT where needed)             │ (n8n only)
         ▼                                              ▼
┌─────────────────┐                          ┌──────────────────────┐
│  n8n Cloud      │ ◄── domain_events ───────│  Outbox / RPCs       │
│  WF01 … WF06    │ ── agent runs / OCR ───► │  agent_runs, docs    │
└─────────────────┘                          └──────────────────────┘
```

| Piece | Responsibility |
|--------|----------------|
| **React UI** | Screens, forms, role checks, busy overlay, theme |
| **Supabase** | Source of truth: masters, orders, stock, finance, RLS |
| **RPC functions** | Critical writes (e.g. convert quote → sales order) on the server |
| **n8n** | Ask OS, OCR, HITL execute, demo lead webhook, event bus |

**Important:** the browser only uses the **anon / publishable** key. Never put `service_role` in the frontend or build output.

---

## 3. Who can do what? (7 roles)

After login, the user’s **role** controls which actions are enabled or locked.

| Role | Example user | Can do | Cannot do |
|------|----------------|--------|-----------|
| **Owner / Admin** | Aarav Sharma | Everything: approve, convert, dispatch, journals, AI policies | — |
| **Sales** | Priya Nair | Leads, customers, quotations, convert SO (within policy) | High-level approvals / full finance posting |
| **Procurement** | Vikram Rao | Vendors, PRs, POs | Self-approve own PR (maker-checker) |
| **Warehouse** | Karthik Reddy | Stock, transfers, pick lists, dispatch, GRN | Finance posting / quote approval |
| **Finance Maker** | Sneha Joshi | Draft bills/expenses, limited receipts | Final journal post alone (policy) |
| **Finance Approver** | Rajesh Kulkarni | Approve quotes/PRs/bills, post journals, receipts | Warehouse operations |
| **Auditor** | Meera Iyer | View only (reports, ledgers, AI logs) | Any create / edit / approve / post |

**Maker–Checker:** the user who **submits** a document cannot **approve** it. Another authorized role must approve.

**Auditor:** all write actions are disabled (`GuardedButton` + empty permission map).

---

## 4. App modules (sidebar)

| Module | What you see |
|--------|----------------|
| **Overview** | Command Centre KPIs, 3-way match alerts, tasks |
| **AI Workspace** | Ask Business OS, Human Review Queue, Agent Runs/Policies |
| **Sales & CRM** | Leads, Customers, Quotations, Sales Orders, Invoices, Receipts |
| **Procurement** | PRs, Vendors, POs, GRN, Supplier Bills (3-way) |
| **Inventory** | Items & Stock, Warehouses, Ledger, Transfers |
| **Delivery** | Pick Lists, Shipments |
| **Finance** | AR, AP, Expenses, Banking, Journals, COA, Reports |
| **Workflows** | Approval Inbox, history |
| **Documents** | OCR / extraction queue |
| **Reports & Admin** | Audit / domain events |

URL example: `/app/sales/quotations` — browser refresh restores the same page.

Theme: **Dark** by default; **Light** via header toggle.

---

## 5. Main business flows

### A) Order-to-Cash (sell side) — O2C

```text
Website / WF06 lead
    → CRM Lead
    → Convert to Customer
    → Quotation (+ lines, discount, GST)
    → Submit → Approval Inbox
    → Approver approves (not self)
    → Convert to Sales Order  [rpc_convert_quote_to_order]
    → Stock reserved
    → Pick List → Dispatch
    → Sales Invoice
    → Record Receipt (partial/full)
    → Journal: Bank Dr / AR Cr
```

**Convert rule:** Quote → SO only via **Supabase RPC**. The client does not insert sales orders directly.

**Typical statuses:**

- Quote: `DRAFT` → `SUBMITTED` → `APPROVED` → `CONVERTED`  
- SO: `CONFIRMED` / open → pick/dispatch → `COMPLETED`  
- Invoice: `POSTED` → balance decreases after receipt → `COMPLETED` when paid  

### B) Procure-to-Pay (buy side) — P2P

```text
Purchase Requisition
    → Approval Inbox → Approve
    → Purchase Order
    → Goods Receipt (GRN)  → stock ↑
    → Supplier Bill
    → 3-Way Match (PO vs GRN vs Bill)
    → Match OK / MISMATCH_EXCEPTION (variance ₹)
```

**Demo 3-way match bills:**

- `BILL-00001` → rate variance ~ **₹2,400**  
- `BILL-00002` → qty variance ~ **₹21,000**  

Both should appear on **Supplier Bills** and the Command Centre **3-WAY MATCH** card.

### C) Inventory basics

- **Create item** → `items` + opening `stock_balances`  
- **Stock adjustment** → balance update + `stock_movements` (`ADJUSTMENT` when enum allows)  
- **Reserve** on SO → `reserved_qty` ↑, `available_qty` ↓ (generated column on live DB)  
- **Dispatch** → on-hand ↓, reserve release / `SALES_DISPATCH` movement  
- **GRN** → on-hand ↑, `PURCHASE_RECEIPT` movement  

---

## 6. AI & n8n workflows

| Workflow | When | What it does |
|----------|------|----------------|
| **WF01** | Events outbox | Processes `domain_events` (e.g. `invoice.created`) → audit / bus |
| **WF02** | Ask Business OS | Live ERP snapshot + AI summary; read-only → **COMPLETED**; action draft → **AWAITING_APPROVAL** |
| **WF03** | Documents | OCR / extraction → `NEEDS_REVIEW` / `VERIFIED` / `QUEUED` |
| **WF05** | Human Review Queue | After approve/reject, executes proposed L2 action (no autonomous send) |
| **WF06** | Book a Demo / website | Lead → `leads` table (CRM Leads screen) |

### Ask Business OS behaviour

1. User enters a prompt → app calls the **WF02** webhook (user JWT).  
2. n8n verifies the user → starts an agent run (Supabase RPC).  
3. AI uses **only live snapshot** numbers (must not invent facts).  
4. **Read-only** (“Summarize overdue…”) → status **`COMPLETED`**.  
5. **Action** (“Prepare a payment reminder draft…”) → **`AWAITING_APPROVAL`** + Human Review Queue.  
6. Manager approves/rejects via **WF05** → immutable audit trail.

**Autonomy limits:** AI must not autonomously execute payments, final journals, payroll, or tax filing.

---

## 7. Data flow (end-to-end)

```mermaid
flowchart LR
  User[User in React UI] --> API[Supabase REST / RPC]
  API --> DB[(Postgres tables)]
  API --> RLS[RLS policies]
  User --> N8N[n8n webhooks]
  N8N --> RPC2[n8n_* RPCs]
  RPC2 --> DB
  DB --> Outbox[domain_events]
  Outbox --> WF01[WF01 Event Bus]
  User --> Ask[WF02 Ask OS]
  Ask --> Runs[agent_runs / agent_approvals]
  Runs --> HITL[Human Review]
  HITL --> WF05[WF05 Execute]
  WF05 --> DB
```

### Important tables

| Area | Tables |
|------|--------|
| Masters | `customers`, `vendors`, `items`, `warehouses`, `chart_of_accounts` |
| CRM | `leads` |
| Sales | `quotations`, `quotation_lines`, `sales_orders`, `sales_order_lines`, `sales_invoices`, `receipts` |
| Stock | `stock_balances`, `stock_movements`, `stock_reservations` |
| Buy | `purchase_requisitions`, `purchase_orders`, `goods_receipts`, `supplier_invoices` |
| Finance | `journal_entries`, `journal_lines` |
| Workflow | `workflow_instances`, `approval_tasks` |
| AI / docs | `agent_runs`, `agent_approvals`, `documents`, `extraction_jobs` |
| Audit | `domain_events` |

---

## 8. Finance (simple rules)

- Every posted journal: **SUM(debit) = SUM(credit)**  
- Typical customer receipt entry:  
  - **Dr** `1100` Bank  
  - **Cr** `1200` Accounts Receivable  
- Receipts must **not** credit `5100` COGS  

Reports (AR Ageing, AP Ageing, Expenses, Banking, Trial Balance / P&L) should reconcile to underlying invoices, bills, and receipts.

---

## 9. Security (short)

1. **RLS** — no data leak outside the tenant (Aster Trading).  
2. **RBAC** — UI permissions + role capabilities.  
3. **Maker–Checker** — self-approve blocked.  
4. **RPC for critical paths** — convert quote, selected posts.  
5. **No `service_role` in `src/` or `dist/`**.  
6. AI mutations only through **HITL**.

---

## 10. Local run

```bash
npm install
npm run dev
```

Open: `http://localhost:5173`

`.env` keys (use your project values; copy from `.env.example`):

- `VITE_SUPABASE_URL`  
- `VITE_SUPABASE_ANON_KEY`  
- `VITE_N8N_AGENT_WEBHOOK_URL` (WF02)  
- `VITE_N8N_DOC_EXTRACT_WEBHOOK_URL` (WF03)  
- `VITE_N8N_EXECUTE_AGENT_WEBHOOK_URL` (WF05)  
- `VITE_N8N_DEMO_WEBHOOK_URL` (WF06)  

If Supabase URL/key are empty → **Local Stateful Demo Mode** (seeded data in `localStorage`, not live DB).

Checks:

```bash
npx tsc --noEmit
npm run build
```

SQL go-live fixes live under `supabase/migrations/` (run in Supabase SQL Editor), for example:

- `doc_status` → `CONFIRMED`, `CONVERTED`  
- `stock_movement_type` → `ADJUSTMENT`  

Enum `ALTER TYPE` cannot be done with the anon key alone.

---

## 11. Folder map (developers)

| Path | Purpose |
|------|---------|
| `src/pages/app/` | Screens (Sales, Finance, AI, …) |
| `src/services/store.tsx` | App state, actions, live writes |
| `src/services/engine.ts` | Business engine + RPC convert / finance helpers |
| `src/services/supabaseDataLoader.ts` | Live tables → UI model |
| `src/services/n8nWebhookClient.ts` | WF02 / 03 / 05 / 06 calls |
| `src/lib/rbac.ts` | Roles & permissions |
| `src/config/rbac.ts` | Routes & capabilities |
| `src/theme/` | Dark / Light |
| `supabase/migrations/` | Live DB fixes / RLS |

---

## 12. 10-minute client demo (click path)

1. Login (Owner) → Aster Trading, Live Supabase  
2. Toggle Light / Dark  
3. Overview → **3-WAY MATCH** card (`BILL-00001` / `BILL-00002`)  
4. Sales → Leads (WF06 demo lead) → Customers  
5. Quotations → approve → **Convert to SO** (RPC)  
6. Delivery → Pick / Dispatch  
7. Invoices → Record Receipt → balance decreases  
8. Procurement → Supplier Bills variances  
9. Ask Business OS → summarize overdue + low stock → **COMPLETED**  
10. Human Review Queue → L2 draft with non-zero ₹ → approve/reject  
11. Documents queue + Reports / domain events **PROCESSED**

---

## 13. One-line summary

**Gnanova = React UI + Supabase as source of truth + n8n AI/automation**, where business documents live in real tables, approvals follow maker-checker, and AI only recommends or drafts — every risky step stays with a human.

---

*Last verified against the Aster Trading live demo (Supabase project `ivslqwdoywifhxmqhjlw`) during go-live QA.*
