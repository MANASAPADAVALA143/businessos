# Gnanova Agentic Business OS — Trading & Distribution ERP

AI-powered **Trading / Distribution Business Operating System** built with **React 18**, **TypeScript**, **Tailwind CSS**, **Supabase (Auth, PostgreSQL, RLS, Atomic RPCs)**, and **n8n Cloud Workflows (`WF01`–`WF06`)**.

**Demo tenant:** Aster Trading & Distribution  
**Deep product guide:** [PROJECT.md](./PROJECT.md) (roles, O2C/P2P flows, data tables, demo script)

---

## Architecture

```mermaid
flowchart LR
    UI["React + TypeScript SPA<br/>(7-Role RBAC + Dark/Light)"] -->|"Supabase Auth + RLS<br/>Reads / Writes / RPCs"| SB["Supabase PostgreSQL<br/>(masters, quotes, SO, stock,<br/>invoices, journals, approvals)"]
    UI -->|"JWT-authenticated webhooks<br/>(prompt / OCR / HITL / demo lead)"| N8N["n8n Cloud<br/>(WF02, WF03, WF05, WF06)"]
    SB -->|"domain_events outbox"| WF01["WF01 Event Bus"]
    N8N -->|"n8n_* RPCs + service role<br/>agent_runs / extractions / leads"| SB
    WF01 -->|"PROCESSED audit"| SB
    UI -->|"rpc_convert_quote_to_order<br/>rpc_record_customer_receipt …"| SB
```

- **Supabase = source of truth:** Customers, vendors, items, quotations, sales orders, stock balances/reservations, GRNs, supplier bills, journals, approvals, agent runs, and domain events live in Postgres with tenant RLS.
- **Critical writes via RPC:** Quote → Sales Order uses `rpc_convert_quote_to_order` (no client-side SO insert fallback). Receipts/postings use finance RPCs / balanced journal lines where configured.
- **Maker–Checker SoD:** Document initiator cannot self-approve (Approval Inbox). Finance Approver / Owner must approve.
- **Human-gated AI (L2):** Read-only Ask OS answers finish **`COMPLETED`**. Draft actions (reminders, PR drafts) go to **Human Review Queue** → **WF05** execute/reject with audit. No autonomous payments / final journals / payroll.
- **Client secrets:** Browser ships only the **anon / publishable** key. Never commit `service_role` or real `.env` values.

---

## Quick Start (Client Setup)

1. **Install dependencies:**

   ```powershell
   npm install
   ```

2. **Database setup (Supabase SQL Editor):**  
   Apply go-live migrations in order (idempotent enum / RLS fixes used on Aster Trading):

   - `supabase/migrations/20260313_fix_purchase_requisitions_columns.sql`
   - `supabase/migrations/20261214_fix_child_table_rls.sql`
   - `supabase/migrations/20261214_fix_doc_status_confirmed.sql`
   - `supabase/migrations/20261214_fix_doc_status_converted.sql`
   - `supabase/migrations/20261214_fix_stock_movement_adjustment.sql`

3. **Configure `.env` (copy from `.env.example`):**

   ```env
   VITE_SUPABASE_URL=https://your-project-ref.supabase.co
   VITE_SUPABASE_ANON_KEY=your-supabase-publishable-or-anon-key

   VITE_N8N_AGENT_WEBHOOK_URL=https://your-n8n-instance.app.n8n.cloud/webhook/WF02
   VITE_N8N_DOC_EXTRACT_WEBHOOK_URL=https://your-n8n-instance.app.n8n.cloud/webhook/WF03
   VITE_N8N_EXECUTE_AGENT_WEBHOOK_URL=https://your-n8n-instance.app.n8n.cloud/webhook/WF05
   VITE_N8N_DEMO_WEBHOOK_URL=https://your-n8n-instance.app.n8n.cloud/webhook/WF06
   ```

   Leave Supabase URL/key empty to run **Local Stateful Demo Mode** (seeded Aster Trading in `localStorage`).

4. **Managed n8n engine (`WF01`–`WF06`):**

   | Workflow | Purpose |
   | :--- | :--- |
   | **WF01** | Domain event outbox / event bus (`invoice.created`, `goods_receipt.posted`, …) |
   | **WF02** | Ask Business OS co-pilot (live ERP snapshot → summary / L2 draft) |
   | **WF03** | Document OCR / extraction queue |
   | **WF05** | Human Review Queue execute / reject |
   | **WF06** | Website “Book a Demo” → CRM Leads |

   Production n8n graphs stay on the managed n8n Cloud instance; this repo is the **client frontend + SQL fixes**.

5. **Run development server & checks:**

   ```powershell
   npm run dev
   npx tsc --noEmit
   npm run build
   ```

