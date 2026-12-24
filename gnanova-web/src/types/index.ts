export type RoleId =
  | 'OWNER_ADMIN'
  | 'SALES'
  | 'PROCUREMENT'
  | 'WAREHOUSE'
  | 'FINANCE_MAKER'
  | 'FINANCE_APPROVER'
  | 'HR_MANAGER'
  | 'AUDITOR';

export interface RoleDefinition {
  id: RoleId;
  label: string;
  user: string;
  email: string;
  initials: string;
}

export type WorkspaceId = 'aster' | 'tenant-b';
export type DateRangeKey = '7d' | '30d' | '90d';
export type LeadStage = 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'PROPOSAL' | 'WON' | 'LOST';
export type Priority = 'High' | 'Medium' | 'Low';

export interface Lead {
  id: string;
  company: string;
  contact: string;
  email: string;
  phone: string;
  city: string;
  source: string;
  owner: string;
  status: LeadStage;
  priority: Priority;
  value: number;
  lastActivity: string;
  nextFollowUp: string;
  notes: string;
}

export interface Customer {
  id: string;
  name: string;
  classification: 'Enterprise' | 'Mid-Market' | 'Retail';
  city: string;
  gstin: string;
  contact: string;
  creditLimit: number;
  outstanding: number;
  totalPurchases: number;
  lastPurchase: string;
  status: 'Active' | 'On Hold';
  overdueDays: number;
}

export interface Product {
  sku: string;
  id?: string;
  name: string;
  category: string;
  warehouse: string;
  onHand: number;
  reserved: number;
  available: number;
  reorderPoint: number;
  unitCost: number;
  sellPrice: number;
}

export interface Vendor {
  id: string;
  name: string;
  category: string;
  city: string;
  rating: number;
  terms: string;
  openPOs: number;
  payable: number;
}

export interface Quotation {
  id: string;
  dbId?: string;
  customer: string;
  date: string;
  validUntil: string;
  items: number;
  subtotal: number;
  tax: number;
  total: number;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'CONVERTED';
  owner: string;
  warehouse: string;
}

export interface SalesOrder {
  id: string;
  quoteRef: string;
  customer: string;
  date: string;
  warehouse: string;
  total: number;
  stockStatus: 'AVAILABLE' | 'RESERVED' | 'PARTIAL';
  fulfilment: 'PENDING' | 'PACKING' | 'DISPATCHED' | 'DELIVERED';
  invoiceRef: string;
  status: 'DRAFT' | 'APPROVED' | 'INVOICED';
}

export interface Invoice {
  id: string;
  dbId?: string;
  customer: string;
  orderRef: string;
  date: string;
  dueDate: string;
  total: number;
  paid: number;
  balance: number;
  status: 'POSTED' | 'PARTIAL' | 'OVERDUE' | 'PAID';
}

export interface PurchaseRequest {
  id: string;
  dbId?: string;
  requester: string;
  department: string;
  date: string;
  sku: string;
  item: string;
  qty: number;
  estTotal: number;
  reason: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
}

export interface PurchaseOrder {
  id: string;
  dbId?: string;
  vendorId?: string;
  vendor: string;
  date: string;
  expected: string;
  total: number;
  grnStatus: 'PENDING' | 'PARTIAL' | 'RECEIVED';
  status: 'APPROVED' | 'OPEN' | 'CLOSED';
}

export interface GoodsReceipt {
  id: string;
  dbId?: string;
  poRef: string;
  vendor: string;
  warehouse: string;
  date: string;
  qtyReceived: number;
  matchStatus: 'MATCHED' | 'QTY_VARIANCE';
  status: 'POSTED' | 'NEEDS_REVIEW';
}

export interface SupplierBill {
  id: string;
  vendor: string;
  poRef: string;
  grnRef: string;
  billedAmount: number;
  poAmount: number;
  variance: number;
  flag: string;
  status: 'APPROVED' | 'MISMATCH_EXCEPTION';
}

export interface StockMovement {
  id: string;
  date: string;
  sku: string;
  type: 'SALE_DISPATCH' | 'PURCHASE_RECEIPT' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT';
  warehouse: string;
  qty: number;
  ref: string;
  unitCost: number;
}

