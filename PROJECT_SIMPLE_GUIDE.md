# Gnanova Agentic Business OS — Complete Simple Guide (Hinglish)

Ye guide isliye banayi gayi hai taaki aap **poore project ke har tab, har feature, aur har business flow** ko aasani se samajh sakein aur kisi bhi client, interviewer, ya team member ko simple shabdon mein explain kar sakein.

---

## 1. Ek Minute Mein Project Pitch (Kisi ko bhi kaise samjhayein?)

> **"Gnanova Agentic Business OS ek multi-tenant ERP + AI Business Operating System hai jo Trading & Distribution businesses ke liye bana hai. Ismein Sales & CRM, Procurement, Inventory & Delivery, Double-Entry Finance, HR, Documents, aur Approvals sab ek hi jagah connected hain — aur inke upar governed AI Assistants kaam karte hain jo live database check karke sirf drafts banate hain, lekin koi bhi bada kaam (payment, PO, journal posting) bina human approval ke nahi hota."**

### Core Architecture (Behind the Scenes)
- **Frontend:** React + TypeScript + Tailwind CSS (`gnanova-web`)
- **Backend:** Python + FastAPI (`gnanova-api`)
- **Database & Auth:** PostgreSQL + Supabase Auth + **Row-Level Security (RLS)** (har company/tenant ka data strictly isolated rehta hai)
- **AI Engine:** LangGraph-based specialist agents with **L0–L2 Autonomy** (Read → Recommend → Prepare Draft; high-impact actions hamesha **Human Review Queue** mein jaate hain)
- **Automation:** Built-in in-process Outbox & Scheduler (`automation_engine.py`, without n8n) jo low-stock, overdue invoices, aur scheduled checks run karta hai.

---

## 2. Sidebar Ke Saare Tabs (Step-by-Step Breakdown)

---

### Tab 1: `Home` (`/`) — Business Command Centre
**1-Line Pitch:** Poore business ka **Live Control Room** — owner 10 second mein dekh sakta hai ki aaj kitni bikri hui, kitna paisa lena baaki hai, kitna stock hai, aur kya approve karna hai.

- **Top Bar (Har page par common):**
  - **Company Switcher:** Multi-tenant workspace switch karne ke liye (jaise `Gnanova Demo Traders`).
  - **Global Search (`Ctrl + K`):** Kisi bhi module, customer, lead, ya invoice par turant jump karne ke liye.
  - **`Live DB` + Notifications + Profile:** Live backend connection aur user role dikhata hai.
  - **Quick Actions:** `+ New Lead` aur `Approvals` queue shortcut.
- **Top 6 Live KPI Cards (Sab clickable hain):**
  1. **Invoiced Revenue:** Total kitne ₹ ke sales bills bane aur kitna % payment collect hua.
  2. **Sales Orders:** Total customer orders aur kitne confirmed hain.
  3. **Outstanding AR:** Customers se kitna paisa lena baaki hai (`Accounts Receivable`) aur kitne bills overdue hain.
  4. **Inventory Value:** Warehouse mein total kitne ₹ ka stock rakha hai, kitne SKUs hain, aur kitne low-stock hain.
  5. **Pending Approvals:** Kitni requests Maker-Checker approval queue mein ruki hain.
  6. **Purchase Orders:** Vendors ko diye gaye POs aur kitne open/pending hain.
- **Trading & Distribution Flow (Middle Strip):**  
  Ek line mein poora Order-to-Cash funnel:  
  `Leads` → `Quotations` → `Sales Orders` → `Invoices` → `Collected`
- **2 Live Charts:**
  - **Invoiced vs. Collected (Bar Chart):** Mahine ke hisaab se billing vs. actual cash collection.
  - **Inventory Value by Category (Donut Chart):** Kis product category mein kitna paisa/stock laga hai.

---

### Tab 2: `Approvals` (`/approvals`) — Control & Governance Centre
**1-Line Pitch:** Koi bhi bada ya risky decision bina authorized manager/owner ki permission ke pass nahi ho sakta (**Maker-Checker Rule**: request banane wala khud approve nahi kar sakta).

