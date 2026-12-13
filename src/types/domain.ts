export type RoleCode =
  | 'OWNER_ADMIN'
  | 'SALES'
  | 'PROCUREMENT'
  | 'WAREHOUSE'
  | 'FINANCE_MAKER'
  | 'FINANCE_APPROVER'
  | 'AUDITOR';

export type AgentCode =
  | 'ORCHESTRATOR'
  | 'CFO_AGENT'
  | 'SALES_AGENT'
  | 'PROCUREMENT_AGENT'
  | 'INVENTORY_AGENT'
  | 'COLLECTIONS_AGENT'
  | 'DOCUMENT_AGENT';

export type AutonomyLevel = 'L0' | 'L1' | 'L2' | 'L3';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: RoleCode;
  department: string;
  branch_id: string;
  avatar_initials: string;
}

export interface Tenant {
  id: string;
  legal_name: string;
  display_name: string;
  tax_no: string;
  currency: string;
  timezone: string;
  industry_pack: string;
  fiscal_year_start: string;
  is_demo: boolean;
}

export interface Branch {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  is_hq: boolean;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface Warehouse {
  id: string;
  tenant_id: string;
  branch_id: string;
  code: string;
  name: string;
  city: string;
  capacity_pct: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface Lead {
  id: string;
  tenant_id: string;
  company_name: string;
  contact_name: string;
  email: string;
  phone: string;
  source: 'WEBSITE_DEMO' | 'REFERRAL' | 'INBOUND' | 'TRADE_SHOW';
  stage: 'NEW' | 'QUALIFIED' | 'PROPOSAL' | 'CONVERTED' | 'LOST';
  estimated_value: number;
  owner_id: string;
  owner_name: string;
  next_action: string;
  created_at: string;
}

export interface Customer {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  gstin: string;
  city: string;
  state: string;
  credit_limit: number;
  payment_terms_days: number;
  outstanding_ar: number;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  status: 'ACTIVE' | 'ON_HOLD';
}

export interface Vendor {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  gstin: string;
  city: string;
  category: string;
  payment_terms_days: number;
  outstanding_ap: number;
  on_time_rate: number;
  contact_name: string;
  contact_email: string;
  status: 'ACTIVE' | 'BLOCKED';
}

export interface Item {
  id: string;
  tenant_id: string;
  sku: string;
  name: string;
  category: string;
  category_id?: string;
  uom: string;
  uom_id?: string;
  hsn_code: string;
  gst_rate: number;
  tax_code_id?: string;
  standard_cost: number;
  selling_price: number;
  reorder_point: number;
  reorder_qty: number;
  preferred_vendor_id: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface ItemCategory {
  id: string;
  name: string;
}

export interface UnitOfMeasure {
  id: string;
  code: string;
  name: string;
}

export interface TaxCode {
  id: string;
  code: string;
  name: string;
  rate: number;
}

export interface StockBalance {
  id: string;
  tenant_id: string;
  item_id: string;
  warehouse_id: string;
  on_hand_qty: number;
  reserved_qty: number;
  available_qty: number;
  avg_unit_cost: number;
}

export interface StockMovement {
  id: string;
  tenant_id: string;
  item_id: string;
  warehouse_id: string;
  movement_type: 'OPENING_BALANCE' | 'PURCHASE_RECEIPT' | 'SALES_DISPATCH' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'ADJUSTMENT' | 'SALES_RETURN';
  qty_delta: number;
  unit_cost: number;
  reference_type: string;
  reference_no: string;
  created_by: string;
  created_at: string;
}

export interface StockTransfer {
  id: string;
  tenant_id: string;
  transfer_no: string;
  item_id: string;
  from_warehouse_id: string;
  to_warehouse_id: string;
  qty: number;
  status: 'COMPLETED' | 'IN_TRANSIT';
  created_by: string;
  created_at: string;
}

export interface DocumentLine {
  id: string;
  item_id: string;
  sku: string;
  item_name: string;
  qty: number;
  unit_price: number;
  discount_pct: number;
  gst_rate: number;
  line_total: number;
}

export interface Quotation {
  id: string;
  tenant_id: string;
  quote_no: string;
  customer_id: string;
  customer_name: string;
  quote_date: string;
  valid_until: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'CONVERTED' | 'REJECTED';
  subtotal: number;
  tax_total: number;
  grand_total: number;
  lines: DocumentLine[];
  created_by: string;
  sales_order_id?: string;
}

export interface SalesOrder {
  id: string;
  tenant_id: string;
  order_no: string;
  quotation_id?: string;
  quote_no?: string;
  customer_id: string;
  customer_name: string;
  warehouse_id: string;
  order_date: string;
  status: 'APPROVED' | 'PICKED' | 'DISPATCHED' | 'INVOICED' | 'CANCELLED';
  subtotal: number;
  tax_total: number;
  grand_total: number;
  lines: DocumentLine[];
  created_by: string;
}

export interface PickList {
  id: string;
  tenant_id: string;
  pick_no: string;
  sales_order_id: string;
  order_no: string;
  warehouse_id: string;
  status: 'OPEN' | 'PICKED' | 'DISPATCHED';
  assigned_to: string;
  created_at: string;
}

export interface Shipment {
  id: string;
  tenant_id: string;
  shipment_no: string;
  sales_order_id: string;
  order_no: string;
  customer_name: string;
  warehouse_id: string;
  carrier: string;
  tracking_no: string;
  dispatched_at: string;
  status: 'DISPATCHED' | 'IN_TRANSIT' | 'DELIVERED';
}

export interface SalesInvoice {
  id: string;
  tenant_id: string;
  invoice_no: string;
  sales_order_id?: string;
  order_no?: string;
  customer_id: string;
  customer_name: string;
  invoice_date: string;
  due_date: string;
  status: 'DRAFT' | 'POSTED' | 'PARTIAL' | 'COMPLETED' | 'OVERDUE';
  subtotal: number;
  tax_total: number;
  grand_total: number;
  amount_paid: number;
  balance_due: number;
  lines: DocumentLine[];
  journal_entry_id?: string;
}

export interface CustomerReceipt {
  id: string;
  tenant_id: string;
  receipt_no: string;
  invoice_id: string;
  invoice_no: string;
  customer_id: string;
  customer_name: string;
  receipt_date: string;
  amount: number;
  payment_method: 'NEFT' | 'RTGS' | 'UPI' | 'CHEQUE';
  reference_no: string;
  journal_entry_id?: string;
  created_by: string;
}

export interface SalesReturn {
  id: string;
  tenant_id: string;
  return_no: string;
  invoice_no: string;
  customer_name: string;
  item_name: string;
  qty: number;
  reason: string;
  credit_amount: number;
  status: 'APPROVED' | 'RECEIVED';
  created_at: string;
}

export interface PurchaseRequisition {
  id: string;
  tenant_id: string;
  pr_no: string;
  requested_by: string;
  requested_by_name: string;
  department: string;
  required_date: string;
  reason: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CONVERTED';
  estimated_total: number;
  source_agent_approval_id?: string;
  lines: {
    id: string;
    item_id: string;
    sku: string;
    item_name: string;
    qty: number;
    estimated_unit_cost: number;
    line_total: number;
  }[];
  created_at: string;
}

export interface PurchaseOrder {
  id: string;
  tenant_id: string;
  po_no: string;
  pr_id?: string;
  pr_no?: string;
  vendor_id: string;
  vendor_name: string;
  warehouse_id: string;
  order_date: string;
  expected_date: string;
  status: 'DRAFT' | 'ISSUED' | 'PARTIAL_RECEIVED' | 'RECEIVED';
  subtotal: number;
  tax_total: number;
  grand_total: number;
  lines: {
    id: string;
    item_id: string;
    sku: string;
    item_name: string;
    qty_ordered: number;
    qty_received: number;
    unit_cost: number;
    gst_rate: number;
    line_total: number;
  }[];
}

export interface GoodsReceipt {
  id: string;
  tenant_id: string;
  grn_no: string;
  po_id: string;
  po_no: string;
  vendor_name: string;
  warehouse_id: string;
  receipt_date: string;
  status: 'DRAFT' | 'POSTED';
  lines: {
    id: string;
    item_id: string;
    sku: string;
    item_name: string;
    qty_received: number;
    qty_accepted: number;
    unit_cost: number;
  }[];
  posted_by?: string;
}

export interface SupplierInvoice {
  id: string;
  tenant_id: string;
  bill_no: string;
  vendor_id: string;
  vendor_name: string;
  po_no?: string;
  grn_no?: string;
  bill_date: string;
  due_date: string;
  po_amount: number;
  grn_amount: number;
  billed_amount: number;
  variance_amount: number;
  match_status:
    | 'MATCHED'
    | 'THREE_WAY_TOTAL_VARIANCE'
    | 'MISMATCH_EXCEPTION'
    | 'QTY_EXCEEDS_GRN'
    | 'PENDING_MATCH'
    | 'PENDING'
    | 'OVERRIDE_APPROVED';
  status: 'DRAFT' | 'NEEDS_REVIEW' | 'APPROVED' | 'PAID';
  extraction_job_id?: string;
}

export interface ChartAccount {
  id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  balance: number;
  is_system: boolean;
}

export interface FiscalPeriod {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  status: 'OPEN' | 'CLOSED';
}

export interface JournalLine {
  id: string;
  account_code: string;
  account_name: string;
  debit: number;
  credit: number;
  memo?: string;
}

export interface JournalEntry {
  id: string;
  tenant_id: string;
  journal_no: string;
  entry_date: string;
  period_id: string;
  reference_type: string;
  reference_no: string;
  description: string;
  status: 'DRAFT' | 'POSTED' | 'REVERSED';
  total_debit: number;
  total_credit: number;
  lines: JournalLine[];
  posted_by: string;
  created_at: string;
}

export interface ExpenseRecord {
  id: string;
  tenant_id: string;
  expense_no: string;
  category: string;
  vendor_or_payee: string;
  expense_date: string;
  amount: number;
  gst_amount: number;
  status: 'DRAFT' | 'APPROVED' | 'POSTED';
  created_by: string;
}

export interface BankAccount {
  id: string;
  bank_name: string;
  account_no_masked: string;
  ifsc: string;
  account_type: 'CURRENT' | 'OD_CC';
  gl_balance: number;
  bank_statement_balance: number;
  last_reconciled: string;
}

export interface Employee {
  id: string;
  emp_code: string;
  full_name: string;
  designation: string;
  department: string;
  branch_name: string;
  email: string;
  status: 'ACTIVE' | 'ON_LEAVE';
  leave_balance_days: number;
}

export interface AttendanceRecord {
  id: string;
  emp_code: string;
  employee_name: string;
  date: string;
  check_in: string;
  check_out: string;
  status: 'PRESENT' | 'HALF_DAY' | 'LEAVE' | 'WFH';
  source: 'BIOMETRIC' | 'MANUAL';
}

export interface LeaveRequest {
  id: string;
  emp_code: string;
  employee_name: string;
  leave_type: 'CASUAL' | 'SICK' | 'EARNED';
  from_date: string;
  to_date: string;
  days: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface ExpenseClaim {
  id: string;
  claim_no: string;
  employee_name: string;
  category: string;
  claim_date: string;
  amount: number;
  description: string;
  status: 'SUBMITTED' | 'APPROVED' | 'REIMBURSED';
}

export interface ApprovalTask {
  id: string;
  tenant_id: string;
  entity_type: 'PURCHASE_REQUISITION' | 'QUOTATION' | 'SUPPLIER_INVOICE' | 'EXPENSE' | 'LEAVE_REQUEST';
  entity_id: string;
  entity_no: string;
  title: string;
  amount: number;
  initiator_id: string;
  initiator_name: string;
  required_role: RoleCode;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  created_at: string;
  decided_by?: string;
  decided_at?: string;
  comments?: string;
}

export interface DocumentRecord {
  id: string;
  tenant_id: string;
  file_name: string;
  doc_type: 'SUPPLIER_INVOICE' | 'POD' | 'PO_COPY' | 'TAX_CERTIFICATE';
  file_size_kb: number;
  storage_path: string;
  uploaded_by: string;
  uploaded_at: string;
  extraction_status: 'PENDING' | 'NEEDS_REVIEW' | 'VERIFIED';
}

export interface ExtractionJob {
  id: string;
  tenant_id: string;
  document_id: string;
  file_name: string;
  status: 'PROCESSING' | 'NEEDS_REVIEW' | 'APPROVED' | 'REJECTED';
  confidence_score: number;
  extracted_fields: {
    vendor_name: string;
    invoice_no: string;
    invoice_date: string;
    po_no: string;
    grn_no: string;
    subtotal: number;
    gst_amount: number;
    grand_total: number;
    line_items: { description: string; qty: number; unit_price: number; total: number }[];
  };
  validation_flags: string[];
  linked_bill_id?: string;
  created_at: string;
}

export interface AgentPolicy {
  agent_code: AgentCode;
  display_name: string;
  description: string;
  is_enabled: boolean;
  max_autonomy: AutonomyLevel;
  auto_approve_max_amount: number;
  allowed_tools: string[];
  escalation_role: RoleCode;
}

export interface AgentRun {
  id: string;
  tenant_id: string;
  agent_code: AgentCode;
  prompt: string;
  status: 'COMPLETED' | 'FAILED' | 'AWAITING_APPROVAL';
  duration_ms: number;
  summary?: string;
  requires_approval?: boolean;
  verified_facts: string[];
  assumptions: string[];
  recommendations: string[];
  proposed_action?: {
    action_type: string;
    summary: string;
    estimated_impact: number;
    requires_approval: boolean;
  };
  triggered_by: string;
  created_at: string;
}

export interface AgentApproval {
  id: string;
  tenant_id: string;
  agent_code: AgentCode;
  action_type: 'CREATE_DRAFT_PR' | 'DRAFT_PURCHASE_REQUISITION' | 'SEND_COLLECTION_REMINDER' | 'FLAG_THREE_WAY_MISMATCH';
  title: string;
  rationale: string;
  evidence: string[];
  payload: Record<string, unknown>;
  estimated_amount: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  created_at: string;
  reviewed_by?: string;
  reviewed_at?: string;
  review_notes?: string;
  resulting_entity_no?: string;
}

export interface AuditEvent {
  id: string;
  tenant_id: string;
  actor_id: string;
  actor_name: string;
  actor_role: RoleCode;
  action: string;
  entity_type: string;
  entity_no: string;
  details: string;
  created_at: string;
}

export interface DomainEvent {
  id: string;
  tenant_id: string;
  event_type: string;
  entity_no: string;
  status: 'PROCESSED' | 'QUEUED';
  n8n_workflow: string;
  created_at: string;
}
