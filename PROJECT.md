# Gnanova Agentic Business OS — Project Guide

Simple guide to understand **what this project is**, **who can do what**, **how work flows**, and **how data moves**.

**Demo tenant:** Aster Trading  
**App:** React + TypeScript (Vite)  
**Database:** Supabase (Postgres + Auth + RLS)  
**Automation / AI:** n8n Cloud (WF01–WF06)  
**Not used:** LangChain / LangGraph in the product architecture (n8n orchestrates agents)

---

## 1. Ye project kya hai?

**Gnanova Agentic Business OS** ek trading / distribution company ke liye **ERP + AI co-pilot** hai.

Isme aap:

- Customers, vendors, items, stock manage karte ho  
- Quotation → Sales Order → Dispatch → Invoice → Receipt (sell side)  
- Purchase Requisition → PO → GRN → Supplier Bill / 3-way match (buy side)  
- Journals, AR/AP, reports dekhte ho  
- AI se questions poochhte ho; risky actions **Human Review** se hi chalte hain  

Ek line mein: **real business records Supabase mein**, **AI/automation n8n se**, **UI React se**.

---

## 2. Simple architecture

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

| Piece | Kaam |
|--------|------|
| **React UI** | Screens, forms, role checks, busy overlay, theme |
| **Supabase** | Source of truth: masters, orders, stock, finance, RLS |
| **RPC functions** | Critical writes (e.g. convert quote → SO) server pe |
| **n8n** | AI ask, OCR, HITL execute, demo lead webhook, event bus |

**Important:** Browser mein sirf **anon key** hota hai. `service_role` kabhi frontend / build mein nahi hona chahiye.

---

## 3. Kaun kya kar sakta hai? (7 roles)

Login ke baad user ka **role** decide karta hai ki buttons enable hain ya lock.

| Role | Example user | Kar sakta hai | Nahi kar sakta |
|------|----------------|---------------|----------------|
| **Owner / Admin** | Aarav Sharma | Sab kuch: approve, convert, dispatch, journals, AI policies | — |
| **Sales** | Priya Nair | Leads, customers, quotations, convert SO (policy ke under) | High approvals / full finance post |
| **Procurement** | Vikram Rao | Vendors, PR, PO | Apni hi PR khud approve (maker-checker) |
| **Warehouse** | Karthik Reddy | Stock, transfers, pick lists, dispatch, GRN | Finance post / quote approve |
| **Finance Maker** | Sneha Joshi | Draft bills/expenses, receipts (limited) | Final journal post alone (policy) |
| **Finance Approver** | Rajesh Kulkarni | Approve quotes/PRs/bills, post journals, receipts | Warehouse ops |
| **Auditor** | Meera Iyer | Sirf dekhna (reports, ledgers, AI logs) | Koi create / edit / approve / post |

**Maker–Checker rule:** Jo user document **submit** karta hai, wahi user usko **approve** nahi kar sakta. Doosra authorized role chahiye.

**Auditor:** saari write actions disabled (`GuardedButton` + empty permissions).

---

## 4. App mein modules (sidebar)

| Module | Kya dikhta hai |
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

URL example: `/app/sales/quotations` — refresh (`Ctrl+R`) pe wahi page wapas aata hai.

Theme: **Dark** default, **Light** toggle header se.

---

## 5. Main business flows (kaise kaam karta hai)

### A) Order-to-Cash (bechna) — O2C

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

**Convert rule:** Quote → SO sirf **Supabase RPC** se. Client apne se SO insert nahi karta.

**Statuses (simple):**

- Quote: `DRAFT` → `SUBMITTED` → `APPROVED` → `CONVERTED`  
- SO: often `CONFIRMED` / open → pick/dispatch → `COMPLETED`  
- Invoice: `POSTED` → receipt ke baad balance ↓ → `COMPLETED` jab paid  

### B) Procure-to-Pay (kharidna) — P2P

```text
Purchase Requisition
    → Approval Inbox → Approve
    → Purchase Order
    → Goods Receipt (GRN)  → stock ↑
    → Supplier Bill
    → 3-Way Match (PO vs GRN vs Bill)
    → Match OK / MISMATCH_EXCEPTION (variance ₹)
```

**3-way match demo bills:**

- `BILL-00001` → rate variance ~ **₹2,400**  
- `BILL-00002` → qty variance ~ **₹21,000**  

Dono **Supplier Bills** screen aur **Command Centre** card pe dikhne chahiye.

### C) Inventory basics

- **Item create** → `items` + opening `stock_balances`  
- **Stock adjustment** → balance update + `stock_movements` (type `ADJUSTMENT` jab enum allow kare)  
- **Reserve** on SO → `reserved_qty` ↑, `available_qty` ↓ (generated column live pe)  
- **Dispatch** → on-hand ↓, reserve release / movement `SALES_DISPATCH`  
- **GRN** → on-hand ↑, movement `PURCHASE_RECEIPT`  

