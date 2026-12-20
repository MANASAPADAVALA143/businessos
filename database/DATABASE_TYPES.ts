/**
 * GNANOVA Agentic Business OS — Database TypeScript Definitions
 * File: DATABASE_TYPES.ts
 * Version: 1.0.0
 *
 * Compatible with `@supabase/supabase-js` v2 and React + TypeScript frontends.
 * Mirrors SUPABASE_SCHEMA.sql (PostgreSQL 15+ / 111 canonical tables).
 * Note: Regenerate via `supabase gen types typescript` after running real migrations.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

// ----------------------------------------------------------------------------
// Shared Domain Enums / Status Unions
// ----------------------------------------------------------------------------
export type TenantStatus = 'trial' | 'active' | 'suspended' | 'archived';
export type RecordStatus = 'active' | 'inactive' | 'archived';
export type MembershipStatus = 'invited' | 'active' | 'suspended' | 'revoked';
export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';
export type CostingMethod = 'weighted_average' | 'fifo';
export type AutonomyLevel = 'L0' | 'L1' | 'L2' | 'L3';
export type StorageBucketName =
  | 'business-documents'
  | 'employee-documents'
  | 'customer-attachments'
  | 'transaction-documents';

export type MovementType =
  | 'opening_balance'
  | 'goods_receipt'
  | 'sales_dispatch'
  | 'sales_return'
  | 'purchase_return'
  | 'transfer_out'
  | 'transfer_in'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'count_variance'
  | 'reversal';

export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'disqualified' | 'converted';
export type OpportunityStage = 'new' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost';
export type QuotationStatus =
  | 'draft' | 'submitted' | 'approved' | 'rejected' | 'returned'
  | 'sent' | 'accepted' | 'expired' | 'cancelled';
export type SalesOrderStatus =
  | 'draft' | 'confirmed' | 'partially_fulfilled' | 'fulfilled'
  | 'invoiced' | 'closed' | 'cancelled';
export type DispatchStatus =
  | 'draft' | 'packed' | 'dispatched' | 'in_transit' | 'delivered' | 'exception' | 'cancelled';
export type InvoiceStatus =
  | 'draft' | 'submitted' | 'posted' | 'partially_paid' | 'paid' | 'overdue' | 'void' | 'reversed';
export type PurchaseOrderStatus =
  | 'draft' | 'submitted' | 'approved' | 'partially_received' | 'received' | 'closed' | 'cancelled';
export type SupplierInvoiceStatus =
  | 'draft' | 'submitted' | 'approved' | 'posted' | 'partially_paid' | 'paid'
  | 'disputed' | 'reversed' | 'void';

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type NormalBalance = 'debit' | 'credit';
export type PeriodStatus = 'open' | 'soft_closed' | 'closed';
export type JournalStatus = 'draft' | 'submitted' | 'approved' | 'posted' | 'reversed' | 'cancelled';
export type OpenItemStatus = 'open' | 'partially_settled' | 'settled' | 'overdue' | 'written_off' | 'disputed';

export type EmployeeStatus = 'active' | 'on_leave' | 'probation' | 'suspended' | 'exited';
export type AttendanceStatus = 'present' | 'absent' | 'leave' | 'half_day' | 'late' | 'holiday' | 'weekend';
export type LeaveStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'cancelled';
export type PayrollBatchStatus =
  | 'uploaded' | 'validating' | 'needs_review' | 'validated'
  | 'journal_draft_created' | 'handed_to_finance' | 'cancelled';
export type RecruitmentStage =
  | 'applied' | 'screening' | 'interview' | 'offer' | 'hired' | 'rejected' | 'withdrawn';

export type WorkflowStatus =
  | 'pending' | 'in_progress' | 'approved' | 'rejected' | 'returned' | 'cancelled' | 'escalated';
export type ApprovalDecision = 'pending' | 'approved' | 'rejected' | 'returned' | 'delegated' | 'cancelled';
export type DocumentClassification =
  | 'public_internal' | 'internal' | 'confidential' | 'restricted_hr' | 'restricted_finance';
export type AgentRunStatus =
  | 'queued' | 'running' | 'awaiting_approval' | 'completed' | 'incomplete' | 'failed' | 'cancelled';
export type OutboxStatus = 'pending' | 'processing' | 'published' | 'failed' | 'dead_letter';

// ----------------------------------------------------------------------------
// Base Row Utility Types
// ----------------------------------------------------------------------------
export interface BaseTimestamps {
  created_at: string;
  updated_at: string;
}

export interface TenantOwnedRow extends BaseTimestamps {
  id: string;
  tenant_id: string;
}

export interface VersionedTenantRow extends TenantOwnedRow {
  version: number;
  created_by: string | null;
  updated_by: string | null;
}

type TableDef<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

// ----------------------------------------------------------------------------
// Key Domain Row Interfaces (representative strict shapes matching DDL)
// ----------------------------------------------------------------------------
export interface TenantRow extends BaseTimestamps {
  id: string;
  slug: string;
  legal_name: string;
  display_name: string;
  tax_registration_no: string | null;
  industry_pack: string;
  base_currency: string;
  timezone: string;
  fiscal_year_start_month: number;
  contact_email: string | null;
  contact_phone: string | null;
  registered_address: Json;
  status: TenantStatus;
  created_by: string | null;
  updated_by: string | null;
  version: number;
}

export interface TenantSettingsRow extends VersionedTenantRow {
  inventory_costing_method: CostingMethod;
  allow_negative_stock: boolean;
  allow_partial_fulfilment: boolean;
  allow_backorders: boolean;
  discount_approval_threshold: string; // NUMERIC serialized as string
  po_approval_threshold: string;
  require_maker_checker: boolean;
  ai_max_autonomy_level: AutonomyLevel;
  default_payment_terms_days: number;
  duplicate_lead_match_fields: string[];
  date_format: string;
  extra_config: Json;
}

export interface BranchRow extends VersionedTenantRow {
  code: string;
  name: string;
  is_headquarters: boolean;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  address: Json;
  timezone: string | null;
  status: RecordStatus;
}

export interface MembershipRow extends VersionedTenantRow {
  user_id: string;
  default_branch_id: string | null;
  all_branches: boolean;
  is_owner: boolean;
  status: MembershipStatus;
  joined_at: string | null;
  revoked_at: string | null;
}

export interface ProductRow extends VersionedTenantRow {
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  product_type: 'goods' | 'service' | 'consumable' | 'bundle';
  category_id: string | null;
  base_uom_id: string;
  default_tax_code_id: string | null;
  hsn_sac_code: string | null;
  currency_code: string;
  standard_cost: string;
  selling_price: string;
  reorder_level: string;
  reorder_qty: string;
  track_inventory: boolean;
  status: RecordStatus;
  attributes: Json;
}

export interface CustomerRow extends VersionedTenantRow {
  branch_id: string | null;
  customer_code: string;
  name: string;
  legal_name: string | null;
  customer_type: 'company' | 'individual';
  tax_id: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  currency_code: string;
  credit_limit: string;
  payment_terms_days: number;
  owner_user_id: string | null;
  status: 'active' | 'on_hold' | 'inactive' | 'archived';
  notes: string | null;
}

export interface VendorRow extends VersionedTenantRow {
  branch_id: string | null;
  vendor_code: string;
  name: string;
  legal_name: string | null;
  tax_id: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  currency_code: string;
  payment_terms_days: number;
  lead_time_days: number;
  address: Json;
  status: 'active' | 'on_hold' | 'blocked' | 'inactive' | 'archived';
  notes: string | null;
}

export interface StockBalanceRow extends TenantOwnedRow {
  warehouse_id: string;
  product_id: string;
  on_hand_qty: string;
  reserved_qty: string;
  in_transit_qty: string;
  available_qty: string; // generated
  avg_unit_cost: string;
  inventory_value: string;
  last_movement_at: string | null;
  version: number;
}

export interface StockMovementRow extends TenantOwnedRow {
  warehouse_id: string;
  product_id: string;
  movement_type: MovementType;
  quantity_delta: string;
  unit_cost: string;
  total_cost: string;
  balance_after_qty: string;
  avg_cost_after: string;
  currency_code: string;
  source_type: string;
  source_id: string;
  movement_line_key: string;
  reverses_movement_id: string | null;
  notes: string | null;
  occurred_at: string;
  created_by: string | null;
}

export interface LeadRow extends VersionedTenantRow {
  branch_id: string | null;
  source_id: string | null;
  company_name: string | null;
  contact_name: string;
  email: string | null;
  phone: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  estimated_value: string | null;
  currency_code: string;
  owner_user_id: string | null;
  status: LeadStatus;
  next_action_at: string | null;
  converted_customer_id: string | null;
  converted_opportunity_id: string | null;
  converted_at: string | null;
  notes: string | null;
}

export interface QuotationRow extends VersionedTenantRow {
  branch_id: string;
  customer_id: string;
  opportunity_id: string | null;
  quotation_number: string;
  quote_date: string;
  valid_until: string | null;
  currency_code: string;
  subtotal_amount: string;
  discount_amount: string;
  discount_percent: string;
  tax_amount: string;
  total_amount: string;
  status: QuotationStatus;
  approval_required: boolean;
  owner_user_id: string | null;
  terms_and_conditions: string | null;
  notes: string | null;
}

export interface SalesOrderRow extends VersionedTenantRow {
  branch_id: string;
  warehouse_id: string | null;
  customer_id: string;
  quotation_id: string | null;
  shipping_address_id: string | null;
  billing_address_id: string | null;
  order_number: string;
  customer_po_number: string | null;
  order_date: string;
  promised_delivery_date: string | null;
  currency_code: string;
  subtotal_amount: string;
  discount_amount: string;
  tax_amount: string;
  total_amount: string;
  status: SalesOrderStatus;
  owner_user_id: string | null;
  notes: string | null;
}

export interface InvoiceRow extends VersionedTenantRow {
  branch_id: string;
  customer_id: string;
  sales_order_id: string | null;
  dispatch_id: string | null;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  currency_code: string;
  subtotal_amount: string;
  discount_amount: string;
  tax_amount: string;
  total_amount: string;
  paid_amount: string;
  status: InvoiceStatus;
  posted_at: string | null;
  notes: string | null;
}

export interface PurchaseOrderRow extends VersionedTenantRow {
  branch_id: string;
  warehouse_id: string;
  vendor_id: string;
  purchase_requisition_id: string | null;
  vendor_quotation_id: string | null;
  po_number: string;
  po_date: string;
  expected_delivery_date: string | null;
  currency_code: string;
  subtotal_amount: string;
  tax_amount: string;
  total_amount: string;
  status: PurchaseOrderStatus;
  approved_by: string | null;
  approved_at: string | null;
  notes: string | null;
}

export interface JournalEntryRow extends VersionedTenantRow {
  branch_id: string | null;
  period_id: string;
  journal_number: string;
  posting_date: string;
  entry_kind: 'original' | 'reversal' | 'adjustment';
  source_type: string;
  source_id: string | null;
  reverses_journal_id: string | null;
  currency_code: string;
  description: string;
  total_debit: string;
  total_credit: string;
  status: JournalStatus;
  approved_by: string | null;
  approved_at: string | null;
  posted_by: string | null;
  posted_at: string | null;
}

export interface JournalLineRow extends TenantOwnedRow {
  journal_entry_id: string;
  line_no: number;
  account_id: string;
  cost_centre_id: string | null;
  party_type: 'customer' | 'vendor' | 'employee' | 'other' | null;
  party_id: string | null;
  description: string | null;
  debit: string;
  credit: string;
  currency_code: string;
  fx_rate: string;
}

export interface EmployeeRow extends VersionedTenantRow {
  branch_id: string | null;
  department_id: string | null;
  location_id: string | null;
  user_id: string | null;
  manager_id: string | null;
  employee_code: string;
  first_name: string;
  last_name: string;
  work_email: string | null;
  work_phone: string | null;
  designation: string;
  employment_type: 'full_time' | 'part_time' | 'contract' | 'intern';
  joining_date: string;
  exit_date: string | null;
  status: EmployeeStatus;
}

export interface EmployeeCompensationRow extends TenantOwnedRow {
  employee_id: string;
  effective_from: string;
  effective_to: string | null;
  currency_code: string;
  base_salary_monthly: string;
  annual_ctc: string | null;
  components: Json;
  bank_masked_ref: string | null;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
}

export interface ApprovalRequestRow extends TenantOwnedRow {
  workflow_instance_id: string;
  approval_step_id: string;
  requester_user_id: string;
  assigned_approver_id: string | null;
  assigned_role_id: string | null;
  delegated_from_user_id: string | null;
  requires_maker_checker: boolean;
  decision: ApprovalDecision;
  decided_by_user_id: string | null;
  decision_comment: string | null;
  decided_at: string | null;
  due_at: string | null;
  version: number;
}

export interface AgentRunRow extends TenantOwnedRow {
  agent_id: string;
  policy_id: string | null;
  invoked_by_user_id: string | null;
  trigger_type: 'user_chat' | 'scheduled' | 'domain_event' | 'manual_retry';
  user_request: string;
  final_response: string | null;
  source_references: Json;
  correlation_id: string | null;
  token_usage: number;
  status: AgentRunStatus;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface AuditLogRow extends TenantOwnedRow {
  actor_id: string | null;
  actor_type: 'user' | 'agent' | 'system' | 'integration';
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_state: Json | null;
  after_state: Json | null;
  metadata: Json;
  ip_address: string | null;
  user_agent: string | null;
  correlation_id: string | null;
}

// Generic fallback for remaining tables until `supabase gen types` runs live
type GenericTenantRow = TenantOwnedRow & Record<string, unknown>;

// ----------------------------------------------------------------------------
// Supabase Database Interface (all 111 public tables)
// ----------------------------------------------------------------------------
export interface Database {
  public: {
    Tables: {
      // Phase 1: Foundation
      tenants: TableDef<TenantRow>;
      tenant_settings: TableDef<TenantSettingsRow>;
      branches: TableDef<BranchRow>;
      locations: TableDef<GenericTenantRow>;
      departments: TableDef<GenericTenantRow>;
      user_profiles: TableDef<BaseTimestamps & { id: string; full_name: string; display_name: string | null; email: string; phone: string | null; avatar_path: string | null; locale: string; timezone: string; is_active: boolean; last_seen_at: string | null }>;
      permissions: TableDef<BaseTimestamps & { id: string; key: string; module: string; description: string; is_sensitive: boolean }>;
      roles: TableDef<GenericTenantRow>;
      role_permissions: TableDef<GenericTenantRow>;
      memberships: TableDef<MembershipRow>;
      membership_roles: TableDef<GenericTenantRow>;
      membership_branch_access: TableDef<GenericTenantRow>;
      user_invitations: TableDef<GenericTenantRow>;
      audit_logs: TableDef<AuditLogRow>;
      idempotency_keys: TableDef<GenericTenantRow>;

      // Phase 2: Master Data
      document_sequences: TableDef<GenericTenantRow>;
      tax_codes: TableDef<GenericTenantRow>;
      cost_centres: TableDef<GenericTenantRow>;
      units_of_measure: TableDef<GenericTenantRow>;
      product_categories: TableDef<GenericTenantRow>;
      products: TableDef<ProductRow>;
      product_uom_conversions: TableDef<GenericTenantRow>;
      warehouses: TableDef<GenericTenantRow>;
      customers: TableDef<CustomerRow>;
      customer_contacts: TableDef<GenericTenantRow>;
      customer_addresses: TableDef<GenericTenantRow>;
      vendors: TableDef<VendorRow>;
      vendor_contacts: TableDef<GenericTenantRow>;
      vendor_bank_accounts: TableDef<GenericTenantRow>;

      // Phase 3: Inventory
      stock_balances: TableDef<StockBalanceRow>;
      stock_movements: TableDef<StockMovementRow>;
      stock_reservations: TableDef<GenericTenantRow>;
      stock_transfers: TableDef<GenericTenantRow>;
      stock_transfer_items: TableDef<GenericTenantRow>;
      stock_adjustments: TableDef<GenericTenantRow>;
      stock_adjustment_items: TableDef<GenericTenantRow>;
      stock_counts: TableDef<GenericTenantRow>;
      stock_count_items: TableDef<GenericTenantRow>;
      goods_receipts: TableDef<GenericTenantRow>;
      goods_receipt_items: TableDef<GenericTenantRow>;

      // Phase 4: Sales & CRM
      lead_sources: TableDef<GenericTenantRow>;
      leads: TableDef<LeadRow>;
      lead_activities: TableDef<GenericTenantRow>;
      opportunities: TableDef<GenericTenantRow>;
      opportunity_stage_history: TableDef<GenericTenantRow>;
      follow_ups: TableDef<GenericTenantRow>;
      quotations: TableDef<QuotationRow>;
      quotation_items: TableDef<GenericTenantRow>;
      sales_orders: TableDef<SalesOrderRow>;
      sales_order_items: TableDef<GenericTenantRow>;
      pick_lists: TableDef<GenericTenantRow>;
      pick_list_items: TableDef<GenericTenantRow>;
      dispatches: TableDef<GenericTenantRow>;
      dispatch_items: TableDef<GenericTenantRow>;
      invoices: TableDef<InvoiceRow>;
      invoice_items: TableDef<GenericTenantRow>;
      customer_receipts: TableDef<GenericTenantRow>;
      receipt_allocations: TableDef<GenericTenantRow>;
      sales_returns: TableDef<GenericTenantRow>;
      sales_return_items: TableDef<GenericTenantRow>;

      // Phase 5: Procurement
      purchase_requisitions: TableDef<GenericTenantRow>;
      purchase_requisition_items: TableDef<GenericTenantRow>;
      vendor_quotations: TableDef<GenericTenantRow>;
      vendor_quotation_items: TableDef<GenericTenantRow>;
      purchase_orders: TableDef<PurchaseOrderRow>;
      purchase_order_items: TableDef<GenericTenantRow>;
      supplier_invoices: TableDef<GenericTenantRow>;
      supplier_invoice_items: TableDef<GenericTenantRow>;
      supplier_payments: TableDef<GenericTenantRow>;
      supplier_payment_allocations: TableDef<GenericTenantRow>;

      // Phase 6: Finance
      chart_of_accounts: TableDef<GenericTenantRow>;
      accounting_periods: TableDef<GenericTenantRow>;
      journal_entries: TableDef<JournalEntryRow>;
      journal_lines: TableDef<JournalLineRow>;
      accounts_receivable: TableDef<GenericTenantRow>;
      accounts_payable: TableDef<GenericTenantRow>;
      expenses: TableDef<GenericTenantRow>;
      bank_accounts: TableDef<GenericTenantRow>;
      cash_transactions: TableDef<GenericTenantRow>;

      // Phase 7: HR
      employees: TableDef<EmployeeRow>;
      employee_compensation: TableDef<EmployeeCompensationRow>;
      attendance: TableDef<GenericTenantRow>;
      leave_types: TableDef<GenericTenantRow>;
      leave_balances: TableDef<GenericTenantRow>;
      leave_requests: TableDef<GenericTenantRow>;
      employee_expenses: TableDef<GenericTenantRow>;
      job_openings: TableDef<GenericTenantRow>;
      candidates: TableDef<GenericTenantRow>;
      job_applications: TableDef<GenericTenantRow>;
      interviews: TableDef<GenericTenantRow>;
      payroll_import_batches: TableDef<GenericTenantRow>;
      payroll_import_rows: TableDef<GenericTenantRow>;
      payroll_journal_drafts: TableDef<GenericTenantRow>;

      // Phase 8: Workflow, Documents, AI & Integrations
      workflow_definitions: TableDef<GenericTenantRow>;
      workflow_instances: TableDef<GenericTenantRow>;
      approval_steps: TableDef<GenericTenantRow>;
      approval_requests: TableDef<ApprovalRequestRow>;
      approval_history: TableDef<GenericTenantRow>;
      documents: TableDef<GenericTenantRow>;
      document_versions: TableDef<GenericTenantRow>;
      document_extraction_jobs: TableDef<GenericTenantRow>;
      ai_agents: TableDef<GenericTenantRow>;
      agent_policies: TableDef<GenericTenantRow>;
      agent_runs: TableDef<AgentRunRow>;
      agent_tool_executions: TableDef<GenericTenantRow>;
      agent_approvals: TableDef<GenericTenantRow>;
      agent_execution_logs: TableDef<GenericTenantRow>;
      integrations: TableDef<GenericTenantRow>;
      integration_events: TableDef<GenericTenantRow>;
      webhook_events: TableDef<GenericTenantRow>;
      outbox_events: TableDef<GenericTenantRow>;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
  };
  app: {
    Functions: {
      is_tenant_member: { Args: { p_tenant_id: string }; Returns: boolean };
      is_tenant_owner: { Args: { p_tenant_id: string }; Returns: boolean };
      has_permission: { Args: { p_tenant_id: string; p_permission_key: string }; Returns: boolean };
      has_branch_access: { Args: { p_tenant_id: string; p_branch_id: string | null }; Returns: boolean };
      current_employee_id: { Args: { p_tenant_id: string }; Returns: string | null };
      next_document_number: {
        Args: { p_tenant_id: string; p_document_type: string; p_branch_id?: string | null; p_fiscal_year?: string | null };
        Returns: string;
      };
      post_stock_movement: {
        Args: {
          p_tenant_id: string;
          p_warehouse_id: string;
          p_product_id: string;
          p_movement_type: MovementType;
          p_quantity_delta: string;
          p_unit_cost: string;
          p_source_type: string;
          p_source_id: string;
          p_movement_line_key?: string;
          p_currency_code?: string;
          p_actor_id?: string | null;
          p_notes?: string | null;
          p_occurred_at?: string;
        };
        Returns: StockMovementRow;
      };
    };
  };
}

export type TableName = keyof Database['public']['Tables'];
export type TableRow<T extends TableName> = Database['public']['Tables'][T]['Row'];
export type TableInsert<T extends TableName> = Database['public']['Tables'][T]['Insert'];
export type TableUpdate<T extends TableName> = Database['public']['Tables'][T]['Update'];
