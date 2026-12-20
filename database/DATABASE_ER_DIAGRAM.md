# GNANOVA Agentic Business OS — Entity-Relationship Diagrams

**Version:** 1.0.0  
**Total Entities:** 111 tables across 11 domains (A–K)  
**Companion Schema:** [SUPABASE_SCHEMA.sql](file:///c:/Users/choud/Downloads/BUSSINESS%20OS/database/SUPABASE_SCHEMA.sql)

---

## 1. End-to-End Trading & Distribution Spine

```mermaid
flowchart LR
    LEAD["Lead & Source"] --> OPP["Opportunity"]
    OPP --> QT["Quotation"]
    QT --> SO["Sales Order"]
    SO --> RES["Stock Reservation"]
    SO --> PICK["Pick List"]
    PICK --> DISP["Dispatch & POD"]
    DISP --> SM["stock_movements (-qty)"]
    DISP --> INV["Sales Invoice"]
    INV --> AR["accounts_receivable"]
    INV --> JE1["journal_entries (Revenue/AR)"]
    RCP["Customer Receipt"] --> RA["receipt_allocations"]
    RA --> AR

    PR["Purchase Requisition"] --> VQ["Vendor Quotation"]
    VQ --> PO["Purchase Order"]
    PO --> GRN["Goods Receipt"]
    GRN --> SM2["stock_movements (+qty, WAC)"]
    PO --> SI["Supplier Invoice"]
    SI --> AP["accounts_payable"]
    SP["Supplier Payment"] --> SPA["supplier_payment_allocations"]
    SPA --> AP
```

---

## 2. Domain A & B — SaaS Foundation & Master Data

```mermaid
erDiagram
    tenants ||--o| tenant_settings : "configures"
    tenants ||--o{ branches : "has"
    tenants ||--o{ departments : "has"
    tenants ||--o{ roles : "defines"
    tenants ||--o{ memberships : "grants"
    tenants ||--o{ user_invitations : "issues"
    tenants ||--o{ document_sequences : "numbers"
    tenants ||--o{ tax_codes : "defines"
    tenants ||--o{ cost_centres : "tracks"
    tenants ||--o{ audit_logs : "records"
    tenants ||--o{ idempotency_keys : "dedupes"

    branches ||--o{ locations : "contains"
    branches ||--o{ warehouses : "operates"
    branches ||--o{ departments : "scopes"
    departments ||--o{ departments : "parent"
    cost_centres ||--o{ cost_centres : "parent"

    user_profiles ||--o{ memberships : "holds"
    memberships ||--o{ membership_roles : "assigned"
    roles ||--o{ membership_roles : "maps"
    memberships ||--o{ membership_branch_access : "scoped_to"
    branches ||--o{ membership_branch_access : "allows"
    roles ||--o{ role_permissions : "grants"
    permissions ||--o{ role_permissions : "included_in"

    product_categories ||--o{ product_categories : "parent"
    product_categories ||--o{ products : "classifies"
    units_of_measure ||--o{ products : "base_uom"
    tax_codes ||--o{ products : "defaults"
    products ||--o{ product_uom_conversions : "converts"

    customers ||--o{ customer_contacts : "has"
    customers ||--o{ customer_addresses : "has"
    vendors ||--o{ vendor_contacts : "has"
    vendors ||--o{ vendor_bank_accounts : "stores_masked"
```

---

## 3. Domain C & D — Sales, Fulfilment & Inventory

```mermaid
erDiagram
    lead_sources ||--o{ leads : "attributes"
    leads ||--o{ lead_activities : "logs"
    leads ||--o{ opportunities : "converts_to"
    customers ||--o{ opportunities : "owns"
    opportunities ||--o{ opportunity_stage_history : "history"
    customers ||--o{ quotations : "receives"
    opportunities ||--o{ quotations : "produces"
    quotations ||--o{ quotation_items : "lines"
    quotations ||--o| sales_orders : "converts_once"
    customers ||--o{ sales_orders : "places"
    sales_orders ||--o{ sales_order_items : "lines"
    sales_orders ||--o{ pick_lists : "picks"
    pick_lists ||--o{ pick_list_items : "lines"
    sales_orders ||--o{ dispatches : "ships"
    dispatches ||--o{ dispatch_items : "lines"
    sales_orders ||--o{ invoices : "bills"
    dispatches ||--o{ invoices : "triggers"
    invoices ||--o{ invoice_items : "lines"
    customers ||--o{ customer_receipts : "pays"
    customer_receipts ||--o{ receipt_allocations : "allocates"
    invoices ||--o{ receipt_allocations : "settled_by"
    sales_orders ||--o{ sales_returns : "returns"
    sales_returns ||--o{ sales_return_items : "lines"

    warehouses ||--o{ stock_balances : "summarizes"
    products ||--o{ stock_balances : "tracks"
    warehouses ||--o{ stock_movements : "ledger"
    products ||--o{ stock_movements : "moves"
    stock_movements ||--o| stock_movements : "reverses"
    sales_order_items ||--o{ stock_reservations : "reserves"
    warehouses ||--o{ stock_transfers : "from_to"
    stock_transfers ||--o{ stock_transfer_items : "lines"
    warehouses ||--o{ stock_adjustments : "adjusts"
    stock_adjustments ||--o{ stock_adjustment_items : "lines"
    warehouses ||--o{ stock_counts : "counts"
    stock_counts ||--o{ stock_count_items : "lines"
```

---

## 4. Domain E & F — Procurement & Double-Entry Finance

```mermaid
erDiagram
    purchase_requisitions ||--o{ purchase_requisition_items : "lines"
    purchase_requisitions ||--o{ vendor_quotations : "solicits"
    vendors ||--o{ vendor_quotations : "submits"
    vendor_quotations ||--o{ vendor_quotation_items : "lines"
    vendors ||--o{ purchase_orders : "receives"
    purchase_requisitions ||--o{ purchase_orders : "sources"
    vendor_quotations ||--o{ purchase_orders : "awards"
    purchase_orders ||--o{ purchase_order_items : "lines"
    purchase_orders ||--o{ goods_receipts : "received_via"
    goods_receipts ||--o{ goods_receipt_items : "lines"
    purchase_order_items ||--o{ goods_receipt_items : "receives"
    vendors ||--o{ supplier_invoices : "bills"
    purchase_orders ||--o{ supplier_invoices : "matches"
    goods_receipts ||--o{ supplier_invoices : "verifies"
    supplier_invoices ||--o{ supplier_invoice_items : "lines"
    vendors ||--o{ supplier_payments : "paid"
    supplier_payments ||--o{ supplier_payment_allocations : "allocates"
    supplier_invoices ||--o{ supplier_payment_allocations : "settled_by"

    chart_of_accounts ||--o{ chart_of_accounts : "parent"
    accounting_periods ||--o{ journal_entries : "scopes"
    journal_entries ||--o| journal_entries : "reverses"
    journal_entries ||--o{ journal_lines : "balances"
    chart_of_accounts ||--o{ journal_lines : "posts_to"
    cost_centres ||--o{ journal_lines : "tags"
    invoices ||--o| accounts_receivable : "opens"
    supplier_invoices ||--o| accounts_payable : "opens"
    expenses }o--o| journal_entries : "posts_to"
    bank_accounts ||--o{ cash_transactions : "records"
```

---

## 5. Domain G — HR, Restricted Compensation, Recruitment & Payroll

```mermaid
erDiagram
    departments ||--o{ employees : "employs"
    departments }o--o| employees : "head_employee"
    branches ||--o{ employees : "assigns"
    employees ||--o{ employees : "manages"
    user_profiles ||--o| employees : "links_login"
    employees ||--o{ employee_compensation : "restricted_pay"
    employees ||--o{ attendance : "daily_log"
    attendance ||--o| attendance : "corrects"
    leave_types ||--o{ leave_balances : "tracks"
    employees ||--o{ leave_balances : "holds"
    employees ||--o{ leave_requests : "submits"
    leave_types ||--o{ leave_requests : "categorizes"
    employees ||--o{ employee_expenses : "claims"
    employee_expenses }o--o| expenses : "hands_over"

    departments ||--o{ job_openings : "opens"
    job_openings ||--o{ job_applications : "receives"
    candidates ||--o{ job_applications : "applies"
    job_applications ||--o{ interviews : "schedules"
    employees ||--o{ interviews : "interviews"

    payroll_import_batches ||--o{ payroll_import_rows : "contains"
    employees ||--o{ payroll_import_rows : "maps"
    payroll_import_batches ||--o| payroll_journal_drafts : "drafts"
    journal_entries ||--o| payroll_journal_drafts : "handoff"
```

---

## 6. Domain H, I, J & K — Workflow, Documents, AI Agents & Integrations

```mermaid
erDiagram
    workflow_definitions ||--o{ workflow_instances : "spawns"
    workflow_instances ||--o{ approval_steps : "executes"
    roles ||--o{ approval_steps : "approver_role"
    approval_steps ||--o{ approval_requests : "assigns"
    approval_requests ||--o{ approval_history : "immutable_log"

    documents ||--o{ document_versions : "versions"
    documents ||--o| document_versions : "current_version"
    documents ||--o{ document_extraction_jobs : "extracts"
    document_versions ||--o{ document_extraction_jobs : "parsed_from"

    ai_agents ||--o{ agent_policies : "governed_by"
    ai_agents ||--o{ agent_runs : "runs"
    agent_policies ||--o{ agent_runs : "constrains"
    agent_runs ||--o{ agent_tool_executions : "invokes"
    agent_runs ||--o{ agent_approvals : "requests_review"
    agent_runs ||--o{ agent_execution_logs : "telemetry"

    integrations ||--o{ integration_events : "executes"
    integrations ||--o{ webhook_events : "receives"
```
