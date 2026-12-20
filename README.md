# Gnanova Agentic Business OS

Gnanova is one business system for a trading and distribution company. Sales, purchasing, warehouse stock, accounts, HR, approvals, and documents live in the same place.

Every user sees only the work their role allows. AI can help the team, but it cannot change money, stock, or approvals on its own. A person still reviews those actions.

**Demo company:** Gnanova Demo Traders  
**Current stage:** local client demo. This is not a public go-live build yet.

---

## What a client can see

| Area | What it does |
|---|---|
| Home | Company snapshot: sales, invoices, stock, approvals, and charts |
| Sales | Leads, quotations, orders, invoices, and follow-ups |
| Procurement | Purchase requests, purchase orders, and supplier bills |
| Inventory | Products, warehouses, and stock movements |
| Finance | Journals, receivables, payables, expenses, and reports |
| People (HR) | Employees, leave, attendance, recruitment, and payroll review |
| Approvals | Maker-checker queue. The requester cannot approve their own request |
| Documents | Private company files |
| AI assistants | Sales and HR questions, with drafts kept for human review |
| Settings | Company profile, users, roles, and audit logs |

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
| Owner | Full company workspace |
| Sales Manager | Sales, inventory, approvals, documents, AI |
| Salesperson | Sales, documents, AI |
| Procurement Manager | Purchasing, inventory, approvals, documents |
| Warehouse Manager | Inventory and documents |
| Finance Manager | Finance, purchasing, approvals, documents, AI |
| HR Manager | People, approvals, documents, AI |
| Employee | Own HR self-service and documents |
| Approver | Approval queue and documents |
| Auditor | Read-only view of business records |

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

- Sign-in, roles, and company data
- Sales, purchasing, stock, finance, HR, approvals, and documents
- AI answers from company records, with human review for drafts

**Still simulated or not public-ready**

- Email, WhatsApp, bank feed, and document OCR
- Public internet hosting
- Automatic invite emails. Invites currently use a one-time copy link

If a feature is simulated, say so in the client meeting.

---

## Project folders

| Folder | Purpose |
|---|---|
| `gnanova-web` | React website the client uses |
| `gnanova-api` | FastAPI backend |
| `database` | Database schema, security rules, and seed SQL |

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

- [CLIENT_GUIDE.md](./CLIENT_GUIDE.md) — client walkthrough in Hindi and English
- [SELF_TEST.md](./SELF_TEST.md) — module-by-module local checks
- [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) — what is still needed before public launch
