# Gnanova — Full Self Test

Is file se aap khud check kar sakte ho ki har module chal raha hai ya nahi.  
Har step ke baad **Pass / Fail** likho. Fail ho to screenshot + page name note karo.

Related guide: `CLIENT_GUIDE.md`

---

## 0. Test se pehle

### App start karo

Terminal 1:

```powershell
cd gnanova-api
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Terminal 2:

```powershell
cd gnanova-web
npx vite --port 5173
```

Browser: [http://localhost:5173](http://localhost:5173)

### Health check

| # | Check | Expected | Result |
|---|---|---|---|
| 0.1 | Open `http://127.0.0.1:8000/api/v1/health` | `"status":"ok"` | |
| 0.2 | Open `http://localhost:5173` | Login page dikhe | |
| 0.3 | Login page pe API / Auth / Postgres badges | Online / Connected / Ready | |

### Login accounts

| Account | Kaise login | Use |
|---|---|---|
| Owner / Demo | Login page pe **Owner Demo Login** | Poora system test |
| Sales Manager | **Sales Manager** role button | Sales modules |
| Salesperson | **Salesperson** role button | Limited sales |
| Procurement | **Procurement** role button | Purchase modules |
| Warehouse | **Warehouse** role button | Stock / dispatch |
| Finance | **Finance** role button | Journals, AR, AP |
| HR Manager | **HR Manager** role button | People / HR |
| Employee | **Employee** role button | Self-service HR |
| Approver | **Approver** role button | Approvals |
| Auditor | **Auditor** role button | Read-only audit |
| Invited user | Jo email invite kiya tha, usi email + user ka apna password | Invite flow |

Password is file mein nahi likha. Role buttons use karo.  
Invited user ka password wahi hai jo usne Sign Up pe banaya tha.

**Rule:** Owner aur HR Manager test ke liye alag browser / Incognito use karo, warna purana session mix ho sakta hai.

---

## 1. Public landing

