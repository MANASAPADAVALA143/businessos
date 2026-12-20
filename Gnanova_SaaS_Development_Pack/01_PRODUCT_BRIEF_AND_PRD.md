# 1. Product Brief and Product Requirements Document

## 1.1 Product definition
Gnanova Agentic Business OS is a configurable business operations platform for small and medium businesses. It connects sales, procurement, inventory, finance, workforce, approvals, documents, workflows and management intelligence through a shared business core. Industry packs add domain-specific terminology, fields, workflows, KPIs and validations.

The initial industry configuration is **Trading & Distribution**. The long-term platform is multi-industry, but additional industry packs must not be built until the first configuration works end-to-end.

## 1.2 Product promise
One configurable platform to run everyday business operations, understand what is happening, and safely delegate repeatable work to AI agents.

## 1.3 Target customer
Primary: wholesalers, distributors and trading companies needing sales orders, purchasing, inventory, warehouses, dispatch, vendor/customer accounts and receivables.
Secondary: SMEs needing customer management, procurement, expenses, approvals and cash visibility.
Multi-branch consolidation is a later capability unless already supported.

## 1.4 Product objectives
- Deliver a working application, not static dashboards.
- Reuse a common business core and configurable industry packs.
- Complete one coherent Trading & Distribution operating flow.
- Connect operational transactions to finance through traceable source references.
- Add AI agents with scoped permissions, approval gates, logs and safe failure handling.
- Extend the existing codebase where the Master Development Prompt applies; preserve working features.

## 1.5 Personas and access
| Persona | Primary needs | Typical access |
|---|---|---|
| Owner / Admin | Company setup, users, policies, overall visibility | Tenant administration |
| Sales Manager | Pipeline, quotations, orders, team performance | Sales management |
| Salesperson | Leads, customers, follow-ups, quotations | Assigned/authorized sales records |
| Procurement Manager | Requisitions, vendors, RFQs, purchase orders | Procurement |
| Warehouse Manager | Stock, receipts, transfers, pick/pack/dispatch | Inventory and fulfilment |
| Finance Manager / CFO | AR, AP, journals, payroll drafts, reports | Restricted finance |
| HR Manager | Employee records, leave, attendance, payroll inputs | Restricted HR |
| Employee | Own profile, leave, attendance, expenses | Self-service subset |
| Approver | Review assigned approval tasks | Explicit approval scope |
| Auditor | Read-only audit and transaction history | Approved read-only scope |

## 1.6 Product surfaces
### Public website
Home, Platform, Solutions/Industries, AI Agents, Modules, Security, Pricing (Contact us until approved), Book a Demo/Contact, Login.
No fabricated customer logos, testimonials, certifications, compliance claims or performance metrics.

### Authenticated application
- Overview: Business Command Centre, My Tasks, Alerts, Approvals
- Sales & CRM: Leads, Customers, Contacts, Opportunities, Quotations, Sales Orders, Sales Invoices, Receipts, Returns
- Procurement: Purchase Requests, RFQs/Quotations, Vendors, Purchase Orders, Goods Receipts, Supplier Invoices
- Inventory: Items, Categories, Warehouses, Stock Ledger, Transfers, Adjustments, Reorder Rules, Stock Counts
- Delivery & Operations: Pick Lists, Packing, Dispatch, Delivery Tracking, Returns
- Finance: AR, AP, Expenses, Cash & Bank, Journals, Chart of Accounts, Financial Reports
- People: Employee Directory, Attendance, Leave, Expense Claims, Payroll Inputs (no payroll payment execution in MVP)
- Workflows: Approval Inbox, Workflow Definitions, Delegations, Execution History
- Documents: Library, Uploads, Extraction Queue, Matching Exceptions
- AI Workspace: Agent Overview, Ask Business OS, Recommendations, Agent Runs, Human Review Queue, Agent Policies
- Reports: Sales, Procurement, Inventory, Receivables, Payables, Cash, Profitability, Audit
- Administration: Company, Branches, Users, Roles, Permissions, Industry Configuration, Integrations, Audit Logs

Do not create empty navigation pages for modules outside the approved release scope.

## 1.7 Functional requirements
### Platform and administration
- Company tenant: legal/display name, base currency, timezone, fiscal year, contact details.
- Branches, locations, departments and warehouses as distinct master data.
- User invitation, activation/deactivation, role assignment.
- Tenant isolation on every data path.
- Configurable numbering, currency, tax settings and approval thresholds.
- Auditable company configuration changes.

### CRM and sales
- Customer/contact master with addresses, tax identifiers, credit terms/limits and status.
- Leads/opportunities with owner, source, stage, next action and activity history.
- Duplicate-aware lead conversion.
- Quotations with items, quantities, prices, discounts, taxes and validity.
- Approval when discount/credit policies require it.
- Accepted quotation converts to a traceable sales order.
- Stock availability/reservation; partial fulfilment, cancellation and returns.
- Invoice generation from eligible fulfilment; prevent duplicates.

### Procurement
- Vendor master with restricted bank details.
- Purchase requisitions with reason, item, quantity, required date and cost centre.
- Approval matrix.
- RFQs and vendor quote comparison.
- Purchase orders from approved requisitions.
- Partial receipts, cancellation and vendor performance.

### Inventory and fulfilment
- Item/SKU/category/UOM/tax category/reorder parameters.
- Warehouse and optional bin/location masters.
- Receipts, issues, transfers, returns, adjustments and stock counts.
- Controlled, auditable stock movement ledger; never overwrite history to correct it.
- Consistent on-hand, reserved, available and in-transit calculations.
- Select and document costing method before accounting valuation is implemented.
- Low-stock, negative-stock prevention, slow-moving and unusual-adjustment alerts.
- Pick, pack, dispatch, delivery exceptions, partial delivery and proof-of-delivery reference.