**4 Sub-Tabs:**
1. **`Approval Queue` (`/approvals`):** Pending, Approved, Rejected, aur All requests. Har pending item par **Approve**, **Reject**, ya **Delegate (`→`)** kar sakte hain.
   - **Kis tarah ki requests yahan aati hain?**
     - `quotation`: Jab sales discount policy limit se zyada ho.
     - `purchase_order`: Jab vendor PO approval threshold par ho.
     - `journal_entry`: Jab finance maker koi manual accounting entry post karne bheje.
     - `leave_request`: Jab employee chhutti (leave) apply kare.
2. **`My Tasks` (`/tasks`):** User ke khud ke assigned operational tasks aur reminders.
3. **`Workflows` (`/workspace/workflows`):** Company ke approval rules configure karne ke liye (kaunse amount/module par kis role ka approval lagega).
4. **`Notifications` (`/notifications`):** Low-stock alerts, overdue invoice alerts, aur automation run updates.

---

### Tab 3: `Sales & CRM` (`/sales`) — Order-to-Cash (O2C)
**1-Line Pitch:** Customer ki pehli inquiry aane se lekar, deal jeetne, quotation bhejne, order confirm karke stock reserve karne, bill banane, aur payment collect karne tak ka complete system.

**9 Sub-Tabs:**
1. **`Overview` (`/sales`):** Sales Dashboard — Active Pipeline value, Qualified Leads, Conversion Rate, Open Quotations, Pipeline Funnel chart, aur Top Customers table.
2. **`Leads` (`/sales/leads`):** Naye inquiries add karna, **CSV Import Preview** (upload se pehle duplicate email/company check karta hai), quick filter pills (`New Only`, `Needs Qualification`, `High / Urgent`), aur `Qualify →` button.
3. **`Pipeline` (`/sales/opportunities`):** Active deals ka **Stage Board** (`NEW` → `CONTACTED` → `QUALIFIED` → `PROPOSAL` → `WON` + optional `LOST`), **Weighted Revenue Forecast** (stage probability ke hisaab se), aur lead ko **Customer** mein convert karna (bina duplicate banaye).
4. **`Customers` (`/sales/customers`):** Customer master directory — contacts, GST/tax ID, **Credit Limit**, payment terms, edit/archive, aur outstanding balance.
5. **`Quotations` (`/sales/quotations`):** Line-item price quote banana (discount/tax ke saath). Limit se zyada discount ho toh approval mein jaata hai; accept hone par seedha **Sales Order** mein convert hota hai.
6. **`Orders` (`/sales/orders`):** Confirmed Sales Orders. Confirm hote hi system **warehouse mein available stock check karke reserve** kar deta hai taaki wahi stock dobara na bik jaaye.
7. **`Invoices` (`/sales/invoices`):** Fulfilled orders se final customer bill banana (duplicate invoice blocked) aur payment **Receipts** record karke AR balance update karna.
8. **`Follow-ups` (`/sales/follow-ups`):** Sales team ke scheduled calls/meetings aur overdue follow-ups.
9. **`Intelligence` (`/sales/intelligence`):** Sales analytics aur AI insights (pipeline health, overdue risk).

---

### Tab 4: `Procurement` (`/procurement`) — Procure-to-Pay (P2P)
**1-Line Pitch:** Company ko jab maal kharidna hota hai, toh internal request (PR) se lekar vendor selection, PO, godown receipt (GRN), aur bill verification (3-Way Match) tak ka complete flow.

**4 Sub-Tabs:**
1. **`Overview & PRs` (`/procurement`):**
   - **Purchase Requisitions (PR):** Internal demand (`DRAFT` → `SUBMITTED` → `APPROVED` → `CONVERTED` to PO).
   - **3-Way Match Exceptions (`PO` vs `GRN` vs `Supplier Bill`):** Payment se pehle check karta hai ki humne kitna order kiya (`PO`), godown mein kitna utra (`GRN`), aur vendor ne kitne ka bill bheja (`Bill`). Farq hone par `VARIANCE FLAGGED / MISMATCH EXCEPTION` dikhata hai.
2. **`Vendors` (`/procurement/vendors`):** Suppliers ka master data, payment terms, aur restricted bank details.
3. **`Purchase Orders` (`/procurement/orders`):** RFQs / vendor quotes compare karna, approved PRs se official POs banana, aur open/partial POs track karna.
4. **`Goods Receipts` (`/procurement/grn`):** Truck/maal godown mein aane par **Accepted** aur **Rejected** quantity record karna — isi se stock badhta hai.

---