6. **Open app:** [http://localhost:5173](http://localhost:5173)

---

## 7-Role Trading ERP RBAC Matrix

| Capability / Domain | `OWNER_ADMIN` | `SALES` | `PROCUREMENT` | `WAREHOUSE` | `FINANCE_MAKER` | `FINANCE_APPROVER` | `AUDITOR` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Role meaning** | Full control | CRM & quotes | Buy-side docs | Stock & dispatch | Draft finance | Approve & post | Read-only |
| Command Centre / KPIs | Full | View | View | View | View | View | View |
| Leads → Customers | Full | **Full** | — | — | — | — | Read |
| Quotations (create/submit) | Full | **Full** | — | — | — | — | Read |
| Quote / PR approve (inbox) | **Yes** | No (SoD) | No (SoD) | — | — | **Yes** | No |
| Convert quote → SO (RPC) | **Yes** | Policy | — | — | — | — | No |
| Pick / Dispatch / Ship | Full | — | — | **Full** | — | — | Read |
| PR / PO / GRN | Full | — | **Write** | GRN | — | Approve PR | Read |
| Supplier bills / 3-way match | Full | — | View | — | Draft | **Approve** | Read |
| Sales invoice / receipt | Full | Limited | — | — | Draft/receipt | **Post/receipt** | Read |
| Journals (balanced Dr=Cr) | Full | — | — | — | Draft | **Post** | Read |
| Ask Business OS (WF02) | **Yes** | Yes | Yes | Yes | Yes | Yes | Ask* |
| Human Review Queue (WF05) | **Approve** | — | — | — | — | **Approve** | Read |
| AI policies / admin | **Yes** | — | — | — | — | — | — |
| Any write / approve / post | Yes | Scoped | Scoped | Scoped | Scoped | Scoped | **Blocked** |

\*Auditor may view AI logs; write/approve actions remain disabled via `GuardedButton` + empty permission map.

**Demo personas (Aster Trading):** Aarav (Owner), Priya (Sales), Vikram (Procurement), Karthik (Warehouse), Sneha (Finance Maker), Rajesh (Finance Approver), Meera (Auditor).

---

## Core Business Flows

### Order-to-Cash (O2C)

```text
WF06 Lead → Customer → Quotation → Submit → Approval Inbox
  → Approve (not self) → rpc_convert_quote_to_order → Stock reserve
  → Pick / Dispatch → Sales Invoice → Record Receipt
  → Journal: Dr 1100 Bank / Cr 1200 AR
```

### Procure-to-Pay (P2P)

```text
PR → Approval → PO → GRN (stock ↑) → Supplier Bill
  → 3-Way Match (PO vs GRN vs Bill)
  → MATCHED or MISMATCH_EXCEPTION (e.g. BILL-00001 ₹2,400 / BILL-00002 ₹21,000)
```

---

## Key Repository Contents

| Path | Purpose |
| :--- | :--- |
| `src/` | React 18 + TypeScript ERP UI (pages, store, engine, RBAC, theme) |
| `src/lib/rbac.ts` | 7-role permission map + demo users |
| `src/services/engine.ts` | Business engine + live RPC convert / reservation backfill |
| `src/services/supabaseDataLoader.ts` | Live Supabase → UI domain model |
| `src/services/n8nWebhookClient.ts` | WF02 / WF03 / WF05 / WF06 client |
| `supabase/migrations/` | Go-live SQL (enums, RLS, PR columns) |
| `PROJECT.md` | Full client-friendly product & dataflow guide |
| `.env.example` | Required env placeholders (no secrets) |

---

## Security Notes

1. **RLS** scopes every business table to the active tenant (Aster Trading demo UUID).  
2. **RBAC** gates buttons/routes; Auditor is hard read-only.  
3. **Maker–Checker** blocks self-approval on quotes/PRs/workflows.  
4. **RPC-only convert** for quote → SO; stock reservation reconciled after convert.  
5. **No `service_role` in `src/` or build output.**  
6. AI never autonomously releases payments or posts unrestricted journals.

---

## 10-Minute Client Demo

1. Login as Owner → confirm **Live Supabase** + Aster Trading  
2. Toggle **Light / Dark**  
3. Overview → **3-WAY MATCH** card  
4. Leads (WF06) → Customers  
5. Quotation → Approve → **Convert to SO**  
6. Delivery pick/dispatch → Invoice → **Record Receipt**  
7. Supplier Bills variances  
8. Ask Business OS → *Summarize overdue invoices and low-stock SKUs* → **COMPLETED**  
9. Human Review Queue → non-zero ₹ L2 draft  
10. Documents + domain events **PROCESSED**

---

## License / Handover

Client handover package for **Gnanova Agentic Business OS**.  
For walkthrough detail, tables, and module map, open **[PROJECT.md](./PROJECT.md)**.