### Finance
- Chart of accounts, accounting periods, journals and mappings.
- Customer invoices, receipts, supplier invoices, payments and expenses.
- AR/AP ageing, cash/bank views, basic P&L and trial balance.
- Balanced double-entry journals for posted accounting transactions.
- Explicit draft/submitted/approved/posted/reversed/cancelled states.
- Source-document links, posting references and reversal entries.
- Dashboard totals are not a substitute for an accounting ledger.

### People and HR
- Employee profile, department, designation, reporting manager and work location.
- Attendance import/manual records with source and correction history.
- Leave request/approval and policy-defined leave balances.
- Employee expense claims and approvals.
- Payroll register import/validation, summary, variance and journal draft only; no salary payment or statutory filing in MVP.

### Workflows and approvals
- Configurable steps, approver roles, amount thresholds, branch/cost-centre conditions and escalation.
- Submit, approve, reject, return, delegate and cancel.
- Enforce segregation of duties where required.
- Record actor, decision, timestamp, comments, previous and resulting state.
- Idempotent and concurrency-safe decisions.

### Documents
- Secure upload, classification, preview and access control.
- Extract invoice/purchase document fields into a reviewable draft.
- Show confidence, source page/region where available, missing fields and validation exceptions.
- Never post extracted values without validation and approval.
- Preserve original, extracted values, reviewer changes and processing history.

## 1.8 HR Assistant requirements
- HR dashboard KPIs calculated from actual seeded/imported records.
- Employee directory with profile, history, search/filter, CSV import/export.
- 20–30 fictional employee records for demo only.
- Recruitment workspace: job openings, candidates, sources, application status, interviews, feedback, offers and pipeline.
- Attendance: daily register, present/absent/leave/late, CSV import, corrections, monthly summaries and missing-attendance alerts.
- Leave: types, application, dates, balance, approval, rejection reason, calendar and department summary.
- Payroll intelligence: import, employee ID validation, duplicate detection, missing/invalid amounts, inactive employees, salary variance, department cost, journal draft and reconciliation preparation.
- Expense claims with receipt, approval and finance handover.
- HR policy/document assistant must cite the source document/section and must not invent policy rules.
- Chat must show source records, explain findings, prepare drafts and require confirmation for permitted workflow initiation.

## 1.9 Sales Agent requirements
- Sales dashboard: leads, qualified leads, opportunities, pipeline value, won/lost, revenue, target achievement, conversion, follow-ups, overdue follow-ups, top customers, salesperson performance and product sales.
- At least 30 fictional leads with varied sources/statuses for demo only.
- Lead import, assignment, qualification, activity history and duplicate-aware conversion.
- Customer profile linked to opportunities, quotations, orders, invoices, receipts, outstanding balance and interactions.
- Pipeline stages: New → Qualified → Proposal → Negotiation → Won/Lost.
- Follow-up reminders, communication history, priority, email/WhatsApp draft; mock/test delivery only.
- Quotation creation, PDF preview if supported, approval and order conversion.
- Connect order → inventory availability → reservation → pick → dispatch → invoice.
- Customer/revenue intelligence: top customers, declining purchases, overdue invoices, repeat frequency, profitability only when cost data exists, preferences and last purchase.
- Forecasts are labelled estimates, never confirmed revenue.

## 1.10 Cross-department workflows
- HR payroll import → validation → HR review → payroll summary → department cost → Finance journal draft → Finance approval/posting through existing Finance process → CFO dashboard.
- Sales customer → quotation → approved order → dispatch → invoice → AR → receipt → outstanding balance → Finance dashboard.
- Sales order → warehouse availability → reservation → pick list → dispatch → inventory movement → low-stock alert/replenishment proposal.
- Retain campaign/source data from lead through opportunity and won revenue; calculate ROI only where spend and revenue attribution are reliable.
- Employee links to department, manager, location, approved leave and workforce cost.

## 1.11 Non-functional requirements
- Security: tenant isolation, server-side authorization, least privilege, secure secrets, audit.
- Reliability: transactions, idempotency, concurrency control, retries, failure visibility.
- Performance: establish baselines and load targets after repository/environment audit; do not invent an SLA.
- Accessibility: keyboard navigation, readable contrast, semantic controls and responsive layouts.
- Maintainability: modular boundaries, typed contracts, migrations, tests and documented decisions.
- Observability: structured logs, correlation IDs, metrics and actionable alerts.
- Data integrity: no silent mutation/deletion of posted stock/finance history.

## 1.12 Explicit exclusions for MVP
- Real payroll disbursement or statutory filing.
- Live bank/payment execution.
- Unapproved live email/WhatsApp/bulk communications.
- Automatic posting of extracted documents.
- Unrestricted autonomous AI writes.
- Additional industry packs before Trading & Distribution is end-to-end.
- Claims that a connector is live unless actually connected and tested.

## 1.13 Success criteria
- A user can complete an end-to-end sales and fulfilment transaction with traceable inventory and finance records.
- A purchase can be requested, approved, ordered, received and reflected in stock.
- HR payroll import produces validated summaries and a Finance journal draft without payment execution.
- Sales/HR agents answer from authorized records and show sources.
- Cross-tenant access tests fail safely.
- Every dashboard KPI reconciles to source records.
- No high-impact action bypasses required approval.