### Tab 5: `Inventory` (`/inventory/products`) — Warehouse & Delivery Operations
**1-Line Pitch:** Har warehouse ka live stock (On-Hand, Reserved, Available), immutable stock ledger, aur Sales Order ke maal ki picking, packing, dispatch, aur delivery tracking.

**10 Sub-Tabs:**
1. **`Products` (`/inventory/products`):** Item master — SKU, category, unit of measure (UOM), reorder level, costing, aur low-stock indicators.
2. **`Warehouses` (`/inventory/warehouses`):** Godown/branch locations aur warehouse-wise stock balances.
3. **`Movements` (`/inventory/movements`):** **Immutable Stock Ledger** — har stock IN/OUT ki entry permanently record hoti hai (purani entry overwrite nahi hoti; galti sudharne ke liye nayi adjustment entry hoti hai).
4. **`Transfers` (`/inventory/transfers`):** Ek warehouse se doosre warehouse mein stock transfer karna.
5. **`Adjustments` (`/inventory/adjustments`):** Damage, shrinkage, ya audit ke baad stock increase/decrease adjust karna (reason ke saath).
6. **`Counts` (`/inventory/counts`):** Physical stock count / cycle count verify karna.
7. **`Pick Lists` (`/operations/pick-lists`):** Confirmed Sales Orders aur reserved stock se godown staff ke liye picking list banana.
8. **`Dispatch` (`/operations/dispatch`):** Maal pack karke vehicle/courier se dispatch record karna.
9. **`Deliveries` (`/operations/deliveries`):** Delivery status tracking aur Proof-of-Delivery (POD) reference capture karna.
10. **`Returns` (`/operations/returns`):** Customer sales returns handle karna aur valid stock wapas ledger mein lena.

---

### Tab 6: `Finance` (`/finance`) — Double-Entry Accounting Foundation
**1-Line Pitch:** Real accounting ledger (sirf dashboard calculation nahi) — balanced Debit/Credit journals, AP/AR ageing, expenses, bank cash, aur P&L / Trial Balance reports.

**6 Sub-Tabs:**
1. **`Overview` (`/finance`):** Financial health summary — AR, AP, Cash position, aur key alerts.
2. **`Payables (AP)` (`/finance/ap`):** **Accounts Payable** — suppliers ko kitna paisa dena baaki hai, due dates, aur payment recording.
3. **`Expenses` (`/finance/expenses`):** Company ke operational kharche (rent, utilities, travel, etc.) record aur approve karna.
4. **`Cash & Bank` (`/finance/banking`):** Bank accounts, cash balances, aur bank transactions/reconciliation view.
5. **`Journals` (`/finance/journals`):** **Double-Entry Journals** (Debit == Credit mandatory), `Draft → Submitted → Approved → Posted` states, aur audit-safe **Reversal Entries** (posted journal delete nahi hota, reverse hota hai).
6. **`Reports` (`/finance/reports`):** Trial Balance, Profit & Loss (P&L), AR Ageing, aur AP Ageing — jo direct transaction ledger se reconcile hote hain.

---

### Tab 7: `People (HR)` (`/people`) — Workforce & Payroll Inputs
**1-Line Pitch:** Employee directory, hiring, attendance, leave approvals, expense claims, aur payroll calculation inputs (bina unauthorized bank payouts ke).