---

## 6. AI & n8n workflows (simple)

| Workflow | Kab | Kya karta hai |
|----------|-----|----------------|
| **WF01** | Events outbox | `domain_events` process (e.g. `invoice.created`) → audit / bus |
| **WF02** | Ask Business OS | Live ERP snapshot + AI summary; read-only → **COMPLETED**; action draft → **AWAITING_APPROVAL** |
| **WF03** | Documents | OCR / extraction → `NEEDS_REVIEW` / `VERIFIED` / `QUEUED` |
| **WF05** | Human Review Queue | Approve/Reject ke baad proposed L2 action execute (autonomous send nahi) |
| **WF06** | Book a Demo / website | Lead → `leads` table (CRM Leads screen) |

### Ask Business OS behaviour

1. User prompt likhta hai → app **WF02** webhook call karti hai (user JWT).  
2. n8n user verify karta hai → agent run start (Supabase RPC).  
3. AI **sirf live snapshot** numbers use kare (invent na kare).  
4. **Read-only** (“Summarize overdue…”) → status **`COMPLETED`**.  
5. **Action** (“Prepare payment reminder draft…”) → **`AWAITING_APPROVAL`** + Human Review Queue.  
6. Manager **WF05** se approve/reject → audit trail.

**Autonomy:** payments, final journals, payroll, tax file — AI khud execute nahi karti.

---

## 7. Data flow (end-to-end picture)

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

### Important tables (yaad rakhne layak)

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

## 8. Finance (simple)

- Har posted journal: **SUM(debit) = SUM(credit)**  
- Customer receipt typical entry:  
  - **Dr** `1100` Bank  
  - **Cr** `1200` Accounts Receivable  
- COGS `5100` receipt pe credit nahi hona chahiye  

Reports: AR Ageing, AP Ageing, Expenses, Banking, Trial Balance / P&L — underlying invoices/bills/receipts se.

---

## 9. Security (short)

1. **RLS** — tenant (`Aster Trading`) ke bahar data leak nahi.  
2. **RBAC** — UI permissions + role capabilities.  
3. **Maker–Checker** — self-approve blocked.  
4. **RPC for critical paths** — convert quote, some posts.  
5. **No service_role in `src/` or `dist/`**.  
6. AI mutations sirf **HITL** ke through.

---

## 10. Local run

```bash
cd gnanova-business-os
npm install
npm run dev
```

Open: `http://localhost:5173`

`.env` (example keys — project ke apne values):

- `VITE_SUPABASE_URL`  
- `VITE_SUPABASE_ANON_KEY`  
- `VITE_N8N_AGENT_WEBHOOK_URL` (WF02)  
- `VITE_N8N_DOC_EXTRACT_WEBHOOK_URL` (WF03)  
- `VITE_N8N_EXECUTE_AGENT_WEBHOOK_URL` (WF05)  
- `VITE_N8N_DEMO_WEBHOOK_URL` (WF06)  

Agar Supabase URL/key empty ho → local demo/seed mode (live DB nahi).

Useful checks:

```bash
npx tsc --noEmit
npm run build
```

SQL fixes (agar live enum missing ho) `supabase/migrations/` mein hain, jaise:

- `doc_status` → `CONFIRMED`, `CONVERTED`  
- `stock_movement_type` → `ADJUSTMENT`  

Supabase SQL Editor mein run karo (anon key se enum ALTER nahi hota).

---

## 11. Folder map (developers)

| Path | Purpose |
|------|---------|
| `src/pages/app/` | Screens (Sales, Finance, AI, …) |
| `src/services/store.tsx` | App state, actions, live writes |
| `src/services/engine.ts` | Business engine + RPC convert / finance helpers |
| `src/services/supabaseDataLoader.ts` | Live tables → UI model |
| `src/services/n8nWebhookClient.ts` | WF02/03/05/06 calls |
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
5. Quotations → approve story → **Convert to SO** (RPC)  
6. Delivery → Pick / Dispatch  
7. Invoices → Record Receipt → balance ↓  
8. Procurement → Supplier Bills variances  
9. Ask Business OS → summarize overdue + low stock → **COMPLETED**  
10. Human Review Queue → L2 draft non-zero ₹ → approve/reject  
11. Documents queue + Reports / domain events **PROCESSED**

---

## 13. One-line summary

**Gnanova = React UI + Supabase truth + n8n AI/automation**, jahan business documents real tables mein rehte hain, approvals maker-checker se hote hain, aur AI sirf recommend / draft karti hai — final risky step hamesha human se.

---

*Last verified against Aster Trading live demo (Supabase `ivslqwdoywifhxmqhjlw`) during go-live QA.*
