# Gnanova Agentic Business OS — Client Guide

**Hindi:** Yeh file aapke liye hai. Pehle Hindi mein samjho, phir English lines client ko bol sakte ho.  
**English:** Use the English lines in this guide when you explain the product to a client.

**Product:** Gnanova Agentic Business OS  
**Demo company:** Gnanova Demo Traders  
**First industry setup:** Trading & Distribution (wholesale / distributor)  
**Local app:** [http://localhost:5173](http://localhost:5173)  
**Self-test:** `SELF_TEST.md`

Password is file mein nahi likha. Local demo ke liye login page ke role buttons use karo.

---

## 0. Is file ka use / How to use this file

### Hindi
1. Client meeting se pehle local app start karo.
2. Owner Demo Login se poora system dikhao.
3. Role test ke liye **Test by role** buttons use karo.
4. Jo cheez simulated hai, usko live mat batao.

### English
1. Start the local app before the client meeting.
2. Use **Owner Demo Login** to show the full system.
3. Use the **Test by role** buttons to show limited access.
4. If a feature is simulated, say so clearly.

---

## 1. Yeh product kya hai? / What is this product?

### Hindi
Ek trading company ka daily business ek hi system mein chalta hai:

- Sales
- Purchase
- Stock / warehouse
- Finance
- HR
- Approvals
- Documents
- AI assistants

Alag-alag Excel, WhatsApp, aur registers ki jagah ek governed system.

### English — say this to the client
Gnanova is one business operating system for a trading company. Sales, purchasing, warehouse stock, accounts, HR, approvals, and documents live in the same place. Every action follows the user’s role. AI can help, but it cannot change money, stock, or approvals on its own.

**Short pitch:**  
“Your sales, stock, purchasing, accounts, and team sit in one system. Access is role-based. AI assists the team. A person still approves money, stock, and high-impact actions.”

---

## 2. System kaise kaam karta hai? / How the system works

### Hindi
1. User login karta hai.
2. System check karta hai ki user kis company ka hai aur uska role kya hai.
3. Left sidebar mein sirf wahi modules dikhte hain jinki permission hai.
4. User record banata hai: lead, quote, order, GRN, leave, journal, etc.
5. Important kaam approval queue mein jaate hain.
6. Stock aur accounts ledger mein save hote hain.
7. Har important action audit log mein likha jata hai.

Do companies ek doosre ka data nahi dekh sakti. Isse **tenant isolation** kehte hain.  
Agar koi role galat module URL khole, screen pe **This role cannot open this module** aata hai.

### English — say this to the client
1. The user signs in.
2. The system checks which company they belong to and what role they have.
3. The left menu shows only the modules they are allowed to use.
4. They create business records such as leads, quotations, orders, goods receipts, leave, and journals.
5. Important actions go to the approval queue.
6. Stock and accounts are saved in ledgers.
7. Important actions are written to the audit log.

Two companies cannot see each other’s data. This is called tenant isolation.  
If a role opens a module they are not allowed to use, the screen shows **This role cannot open this module**.

---

## 3. Login aur role demo / Login and role demo

### Hindi
Login page pe 2 tareeke hain:

1. Normal Sign In — apna email + password
2. Demo buttons — local testing ke liye

**Owner Demo Login** poora system kholta hai.  
**Test by role** ke buttons se har role alag check hota hai. Password type karne ki zaroorat nahi.

Role badalne ke liye pehle **Sign Out** karo, phir doosra button dabao.

### English — say this to the client
The login page has normal sign-in and local demo buttons. Owner Demo Login opens the full company. Each role button opens the same company with that role’s permissions. Sign out before switching roles.

| Button | Role | Sidebar mein kya dikhe / What appears in the menu |
|---|---|---|
| Owner Demo Login | Owner / Admin | Home, Approvals, Sales, Procurement, Inventory, Finance, People, Documents, AI, Settings |
| Sales Manager | Sales Manager | Home, Approvals, Sales, Inventory, Documents, AI |
| Salesperson | Salesperson | Home, Sales, Documents, AI |
| Procurement | Procurement Manager | Home, Approvals, Procurement, Inventory, Documents |
| Warehouse | Warehouse Manager | Home, Inventory, Documents |
| Finance | Finance Manager | Home, Approvals, Procurement, Finance, Documents, AI |
| HR Manager | HR Manager | Home, Approvals, People, Documents, AI |
| Employee | Employee | Home, People, Documents |
| Approver | Approver | Home, Approvals, Documents |
| Auditor | Auditor | Home, Approvals, Sales, Procurement, Inventory, Finance, Documents, Settings. Edit nahi / read-only |

Demo company ka naam: **Gnanova Demo Traders**.

---

## 4. Kaun kya karta hai? / Who does what?

| Role | Hindi: kaam | English: what they do |
|---|---|---|
| Owner / Admin | Company setup, users, roles, poora business | Sets up the company, users, and roles, and can open every module |
| Sales Manager | Pipeline, quotes, orders, invoices, stock dekhna | Runs pipeline, quotes, orders, and invoices, and can view stock |
| Salesperson | Leads, customers, draft quotations | Works leads, customers, and draft quotations |
| Procurement Manager | Vendors, PRs, POs, GRN | Manages vendors, purchase requests, POs, and goods receipts |
| Warehouse Manager | Stock, transfer, count, pick, dispatch | Runs warehouse stock, picking, and dispatch |
| Finance Manager | AR, AP, journals, expenses, reports | Manages receivables, payables, journals, and reports |
| HR Manager | Employees, leave, attendance, payroll draft | Manages employees, leave, attendance, and payroll drafts |
| Employee | Apni leave / attendance / expenses | Uses self-service leave, attendance, and expenses |
| Approver | Assigned approvals | Approves assigned requests |
| Auditor | Read-only history aur reports | Reviews history and reports without editing |

### Hindi
**Owner** ke paas full access hota hai.  
Baaki roles ko sirf unka kaam dikhta hai. Example: HR Manager ko Sales & CRM sidebar mein nahi dikhega.

### English — say this to the client
The owner has full access. Other roles only see their own work. For example, an HR Manager will not see Sales & CRM in the menu.

---

## 5. Login ke baad screen / After login

### Hindi
- **Left sidebar:** allowed modules
- **Top bar:** company name, search (`Ctrl + K`), notifications, profile
- **Andar ke tabs:** us module ke pages
- **Profile menu:** Sign Out

Search se allowed page jaldi khul sakta hai.  
HR ka sahi path `/people` hai, `/hr` nahi.

### English — say this to the client
- The left sidebar shows the allowed modules.
- The top bar shows the company name, search (`Ctrl + K`), notifications, and profile.
- Each module has its own inner tabs.
- Sign Out is in the profile menu.

Search can open any allowed page quickly.  
The HR module path is `/people`.

---

## 6. Har tab mein kya hai? / What each tab does

### Core

#### Home — `/`

**Hindi:** Company ka command centre. Sales, invoices, stock, approvals, charts, aur shortcuts dikhte hain. Owner ko poora business dikhta hai. Limited role ko kam numbers dikh sakte hain.

**English:** Home is the command centre. It shows sales, invoices, stock, approvals, charts, and shortcuts. The owner sees the full business. A limited role may see fewer numbers because they do not have permission for that data.

#### Approvals — `/approvals`

**Hindi:** Yahan pending kaam aata hai. Jo request banata hai, wahi khud approve nahi kar sakta. Isse **Maker-Checker** kehte hain.

**English:** Approvals is the pending-work queue. The person who creates a request cannot approve their own request. This is called maker-checker.

| Tab | URL | Hindi | English |
|---|---|---|---|
| Approval Queue | `/approvals` | Quote, PO, journal, leave approve/reject | Approve or reject quotes, POs, journals, leave |
| My Tasks | `/tasks` | User ke pending kaam | The user’s pending work |
| Workflows | `/workspace/workflows` | Approval rules | Approval rules |
| Notifications | `/notifications` | Alerts | Alerts |

---

### Operations

#### Sales & CRM — `/sales`

**Hindi:** Customer se paisa aane tak ka flow.

**English:** This module covers the path from customer to cash.

| Tab | URL | Hindi | English |
|---|---|---|---|
| Overview | `/sales` | Pipeline aur sales numbers | Pipeline and sales numbers |
| Leads | `/sales/leads` | Naye prospects | New prospects |
| Pipeline | `/sales/opportunities` | Opportunity stages | Opportunity stages |
| Customers | `/sales/customers` | Customer master, credit limit | Customer master and credit limit |
| Quotations | `/sales/quotations` | Quote banana, discount approval, order banana | Create quotes, discount approval, convert to order |
| Orders | `/sales/orders` | Sales order, stock reserve, fulfilment | Sales orders, stock reservation, fulfilment |
| Invoices | `/sales/invoices` | Customer invoice aur payment / AR | Customer invoices and payments / receivables |
| Follow-ups | `/sales/follow-ups` | Call / email / WhatsApp draft. Message automatically nahi jata | Call, email, and WhatsApp drafts. Messages are not sent automatically |
| Intelligence | `/sales/intelligence` | Top customers, overdue, inactive customers | Top customers, overdue accounts, inactive customers |

**Sales flow / say this:**  
Lead → Customer → Quotation → Sales Order → Pick / Dispatch → Invoice → Payment

#### Procurement — `/procurement`

**Hindi:** Company saman kharidti hai.

**English:** This module is for buying goods.

| Tab | URL | Hindi | English |
|---|---|---|---|
| Overview & PRs | `/procurement` | Purchase request | Purchase requests |
| Vendors | `/procurement/vendors` | Supplier master | Supplier master |
| Purchase Orders | `/procurement/orders` | PO banana aur approve | Create and approve purchase orders |
| Goods Receipts | `/procurement/grn` | Maal warehouse mein aaya, GRN post | Receive goods into the warehouse and post GRN |

**Purchase flow / say this:**  
Purchase Request → PO → GRN → Stock increases → Supplier bill / AP

#### Inventory — `/inventory/products`

**Hindi:** Warehouse aur stock. Stock weighted average se chalta hai. Galat stock seedha edit nahi hota; movement post hota hai.

**English:** This module is warehouse and stock. Stock uses weighted-average costing. Quantity is not edited by hand. Every change is posted as a stock movement.

| Tab | URL | Hindi | English |
|---|---|---|---|
| Products | `/inventory/products` | SKU list, stock, low stock | SKU list, stock, low stock |
| Warehouses | `/inventory/warehouses` | Godown list | Warehouse list |
| Movements | `/inventory/movements` | Stock history. Yeh history edit nahi hoti | Stock history. This history cannot be edited |
| Transfers | `/inventory/transfers` | Ek warehouse se doosre | Move stock between warehouses |
| Adjustments | `/inventory/adjustments` | Stock correction, approval ke saath | Stock correction with approval |
| Counts | `/inventory/counts` | Physical counting | Physical stock counts |
| Pick Lists | `/operations/pick-lists` | Order ke liye maal nikalna | Pick goods for an order |
| Dispatch | `/operations/dispatch` | Maal bahar bhejna, stock kam hota hai | Ship goods; stock goes down |
| Deliveries | `/operations/deliveries` | Delivery / POD | Delivery and proof of delivery |
| Returns | `/operations/returns` | Customer return | Customer returns |

---

### Finance & People

#### Finance — `/finance`

**Hindi:** Accounts. Debit = Credit. Unbalanced journal post nahi hota. Live bank feed abhi connected nahi. Reports GST filing nahi hain.

**English:** This is the accounts module. Debit must equal credit. An unbalanced journal cannot be posted. Live bank feeds are not connected yet. Reports are operational reports, not GST filings.

| Tab | URL | Hindi | English |
|---|---|---|---|
| Overview | `/finance` | AR, AP, ledger status | Receivables, payables, ledger status |
| Payables (AP) | `/finance/ap` | Supplier ko dena hai | Amounts owed to suppliers |
| Expenses | `/finance/expenses` | Company / employee expenses | Company and employee expenses |
| Cash & Bank | `/finance/banking` | Journals se balance. Live bank feed nahi | Balances from journals. No live bank feed yet |
| Journals | `/finance/journals` | Debit = Credit | Double-entry journals |
| Reports | `/finance/reports` | Ageing, trial balance, basic P&L | Ageing, trial balance, basic P&L |

#### People (HR) — `/people`

**Hindi:** Team. Salary alag permission se dikhti hai. Payroll salary payout nahi karta.

**English:** This is the people module. Salary is hidden unless the user has compensation permission. Payroll creates drafts only. It does not pay salaries.

| Tab | URL | Hindi | English |
|---|---|---|---|
| Overview | `/people` | Headcount, attendance, pending leave, payroll draft | Headcount, attendance, pending leave, payroll draft |
| Employees | `/people/employees` | Directory. Salary alag permission | Employee directory. Salary needs extra permission |
| Recruitment | `/people/recruitment` | Jobs aur candidates | Jobs and candidates |
| Attendance | `/people/attendance` | Daily register, CSV import | Daily register and CSV import |
| Leave | `/people/leave` | Leave request, balance, approve/reject | Leave requests, balances, approve/reject |
| Expenses | `/people/expenses` | Employee claims | Employee claims |
| Payroll | `/people/payroll` | CSV import aur journal draft. Payout nahi | CSV import and journal draft. No salary payout |

#### Documents — `/workspace/documents`

**Hindi:** Private files upload / list. File save hoti hai. OCR / automatic reading abhi live nahi hai. Purani demo files mein file missing ho to **No file** dikhega.

**English:** Documents stores private files. Files can be uploaded and listed. OCR / automatic reading is not live yet. Older demo rows with no stored file show **No file**.

---

### Intelligence & Admin

#### AI Assistants — `/ai`

**Hindi:** AI madad karta hai, owner nahi ban jata. AI SQL nahi chala sakta, doosri company ka data nahi dekh sakta, aur high-impact kaam ke liye human approval maangta hai.

**English:** AI assists the team. It is not the owner. It cannot run SQL, cannot see another company’s data, and must ask a person before high-impact actions.

| Tab | URL | Hindi | English |
|---|---|---|---|
| Overview | `/ai` | Agents on/off, governance | Turn agents on/off, governance |
| Sales Agent | `/ai/sales-agent` | Sales questions, drafts | Sales questions and drafts |
| HR Assistant | `/ai/hr-assistant` | HR questions, jaise pending leave | HR questions, such as pending leave |
| Activity | `/ai/activity` | AI ne kya kiya, human review | What AI did, human review |
| Insights | `/ai/recommendations` | Live data se suggestions | Suggestions from live data |

#### Settings — `/admin/company`

**Hindi:** Owner / admin ke liye. Auditor Settings dekh sakta hai, lekin users manage nahi kar sakta. Bank / WhatsApp connectors abhi **simulated** hain. Audit logs delete nahi hote.

**English:** Settings is for the owner or admin. An auditor can open Settings for review, but cannot manage users. Bank and WhatsApp connectors are still **simulated**. Audit logs cannot be deleted.

| Tab | URL | Hindi | English |
|---|---|---|---|
| Company | `/admin/company` | Company name, currency, timezone | Company name, currency, timezone |
| Branches | `/admin/branches` | Branch / warehouse setup | Branch and warehouse setup |
| Users & Roles | `/admin/users` | Team invite, role dena | Invite team and assign roles |
| Permissions | `/admin/permissions` | Role ko kya allowed hai | What each role is allowed to do |
| Integrations | `/admin/integrations` | Connectors. Bank / WhatsApp simulated | Connectors. Bank / WhatsApp are simulated |
| Audit Logs | `/admin/audit-logs` | Kaun, kya, kab | Who did what, and when |

---

## 7. Team invite kaise hota hai? / How team invite works

### Hindi
1. Owner **Settings → Users & Roles → Invite Member** kholta hai.
2. Email aur role daalta hai, jaise HR Manager.
3. System invite link banata hai. Email automatic nahi jata; link copy karke bhejna padta hai.
4. Invited user link kholta hai.
5. Woh **apna password khud banata** hai. System koi default password nahi deta.
6. Invite accept karta hai.
7. Uske baad woh apne email + password se login karta hai.

Invite sirf usi email se accept hota hai jis par invite gaya.  
Agar login ke baad **Create your company** dikhe, invite accept nahi hua. Pehle invite link se join karo.

### English — say this to the client
1. The owner opens **Settings → Users & Roles → Invite Member**.
2. The owner enters the email and role, for example HR Manager.
3. The system creates an invite link. Email is not sent automatically yet, so the link is copied and shared.
4. The invited user opens the link.
5. The user creates their own password. The system does not give a default password.
6. The user accepts the invitation.
7. After that, they sign in with that email and password.

An invitation can be accepted only with the invited email address.  
If the user sees **Create your company** after login, the invitation was not accepted. They must join from the invite link first.

---

## 8. Client ko kya clearly bolna hai? / What to say clearly

### Hindi — abhi live / working
- Login, roles, company data isolation
- Role demo buttons, local testing ke liye
- Sales, purchase, stock, finance, HR screens
- Approvals aur maker-checker
- Invite user, manual link ke saath
- Private document upload
- Demo request form save hota hai
- AI assistant live data se jawab de sakta hai; final action human karta hai

### Hindi — abhi simulated / later
- Email / WhatsApp automatically send nahi hota
- Bank feed live nahi
- Document OCR live nahi
- RFQ, n8n, extra industry packs is release mein nahi
- Payroll salary transfer nahi karta
- Public internet deploy abhi ready nahi; yeh local demo hai

Simulated cheez ko live mat batao.

### English — say this to the client
**Working now**
- Login, roles, and company data isolation
- Sales, purchasing, stock, finance, and HR screens
- Approvals and maker-checker
- User invitations, with a copied invite link
- Private document upload
- Demo request form storage
- AI assistants that read live data; a person still takes the final action

**Simulated or later**
- Email and WhatsApp are not sent automatically
- Bank feed is not live
- Document OCR is not live
- RFQ, n8n, and extra industry packs are not in this release
- Payroll does not transfer salaries

Always tell the client which parts are live and which parts are simulated.

---

## 9. Client demo scripts / Demo scripts

### 2 minute demo — Hindi
1. **Owner Demo Login** se Gnanova Demo Traders kholo.
2. Home pe numbers dikhao.
3. Sales: customer → quotation → order.
4. Inventory: stock aur dispatch.
5. Finance: journal debit = credit.
6. HR: employee aur leave.
7. AI: ek simple sawal, phir bolo ki final action human karta hai.

### 2-minute demo — English
1. Sign in with **Owner Demo Login** and open Gnanova Demo Traders.
2. Show the Home numbers.
3. Sales: customer → quotation → order.
4. Inventory: stock and dispatch.
5. Finance: a journal where debit equals credit.
6. HR: employee and leave.
7. AI: ask one simple question, then say that a person still takes the final action.

### Role demo — Hindi
1. Sign Out karo.
2. **HR Manager** dabao. Sidebar mein People dikhe, Sales nahi.
3. `/sales` kholo. Access message aana chahiye.
4. Sign Out karke **Sales Manager** dabao. Sales dikhe, People nahi.
5. Wapas Owner Demo Login se poora sidebar dikhao.

### Role demo — English
1. Sign out.
2. Click **HR Manager**. People should appear. Sales should not.
3. Open `/sales`. The access message should appear.
4. Sign out and click **Sales Manager**. Sales should appear. People should not.
5. Sign back in with Owner Demo Login to show the full menu.

### Full demo — Hindi
1. Owner workspace kholo.
2. Home numbers.
3. Sales flow.
4. Inventory aur dispatch.
5. Procurement: PO aur GRN.
6. Finance journal aur reports.
7. HR employee, leave, attendance.
8. Approvals.
9. Settings: users, roles, audit log.
10. AI assistant.
11. Role demo: HR Manager vs Sales Manager.

### Full demo — English
1. Open the owner workspace.
2. Show Home numbers.
3. Walk the sales flow.
4. Show inventory and dispatch.
5. Procurement: PO and GRN.
6. Show a finance journal and reports.
7. HR: employee, leave, and attendance.
8. Open Approvals.
9. Settings: users, roles, and audit log.
10. Ask the AI assistant one question.
11. Role demo: HR Manager versus Sales Manager.

---

## 10. Common problems / Agar kuch atke

| Problem | Hindi: kya karo | English: what to do |
|---|---|---|
| Login page nahi khul raha | API aur web dono start karo | Start both the API and the web app |
| Demo button fail | Role demo users seed karo: `gnanova-api/scripts/seed_demo_role_users.py` | Seed the role demo users with that script |
| Login ke baad Create your company | Invite accept nahi hua | The invitation was not accepted. Open the invite link first |
| Galat email se invite accept | Invited email se sign in karo | Sign in with the invited email address |
| Purana role dikh raha hai | Sign Out karke naya role button dabao | Sign out, then click the next role button |
| HR page blank | `/people` kholo, `/hr` nahi | Open `/people`. `/hr` is not a page |
| Galat module URL | Access message aana chahiye | The access message should appear |
| Document pe No file | Purani demo row mein file nahi hai | Older demo rows have no stored file |

---

## 11. Local app kaise kholen / How to open the local app

Do terminals / two terminals:

```powershell
# Terminal 1 — API
cd gnanova-api
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# Terminal 2 — Web
cd gnanova-web
npx vite --port 5173
```

Browser: [http://localhost:5173](http://localhost:5173)  
Public landing: [http://localhost:5173/landing](http://localhost:5173/landing)  
API health: [http://127.0.0.1:8000/api/v1/health](http://127.0.0.1:8000/api/v1/health)

Login page pe yeh badges dikhne chahiye: **API Online**, **Auth Connected**, **Postgres RLS Ready**.

Self-test: `SELF_TEST.md`