**7 Sub-Tabs:**
1. **`Overview` (`/people`):** Headcount, departments, pending leaves, aur HR snapshot.
2. **`Employees` (`/people/employees`):** Staff profiles, manager hierarchy, CSV import, aur **RBAC-protected salary/compensation visibility**.
3. **`Recruitment` (`/people/recruitment`):** Job openings aur candidates ka stage tracking (`applied → screening → interview → offer → hired`).
4. **`Attendance` (`/people/attendance`):** Daily attendance entry aur CSV import with correction history.
5. **`Leave` (`/people/leave`):** Leave apply aur approval — approve hone par [leave_ledger.py](file:///c:/Users/choud/Downloads/BUSSINESS%20OS/gnanova-api/app/services/leave_ledger.py) leave balance update karta hai.
6. **`Expenses` (`/people/expenses`):** Employee expense claims submit, approve/reject, aur Finance handover.
7. **`Payroll` (`/people/payroll`):** Attendance + leave + salary structure se mahine ka payroll input sheet/report banana (MVP mein live bank execution disabled hai).

---

### Tab 8: `Documents` (`/workspace/documents`) — Document Vault & AI Extraction
**1-Line Pitch:** Invoices, POs, aur bills ko securely store karna aur AI se unke fields extract karke **reviewable draft** banana (bina validation aur approval ke kuch auto-post nahi hota).

- Private object storage with signed URLs aur tenant isolation.
- **AI Extraction:** Uploaded invoice/PO PDF ya image se vendor, amount, date, line items extract karta hai, confidence score aur validation exceptions dikhata hai.

---

### Tab 9: `AI Assistants` (`/ai`) — Governed Agentic Workspace
**1-Line Pitch:** Har department ka apna specialist AI Assistant jo **sirf apne role ke authorized tools** use karta hai, live database se facts laata hai, aur L2 actions ke liye **Human Review** maangta hai.

**Role-Based Agents:**
- **Business Orchestrator:** Cross-department summary, daily top priorities, aur specialist routing (Owner/Admin).
- **Sales Agent:** Pipeline, overdue follow-ups, quotation drafts.
- **CFO Agent:** Cash position, AR/AP risk, margins, variance analysis.
- **Collections Agent:** Overdue receivables ageing aur payment reminder drafts.
- **Procurement Agent:** Reorder needs, vendor comparison, PO/PR drafts.
- **Inventory Agent:** Low-stock detection, slow-moving stock, replenishment proposals.
- **Document Agent:** Document classification, OCR extraction, matching exceptions.
- **HR Assistant:** Leave, attendance, payroll variance, policy Q&A.

**4 Sub-Tabs:**
1. **`Assistants` (`/ai`):** Agent directory, pause/resume controls, Policy settings, **Event-Driven & Scheduled Checks** (Low-Stock, Overdue AR, Delayed PO, Document Exceptions, Daily Briefing), aur Emergency Stop.
2. **`Orchestrator` (`/ai/orchestrator`):** Multi-turn streaming chat workspace jahan har answer mein **Observed Facts**, **Tool Calls**, aur **Recommendations** alag-alag dikhte hain.
3. **`Review Queue` (`/ai/activity`):** AI ke banaye hue drafts (PR draft, payment reminder, follow-up) — jahan human **Approve** ya **Reject** karta hai, plus full Agent Run logs (steps, tool inputs/outputs, duration, errors).
4. **`Insights` (`/ai/recommendations`):** AI-generated proactive business recommendations.

---

### Tab 10: `Settings` (`/admin/company`) — Tenant, RBAC & Audit Administration
**1-Line Pitch:** Company setup, branches, users, strict role permissions, integrations, aur immutable audit trail.

**6 Sub-Tabs:**
1. **`Company` (`/admin/company`):** Legal name, currency (INR/configurable), timezone, fiscal year, aur tax settings.
2. **`Branches` (`/admin/branches`):** Company branches aur warehouse/location masters.
3. **`Users & Roles` (`/admin/users`):** Team members invite karna, activate/deactivate karna, aur roles assign karna (Owner, Sales, Procurement, Warehouse, Finance Maker, Finance Approver, HR, Auditor).
4. **`Permissions` (`/admin/permissions`):** Role-by-role permission matrix (kaun view, create, edit, approve, post, export, ya AI agents use kar sakta hai).
5. **`Integrations` (`/admin/integrations`):** Built-in automation / notification / webhook adapters.
6. **`Audit Logs` (`/admin/audit-logs`):** Har sensitive action (login, create, edit, approve, reject, export, AI run) ka tamper-proof record (`actor`, `timestamp`, `before/after`, `correlation_id`).

---

## 3. Teen Sabse Important End-to-End Flows (Demo ke liye)

1. **Order-to-Cash (O2C):**  
   `Lead` → `Qualify` → `Pipeline` → `Convert to Customer` → `Quotation` → `Sales Order (Stock Reserve)` → `Pick List & Dispatch` → `Sales Invoice` → `Payment Receipt` → `AR & Journal Update`.
2. **Procure-to-Pay (P2P):**  
   `Purchase Request (PR)` → `Approval` → `Purchase Order (PO)` → `Goods Receipt (GRN — Stock IN)` → `Supplier Bill` → `3-Way Match` → `AP Payable & Journal`.
3. **Low-Stock AI Workflow:**  
   `Inventory Agent` low stock detect karta hai → open POs aur 30-day demand check karta hai → `Purchase Requisition Draft` banata hai → **Human Review Queue** mein bhejta hai → Human approve karta hai → real PR create hota hai.