export interface JournalLine {
  acct: string;
  dr: number;
  cr: number;
}

export interface JournalEntry {
  id: string;
  dbId?: string;
  date: string;
  ref: string;
  memo: string;
  debit: number;
  credit: number;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'POSTED' | 'REVERSED';
  lines: JournalLine[];
}

export interface ExpenseRecord {
  id: string;
  category: string;
  vendor: string;
  date: string;
  amount: number;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'POSTED';
}

export interface Employee {
  id: string;
  dbId?: string;
  name: string;
  department: string;
  designation: string;
  manager: string;
  location: string;
  status: 'Active' | 'On Leave' | 'Inactive';
  monthlyCtc: number;
  email: string;
  joiningDate: string;
  leaveBalance: number;
  todayStatus: 'Present' | 'Late' | 'Missing' | 'Leave' | 'Inactive';
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employee: string;
  department: string;
  type: string;
  from: string;
  to: string;
  days: number;
  reason: string;
  availableDays?: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface JobOpening {
  id: string;
  title: string;
  dept: string;
  location: string;
  applicants: number;
  stage: string;
  openDays: number;
}

export interface Candidate {
  name: string;
  role: string;
  source: string;
  stage: string;
  rating: string;
}

export interface PayrollException {
  row: number;
  empId: string;
  name: string;
  issue: string;
  severity: 'HIGH' | 'MEDIUM';
  amount: number;
}

export interface ApprovalItem {
  id: string;
  type: string;
  ref: string;
  requester: string;
  amount: number;
  date: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  sourceModule: string;
  decisionBy?: string;
  decisionComment?: string;
  decisionTime?: string;
}

export interface AgentProfile {
  id: string;
  name: string;
  autonomy: 'L0' | 'L1' | 'L2';
  status: 'Simulated';
  runs: number;
  pending: number;
  modules: string[];
  desc: string;
}

export interface DocumentItem {
  id: string;
  dbId?: string;
  name: string;
  category: string;
  uploaded: string;
  extraction: 'VERIFIED' | 'NEEDS_REVIEW' | 'EXCEPTIONS_FOUND' | 'NO FILE' | 'STORED';
  confidence: string;
  flag: string;
  bucketName?: string;
  storageKey?: string;
}

export interface WorkflowItem {
  id: string;
  name: string;
  trigger: string;
  steps: number;
  status: 'Simulated';
  lastRun: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
  target: string;
}

export interface AuditLogItem {
  time: string;
  actor: string;
  role: RoleId;
  action: string;
  resource: string;
  note: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  source?: string;
}

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  variant?: 'info' | 'success' | 'warning' | 'error';
}

export interface ApiResult<T> {
  data: T;
  isMock: boolean;
  timestamp: string;
}

export interface Opportunity {
  id: string;
  title: string;
  customer: string;
  stage: 'NEW' | 'QUALIFIED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';
  amount: number;
  probability: number;
  expectedCloseDate: string;
  lostReason: string;
}

export interface FollowUpItem {
  id: string;
  title: string;
  channel: string;
  priority: string;
  status: 'PENDING' | 'COMPLETED' | string;
  dueDate: string;
  isOverdue: boolean;
}

export interface DemoDatabase {
  leads: Lead[];
  opportunities?: Opportunity[];
  followUps?: FollowUpItem[];
  customers: Customer[];
  products: Product[];
  vendors: Vendor[];
  quotations: Quotation[];
  salesOrders: SalesOrder[];
  invoices: Invoice[];
  purchaseRequests: PurchaseRequest[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  supplierBills: SupplierBill[];
  stockMovements: StockMovement[];
  journals: JournalEntry[];
  expenses: ExpenseRecord[];
  employees: Employee[];
  leaveRequests: LeaveRequest[];
  jobs: JobOpening[];
  candidates: Candidate[];
  payrollExceptions: PayrollException[];
  approvals: ApprovalItem[];
  agents: AgentProfile[];
  documents: DocumentItem[];
  workflows: WorkflowItem[];
  notifications: NotificationItem[];
  auditLogs: AuditLogItem[];
}