Open: [http://localhost:5173/landing](http://localhost:5173/landing)

| # | Step | Expected | Result |
|---|---|---|---|
| 1.1 | Landing page kholo | Product page load ho | |
| 1.2 | Book a Demo form bharo aur submit karo | Success / stored message | |
| 1.3 | Login link | Login page khule | |

Fail mat maano agar email inbox mein mail na aaye. Demo request save hoti hai; outbound email simulated ho sakti hai.

---

## 2. Owner login aur Home

| # | Step | Expected | Result |
|---|---|---|---|
| 2.1 | Demo Login dabao | Gnanova Demo Traders khule | |
| 2.2 | Left sidebar dekho | Home, Approvals, Sales, Procurement, Inventory, Finance, People, Documents, AI, Settings | |
| 2.3 | Home KPIs | Numbers / charts dikhen, page crash na ho | |
| 2.4 | `Ctrl + K` search | Koi page search karke khul jaye | |
| 2.5 | Refresh browser | Session rahe, login page pe wapas na jaye | |

---

## 3. Sales & CRM

Owner se login karke yeh pages kholo. Har page load hona chahiye, error banner nahi.

| # | Page | URL | Kya check karna hai | Result |
|---|---|---|---|---|
| 3.1 | Overview | `/sales` | Dashboard load | |
| 3.2 | Leads | `/sales/leads` | List dikhe. Naya lead banao | |
| 3.3 | Pipeline | `/sales/opportunities` | Kanban / stages dikhen | |
| 3.4 | Customers | `/sales/customers` | Customer list. Naya customer add karke save | |
| 3.5 | Quotations | `/sales/quotations` | Quote list. Naya quote draft banao | |
| 3.6 | Orders | `/sales/orders` | Order list load | |
| 3.7 | Invoices | `/sales/invoices` | Invoice / AR list load | |
| 3.8 | Follow-ups | `/sales/follow-ups` | Page load. Draft only message dikhe to theek | |
| 3.9 | Intelligence | `/sales/intelligence` | Page load | |

**Happy path, agar time ho:**

1. Customer banao  
2. Quotation banao  
3. Agar discount approval maange, Approvals mein doosre user se approve karo  
4. Quote se order banao  

| # | Check | Expected | Result |
|---|---|---|---|
| 3.10 | Naya customer refresh ke baad bhi dikhe | Data save hua | |
| 3.11 | Quote save ho | List mein naya quote | |

---

## 4. Procurement

| # | Page | URL | Kya check karna hai | Result |
|---|---|---|---|---|
| 4.1 | Overview & PRs | `/procurement` | Page load. New PR form khule | |
| 4.2 | Vendors | `/procurement/vendors` | Vendor list. Naya vendor add | |
| 4.3 | Purchase Orders | `/procurement/orders` | PO list load | |
| 4.4 | Goods Receipts | `/procurement/grn` | GRN list load | |

**Happy path:**

1. Vendor already ho to PO banao  
2. PO approve karo  
3. GRN post karo  
4. Inventory → Movements mein receipt dikhe  
5. Product stock badhe  

| # | Check | Expected | Result |
|---|---|---|---|
| 4.5 | GRN ke baad stock movement | Goods receipt entry | |
| 4.6 | Same GRN dobara post | Duplicate stock na badhe | |

---

## 5. Inventory

| # | Page | URL | Kya check karna hai | Result |
|---|---|---|---|---|
| 5.1 | Products | `/inventory/products` | SKU list, qty dikhe | |
| 5.2 | Warehouses | `/inventory/warehouses` | Warehouse list | |
| 5.3 | Movements | `/inventory/movements` | History list. Edit/delete button nahi hona chahiye | |
| 5.4 | Transfers | `/inventory/transfers` | Page load | |
| 5.5 | Adjustments | `/inventory/adjustments` | Page load | |
| 5.6 | Counts | `/inventory/counts` | Page load | |
| 5.7 | Pick Lists | `/operations/pick-lists` | Page load | |
| 5.8 | Dispatch | `/operations/dispatch` | Page load | |
| 5.9 | Deliveries | `/operations/deliveries` | Page load | |
| 5.10 | Returns | `/operations/returns` | Page load | |

| # | Check | Expected | Result |
|---|---|---|---|
| 5.11 | Product search | Sahi SKU filter ho | |
| 5.12 | Low stock filter, agar available ho | Low items dikhen | |

---

## 6. Finance

| # | Page | URL | Kya check karna hai | Result |
|---|---|---|---|---|
| 6.1 | Overview | `/finance` | AR/AP cards load | |
| 6.2 | Payables | `/finance/ap` | Supplier dues list | |
| 6.3 | Expenses | `/finance/expenses` | Page load | |
| 6.4 | Cash & Bank | `/finance/banking` | Page load. Live bank sync na ho to theek | |
| 6.5 | Journals | `/finance/journals` | Journal list | |
| 6.6 | Reports | `/finance/reports` | Trial balance / ageing / P&L dikhe | |

**Journal test:**

1. Balanced journal banao: debit 100, credit 100  
2. Unbalanced try mat karo production data pe, ya draft mein fail hona chahiye  

| # | Check | Expected | Result |
|---|---|---|---|
| 6.7 | Balanced draft save | Journal list mein aaye | |
| 6.8 | Reports page crash na ho | Numbers dikhen ya empty state | |

---

## 7. People (HR)

Owner se:

| # | Page | URL | Kya check karna hai | Result |
|---|---|---|---|---|
| 7.1 | Overview | `/people` | Employee count, leave, attendance | |
| 7.2 | Employees | `/people/employees` | Directory load | |
| 7.3 | Recruitment | `/people/recruitment` | Jobs / candidates | |
| 7.4 | Attendance | `/people/attendance` | Register load | |
| 7.5 | Leave | `/people/leave` | Leave list + balances | |
| 7.6 | Expenses | `/people/expenses` | Claims list | |
| 7.7 | Payroll | `/people/payroll` | Page load. “No payout” dikhe to theek | |

**Leave test:**

1. Aise employee ko choose karo jiska leave balance hai, jaise demo employee **T-EMP-001**  
2. 1 din Casual Leave submit karo  
3. Available balance kam dikhe  
4. Approve karo  
5. Balance used update ho  

| # | Check | Expected | Result |
|---|---|---|---|
| 7.8 | Leave submit | Request pending / approved flow chale | |
| 7.9 | Balance change | Available days update hon | |
| 7.10 | Payroll CSV import, optional | Batch save ho, payout na ho | |

---

## 8. Approvals, tasks, documents

| # | Page | URL | Expected | Result |
|---|---|---|---|---|
| 8.1 | Approval Queue | `/approvals` | List load | |
| 8.2 | My Tasks | `/tasks` | Tasks load | |
| 8.3 | Workflows | `/workspace/workflows` | Workflow list | |
| 8.4 | Notifications | `/notifications` | Alerts load | |
| 8.5 | Documents | `/workspace/documents` | Document list | |
| 8.6 | Document upload | PDF upload | File save ho | |
| 8.7 | Missing file row | Purani seed row | `No file` / `NO FILE` dikhe, fake verified extract nahi | |

Self-approval test: same user se apni request approve karne ki koshish. Block hona chahiye, ya doosra approver chahiye.

| # | Check | Expected | Result |
|---|---|---|---|
| 8.8 | Maker-checker | Khud ki request approve na ho | |

---

## 9. AI Assistants

| # | Page | URL | Expected | Result |
|---|---|---|---|---|
| 9.1 | Overview | `/ai` | Agents / governance dikhe | |
| 9.2 | Sales Agent | `/ai/sales-agent` | Chat khule | |
| 9.3 | HR Assistant | `/ai/hr-assistant` | Chat khule | |
| 9.4 | Activity | `/ai/activity` | Logs / review queue | |
| 9.5 | Insights | `/ai/recommendations` | Insights page load | |

Simple sawal poocho: “Kitne employees hain?”  
AI jawab de sakta hai. Agar API key / model issue ho to error clearly dikhna chahiye, silent crash nahi.

| # | Check | Expected | Result |
|---|---|---|---|
| 9.6 | AI page crash na ho | Chat UI dikhe | |

---

## 10. Settings

| # | Page | URL | Expected | Result |
|---|---|---|---|---|
| 10.1 | Company | `/admin/company` | Company details | |
| 10.2 | Branches | `/admin/branches` | Branch list | |
| 10.3 | Users & Roles | `/admin/users` | Members + invitations | |
| 10.4 | Permissions | `/admin/permissions` | Permission matrix | |
| 10.5 | Integrations | `/admin/integrations` | Connectors. Simulated label theek hai | |
| 10.6 | Audit Logs | `/admin/audit-logs` | Recent actions | |

**Invite test:**

1. Naya email invite karo, role HR Manager  
2. Invite link copy karo  
3. Incognito mein link kholo  
4. Us email se Sign Up, apna password banao  
5. Accept Invitation  
6. Login karke People (HR) dikhe  
7. Sales & CRM sidebar mein na dikhe  

| # | Check | Expected | Result |
|---|---|---|---|
| 10.7 | Invite link bane | Link copy ho | |
| 10.8 | Galat email se accept | Error: invited email se sign in karo | |
| 10.9 | Sahi email se accept | Workspace join ho | |
| 10.10 | HR Manager sidebar | Home, Approvals, People, Documents, AI. Sales/Finance/Settings nahi | |

Invite ke baad user ko **Create your company** dikhe to invite accept nahi hua. Pehle invite link se join karo.

---

## 11. Role / security checks

| # | Step | Expected | Result |
|---|---|---|---|
| 11.1 | Bina login `/sales` kholo | Login page / access nahi | |
| 11.2 | HR Manager se `/admin/users` kholo | Access nahi / redirect / empty permission | |
| 11.3 | HR Manager se People kholo | HR data dikhe | |
| 11.4 | Logout | Login page wapas | |
| 11.5 | Galat password | Invalid login credentials | |
| 11.6 | Owner wapas Demo Login | Poora sidebar wapas | |

---

## 12. End-to-end business flows

Yeh 4 flows client demo ke liye sabse important hain.

### Flow A — Sales

Lead/Customer → Quotation → Order → Dispatch → Invoice

| # | Check | Result |
|---|---|---|
| A1 | Order create | |
| A2 | Stock reserve / pick | |
| A3 | Dispatch ke baad stock kam | |
| A4 | Invoice bane | |

### Flow B — Purchase

Vendor → PO → GRN → Stock up

| # | Check | Result |
|---|---|---|
| B1 | PO create / approve | |
| B2 | GRN post | |
| B3 | Stock badhe | |
| B4 | AP / supplier side update, agar bill bana | |

### Flow C — HR leave

Employee → Leave submit → Approve → Balance update

| # | Check | Result |
|---|---|---|
| C1 | Leave submit | |
| C2 | Approve | |
| C3 | Balance sahi | |

### Flow D — Invite user

Invite → Sign up → Accept → Role ke hisaab se menu

| # | Check | Result |
|---|---|---|
| D1 | Invite | |
| D2 | Accept | |
| D3 | Limited menu | |

---

## 13. Yeh fail nahi, known limitation hai

Inko Fail mat likho, jab tak page crash na ho:

| Item | Sahi behaviour |
|---|---|
| WhatsApp / email send | Draft / simulated |
| Bank feed | Connected nahi |
| Document OCR | Live nahi. File save ho sakti hai |
| Payroll | Draft only, payout nahi |
| Demo request email | Form save ho sakta hai, mail simulated |
| RFQ / n8n / extra industries | Is release mein nahi |
| Seed documents | Kuch rows pe `No file` |

---

## 14. Final score

| Area | Pass | Fail | Notes |
|---|---|---|---|
| Start / health | | | |
| Landing | | | |
| Owner login / Home | | | |
| Sales | | | |
| Procurement | | | |
| Inventory | | | |
| Finance | | | |
| HR | | | |
| Approvals / Documents | | | |
| AI | | | |
| Settings / Invite | | | |
| Role security | | | |
| 4 business flows | | | |

**Ready for client demo?**  
Tabhi haan, jab Owner login, Sales, Stock, Purchase, Finance, HR, Approvals, aur Invite test Pass hon.

Fail items ki list:

1.  
2.  
3.  
