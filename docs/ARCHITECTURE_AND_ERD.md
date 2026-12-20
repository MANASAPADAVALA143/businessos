# Gnanova Agentic Business OS — Architecture, ERD & Specification

## 1. Logical Architecture

```mermaid
flowchart TB
  User["Browser / Client (React + TypeScript + Tailwind)"] -->|HTTPS + Supabase JWT| API["FastAPI Backend (gnanova-api)"]
  API --> Auth["Auth & Tenant Context (RBAC + RLS Token)"]
  Auth --> Services["Domain Services (Sales, Procurement, Inventory, Finance, HR, Docs, Workflows)"]
  Auth --> Agents["LangGraph Agent Layer (L0-L2 + Tool Registry + Policy Gate)"]
  Services --> DB["PostgreSQL (Supabase + Row-Level Security)"]
  Agents --> DB
  Services --> Storage["Private Object Storage (Signed URLs)"]
  Services --> Outbox["In-Process Automation Engine (Outbox + Scheduler)"]
  Outbox --> Agents
  Outbox --> Email["Email / Notification Adapter"]
```

---

## 2. Core Domain Entity Inventory (Data Dictionary Summary)

| Domain | Key Tables | Purpose |
| --- | --- | --- |
| **Tenant & Access** | `tenants`, `branches`, `departments`, `warehouses`, `users`, `memberships`, `roles`, `permissions`, `role_permissions` | Multi-tenant isolation (`tenant_id`), org structure, and fine-grained RBAC. |
| **CRM & Sales** | `leads`, `customers`, `quotations`, `quotation_lines`, `sales_orders`, `sales_order_lines`, `stock_reservations`, `sales_invoices`, `receipts`, `sales_returns` | Order-to-Cash lifecycle with credit limits, discount approvals, and stock reservation. |
| **Procurement** | `vendors`, `purchase_requisitions`, `rfqs`, `purchase_orders`, `purchase_order_lines`, `goods_receipts`, `supplier_bills` | Procure-to-Pay lifecycle with approval matrix and 3-way match checks. |
| **Inventory & Delivery** | `products`, `stock_balances`, `stock_movements`, `stock_transfers`, `stock_adjustments`, `stock_counts`, `pick_lists`, `shipments` | Immutable stock movement ledger, weighted-average valuation, and fulfilment tracking. |
| **Finance** | `chart_of_accounts`, `accounting_periods`, `journal_entries`, `journal_lines`, `expenses`, `bank_accounts`, `bank_transactions` | Balanced double-entry accounting (`SUM(debit) == SUM(credit)`), periods, and reversals. |
| **People (HR)** | `employees`, `attendance_records`, `leave_requests`, `leave_balances`, `employee_expenses`, `job_openings`, `candidates` | Workforce records, leave ledger, expense claims, and payroll input preparation. |
| **Workflow & Docs** | `workflow_definitions`, `approval_requests`, `documents`, `document_extraction_jobs` | Maker-checker approval rules, delegations, and AI-assisted document field extraction. |
| **AI & Audit** | `agent_policies`, `agent_runs`, `agent_proposals`, `audit_logs`, `domain_events`, `automation_rules` | Governed L0-L2 AI execution, Human Review Queue, outbox events, and immutable audit trail. |

---

## 3. Key State-Transition Flows

### Quotation & Sales Order
`DRAFT` → `SUBMITTED` *(if discount exceeds threshold)* → `APPROVED` → `CONVERTED` (`Sales Order: CONFIRMED` + stock reserved) → `PICKED / DISPATCHED / DELIVERED` → `INVOICED` → `PAID` (or `CANCELLED` releasing stock reservation).

### Purchase Order & 3-Way Match
`PR: DRAFT` → `SUBMITTED` → `APPROVED` → `CONVERTED` (`PO: DRAFT → SUBMITTED → APPROVED`) → `GRN: POSTED` (stock IN) → `Supplier Bill` (`MATCHED` or `VARIANCE FLAGGED / MISMATCH EXCEPTION`).

### Double-Entry Journal
`DRAFT` → `SUBMITTED` → `APPROVED` *(Maker != Checker enforced)* → `POSTED` *(immutable; corrections via `REVERSED` counter-entry)*.

### AI Agent Run (L0–L2)
`TRIGGERED` → `CONTEXT LOADED` *(tenant + RBAC filtered)* → `READ TOOLS EXECUTED` → `PROPOSAL CREATED (PENDING)` → `HUMAN APPROVED / REJECTED` → `EXECUTED & AUDITED`.

---

## 4. Role-Based Access & AI Agent Matrix

| Role | Operational Scope | Permitted AI Agents |
| --- | --- | --- |
| **Owner / Admin** | Full workspace, RBAC, workflows, approvals | All agents + Business Orchestrator |
| **Sales** | Leads, pipeline, customers, quotations, orders | Sales Agent, Collections Agent |
| **Procurement** | PRs, RFQs, vendors, POs, GRNs | Procurement Agent, Document Agent |
| **Warehouse** | Products, stock ledger, transfers, counts, dispatch | Inventory Agent |
| **Finance Maker / Approver** | Invoices, AP, expenses, journals, reports | CFO Agent, Collections Agent, Document Agent |
| **HR Manager** | Employees, recruitment, attendance, leave, payroll inputs | HR Assistant |
| **Auditor (Read-Only)** | View reports, journals, audit logs | Read-only (no mutation proposals) |

---

## 5. API Contract Groups

Full interactive OpenAPI schema is served by FastAPI at `/docs` and `/openapi.json`:
- **Auth & Tenant:** `/api/v1/auth/*`, `/api/v1/tenants/*`, `/api/v1/public/demo-request`
- **Core Domains & Masters:** `/api/v1/master/*`, `/api/v1/sales/*`, `/api/v1/procurement/*`, `/api/v1/inventory/*`, `/api/v1/operations/*`
- **Finance & HR:** `/api/v1/finance/*`, `/api/v1/hr/*`
- **Workflows, Documents & AI:** `/api/v1/approvals/*`, `/api/v1/workflows/*`, `/api/v1/documents/*`, `/api/v1/agents/*`, `/api/v1/automation/*`
- **Health:** `/healthz`, `/readyz`
