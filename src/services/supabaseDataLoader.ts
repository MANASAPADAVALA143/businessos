import { AppDatabaseState, DEMO_TENANT_ID } from '@/data/seedData';
import { supabase } from '@/lib/supabase';
import {
  AgentApproval,
  AgentPolicy,
  AgentRun,
  ApprovalTask,
  AttendanceRecord,
  AuditEvent,
  BankAccount,
  Branch,
  ChartAccount,
  Customer,
  CustomerReceipt,
  DocumentRecord,
  DomainEvent,
  Employee,
  ExpenseClaim,
  ExpenseRecord,
  ExtractionJob,
  FiscalPeriod,
  GoodsReceipt,
  Item,
  ItemCategory,
  JournalEntry,
  Lead,
  LeaveRequest,
  PickList,
  PurchaseOrder,
  PurchaseRequisition,
  Quotation,
  SalesInvoice,
  SalesOrder,
  SalesReturn,
  Shipment,
  StockBalance,
  StockMovement,
  StockTransfer,
  SupplierInvoice,
  TaxCode,
  Tenant,
  UnitOfMeasure,
  Vendor,
  Warehouse,
} from '@/types/domain';

export function createEmptyDatabaseState(activeTenantId: string | null = DEMO_TENANT_ID): AppDatabaseState {
  return {
    tenants: [],
    activeTenantId,
    branches: [],
    warehouses: [],
    leads: [],
    customers: [],
    vendors: [],
    item_categories: [],
    units_of_measure: [],
    tax_codes: [],
    items: [],
    stock_balances: [],
    stock_movements: [],
    stock_transfers: [],
    quotations: [],
    sales_orders: [],
    pick_lists: [],
    shipments: [],
    sales_invoices: [],
    receipts: [],
    sales_returns: [],
    purchase_requisitions: [],
    purchase_orders: [],
    goods_receipts: [],
    supplier_invoices: [],
    chart_of_accounts: [],
    fiscal_periods: [],
    bank_accounts: [],
    journal_entries: [],
    expenses: [],
    employees: [],
    attendance_records: [],
    leave_requests: [],
    expense_claims: [],
    approval_tasks: [],
    documents: [],
    extraction_jobs: [],
    agent_policies: [],
    agent_runs: [],
    agent_approvals: [],
    audit_events: [],
    domain_events: [],
    idempotency_keys: [],
  };
}

type RawRow = Record<string, unknown>;

async function safeSelect(
  table: string,
  tenantId: string,
  opts: { filterTenant?: boolean; orderBy?: string; ascending?: boolean; limit?: number } = {}
): Promise<RawRow[]> {
  if (!supabase) return [];
  const { filterTenant = true, orderBy, ascending = false, limit } = opts;
  let query = supabase.from(table).select('*');
  if (filterTenant) {
    query = query.eq('tenant_id', tenantId);
  }
  if (orderBy) {
    query = query.order(orderBy, { ascending });
  }
  if (limit) {
    query = query.limit(limit);
  }
  const { data, error } = await query;
  if (error) {
    console.warn(`[SupabaseLoader] ${table}:`, error.message);
    return [];
  }
  return (data as RawRow[]) || [];
}

async function safeSelectFirstExisting(
  tables: string[],
  tenantId: string,
  opts: { filterTenant?: boolean; orderBy?: string; ascending?: boolean; limit?: number } = {}
): Promise<RawRow[]> {
  if (!supabase) return [];
  for (const table of tables) {
    const { filterTenant = true, orderBy, ascending = false, limit } = opts;
    let query = supabase.from(table).select('*');
    if (filterTenant) query = query.eq('tenant_id', tenantId);
    if (orderBy) query = query.order(orderBy, { ascending });
    if (limit) query = query.limit(limit);
    const { data, error } = await query;
    if (!error) {
      return (data as RawRow[]) || [];
    }
  }
  return [];
}

async function loadLeadRows(tenantId: string): Promise<RawRow[]> {
  if (!supabase) return [];

  const attempts = [
    supabase.from('leads').select('*').order('created_at', { ascending: false }),
    supabase.from('leads').select('*').order('inserted_at', { ascending: false }),
    supabase.from('leads').select('*'),
    supabase.from('leads').select('*').eq('tenant_id', tenantId),
  ];

  for (const query of attempts) {
    const { data, error } = await query;
    if (!error && data && data.length) return data as RawRow[];
  }
  return [];
}

function asArray<T = unknown>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asObj(val: unknown): Record<string, unknown> {
  if (val && typeof val === 'object' && !Array.isArray(val)) return val as Record<string, unknown>;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

function extractMismatchVariance(raw: unknown): number {
  const obj = asObj(raw);
  const fromObj = Number(obj.variance_amount ?? obj.variance ?? obj.amount ?? obj.delta ?? 0);
  if (fromObj) return fromObj;
  const arr = Array.isArray(raw) ? raw : asArray(raw);
  let sum = 0;
  for (const item of arr) {
    if (typeof item === 'number') {
      sum += item;
      continue;
    }
    const row = asObj(item);
    sum += Number(row.variance_amount ?? row.variance ?? row.amount ?? row.delta ?? 0);
  }
  return sum;
}

function mapMatchStatus(raw: unknown): SupplierInvoice['match_status'] {
  const s = String(raw ?? 'PENDING').toUpperCase();
  if (s === 'MATCHED' || s === 'OVERRIDE_APPROVED') return s as SupplierInvoice['match_status'];
  if (s === 'MISMATCH_EXCEPTION' || s === 'THREE_WAY_TOTAL_VARIANCE') return 'MISMATCH_EXCEPTION';
  if (s === 'QTY_EXCEEDS_GRN') return 'QTY_EXCEEDS_GRN';
  if (s === 'PENDING_MATCH') return 'PENDING_MATCH';
  return 'PENDING_MATCH';
}

function mapProposedAction(raw: unknown): AgentRun['proposed_action'] | undefined {
  const pa = asObj(raw);
  if (Object.keys(pa).length === 0) return undefined;
  if (pa.requires_approval === false || pa.requires_approval === 'false') return undefined;
  const actionType = String(pa.action_type ?? pa.type ?? '').trim();
  const summary = String(pa.summary ?? '').trim();
  if (!actionType && !summary) return undefined;
  return {
    action_type: actionType || 'PROPOSED_ACTION',
    summary: summary || actionType,
    estimated_impact: Number(pa.estimated_impact ?? pa.amount ?? 0),
    requires_approval: true,
  };
}

export async function loadLiveTenantDatabase(tenantId: string): Promise<AppDatabaseState> {
  if (!supabase) return createEmptyDatabaseState(tenantId);

  const [
    tenantsRaw,
    branchesRaw,
    warehousesRaw,
    leadsRaw,
    customersRaw,
    vendorsRaw,
    itemCategoriesRaw,
    uomsRaw,
    taxCodesRaw,
    itemsRaw,
    stockBalancesRaw,
    stockMovementsRaw,
    stockTransfersRaw,
    quotationsRaw,
    quotationLinesRaw,
    salesOrdersRaw,
    salesOrderLinesRaw,
    pickListsRaw,
    shipmentsRaw,
    salesInvoicesRaw,
    salesInvoiceLinesRaw,
    receiptsRaw,
    salesReturnsRaw,
    prsRaw,
    prLinesRaw,
    posRaw,
    poLinesRaw,
    grnsRaw,
    grnLinesRaw,
    supplierInvoicesRaw,
    coaRaw,
    fiscalPeriodsRaw,
    bankAccountsRaw,
    usersRaw,
    journalsRaw,
    journalLinesRaw,
    expensesRaw,
    employeesRaw,
    attendanceRaw,
    leavesRaw,
    expenseClaimsRaw,
    workflowInstancesRaw,
    approvalTasksRaw,
    documentsRaw,
    extractionJobsRaw,
    agentPoliciesRaw,
    agentRunsRaw,
    agentApprovalsRaw,
    auditEventsRaw,
    domainEventsRaw,
    extraPrLinesRaw,
  ] = await Promise.all([
    safeSelect('tenants', tenantId, { filterTenant: false }),
    safeSelect('branches', tenantId),
    safeSelect('warehouses', tenantId),
    loadLeadRows(tenantId),
    safeSelect('customers', tenantId),
    safeSelect('vendors', tenantId),
    safeSelect('item_categories', tenantId),
    safeSelect('units_of_measure', tenantId),
    safeSelect('tax_codes', tenantId),
    safeSelect('items', tenantId),
    safeSelect('stock_balances', tenantId),
    safeSelect('stock_movements', tenantId, { orderBy: 'created_at', limit: 200 }),
    safeSelect('stock_transfers', tenantId, { orderBy: 'created_at' }),
    safeSelect('quotations', tenantId, { orderBy: 'created_at' }),
    safeSelect('quotation_lines', tenantId, { filterTenant: false }),
    safeSelect('sales_orders', tenantId, { orderBy: 'created_at' }),
    safeSelect('sales_order_lines', tenantId, { filterTenant: false }),
    safeSelect('pick_lists', tenantId, { orderBy: 'created_at' }),
    safeSelect('shipments', tenantId, { orderBy: 'created_at' }),
    safeSelect('sales_invoices', tenantId, { orderBy: 'created_at' }),
    safeSelect('invoice_lines', tenantId, { filterTenant: false }),
    safeSelect('receipts', tenantId, { orderBy: 'created_at' }),
    safeSelect('sales_returns', tenantId, { orderBy: 'created_at' }),
    safeSelect('purchase_requisitions', tenantId, { orderBy: 'created_at' }),
    safeSelect('requisition_lines', tenantId, { filterTenant: false }),
    safeSelect('purchase_orders', tenantId, { orderBy: 'created_at' }),
    safeSelect('purchase_order_lines', tenantId, { filterTenant: false }),
    safeSelect('goods_receipts', tenantId, { orderBy: 'created_at' }),
    safeSelect('goods_receipt_lines', tenantId, { filterTenant: false }),
    safeSelect('supplier_invoices', tenantId, { orderBy: 'created_at' }),
    safeSelectFirstExisting(['chart_of_accounts', 'accounts'], tenantId),
    safeSelect('fiscal_periods', tenantId),
    safeSelect('bank_accounts', tenantId),
    safeSelect('users', tenantId, { filterTenant: false }),
    safeSelect('journal_entries', tenantId, { orderBy: 'created_at' }),
    safeSelect('journal_lines', tenantId, { filterTenant: false }),
    safeSelect('expenses', tenantId, { orderBy: 'created_at' }),
    safeSelect('employees', tenantId),
    safeSelect('attendance_records', tenantId),
    safeSelect('leave_requests', tenantId),
    safeSelect('expense_claims', tenantId),
    safeSelect('workflow_instances', tenantId, { orderBy: 'created_at' }),
    safeSelect('approval_tasks', tenantId, { orderBy: 'created_at' }),
    safeSelect('documents', tenantId, { orderBy: 'created_at' }),
    safeSelect('extraction_jobs', tenantId, { orderBy: 'created_at' }),
    safeSelect('agent_policies', tenantId),
    safeSelect('agent_runs', tenantId, { orderBy: 'started_at', limit: 100 }),
    safeSelect('agent_approvals', tenantId, { orderBy: 'created_at' }),
    safeSelect('audit_events', tenantId, { orderBy: 'created_at', limit: 100 }),
    safeSelect('domain_events', tenantId, { orderBy: 'created_at', limit: 100 }),
    safeSelect('purchase_requisition_lines', tenantId, { filterTenant: false }),
  ]);
  if (extraPrLinesRaw.length > 0) prLinesRaw.push(...extraPrLinesRaw);

  const itemMap = new Map<string, RawRow>(itemsRaw.map((i) => [String(i.id), i]));
  const customerMap = new Map<string, RawRow>(customersRaw.map((c) => [String(c.id), c]));
  const vendorMap = new Map<string, RawRow>(vendorsRaw.map((v) => [String(v.id), v]));
  const userNameById = new Map(
    usersRaw.map((u) => [
      String(u.id),
      String(u.full_name || u.email || '').trim() || String(u.email ?? 'User'),
    ])
  );
  for (const emp of employeesRaw) {
    const uid = emp.user_id ? String(emp.user_id) : '';
    const name = String(emp.full_name ?? '').trim();
    if (uid && name && !userNameById.has(uid)) userNameById.set(uid, name);
  }
  const categoryMap = new Map(itemCategoriesRaw.map((c) => [String(c.id), String(c.name ?? '')]));
  const uomMap = new Map(
    uomsRaw.map((u) => [String(u.id), { code: String(u.code ?? 'PCS'), name: String(u.name ?? u.code ?? 'PCS') }])
  );
  const taxMap = new Map(
    taxCodesRaw.map((t) => [
      String(t.id),
      { code: String(t.code ?? ''), name: String(t.name ?? ''), rate: Number(t.rate ?? 18) },
    ])
  );
  const branchById = new Map(branchesRaw.map((b) => [String(b.id), b]));

  const tenants: Tenant[] = tenantsRaw.map((t) => ({
    id: String(t.id),
    legal_name: String(t.legal_name ?? t.name ?? ''),
    display_name: String(t.display_name ?? t.name ?? t.legal_name ?? ''),
    tax_no: String(t.tax_no ?? t.gstin ?? ''),
    currency: String(t.currency ?? 'INR'),
    timezone: String(t.timezone ?? 'Asia/Kolkata'),
    industry_pack: String(t.industry_pack ?? 'Trading & Distribution'),
    fiscal_year_start: String(t.fiscal_year_start ?? '2026-04-01'),
    is_demo: Boolean(t.is_demo ?? String(t.id) === DEMO_TENANT_ID),
  }));

  const branches: Branch[] = branchesRaw.map((b) => ({
    id: String(b.id),
    tenant_id: String(b.tenant_id ?? tenantId),
    code: String(b.code ?? ''),
    name: String(b.name ?? ''),
    city: String(b.city ?? ''),
    state: String(b.state ?? ''),
    is_hq: Boolean(b.is_hq),
    status: (b.status as Branch['status']) || 'ACTIVE',
  }));

  const warehouses: Warehouse[] = warehousesRaw.map((w) => {
    const branch = branchById.get(String(w.branch_id ?? ''));
    return {
      id: String(w.id),
      tenant_id: String(w.tenant_id ?? tenantId),
      branch_id: String(w.branch_id ?? ''),
      code: String(w.code ?? ''),
      name: String(w.name ?? ''),
      city: String(w.city ?? branch?.city ?? branch?.name ?? ''),
      capacity_pct: Number(w.capacity_pct ?? 0),
      status: w.is_active === false ? 'INACTIVE' : ((w.status as Warehouse['status']) || 'ACTIVE'),
    };
  });
  const warehouseCodeById = new Map(warehouses.map((w) => [w.id, w.code]));

  const item_categories: ItemCategory[] = itemCategoriesRaw.map((c) => ({
    id: String(c.id),
    name: String(c.name ?? ''),
  }));
  const units_of_measure: UnitOfMeasure[] = uomsRaw.map((u) => ({
    id: String(u.id),
    code: String(u.code ?? ''),
    name: String(u.name ?? u.code ?? ''),
  }));
  const tax_codes: TaxCode[] = taxCodesRaw.map((t) => ({
    id: String(t.id),
    code: String(t.code ?? ''),
    name: String(t.name ?? ''),
    rate: Number(t.rate ?? 18),
  }));

  const mappedLeads: Lead[] = leadsRaw.map((l) => ({
    id: String(l.id),
    tenant_id: String(l.tenant_id ?? tenantId),
    company_name: String(l.company_name ?? l.company ?? l.companyName ?? l.name ?? ''),
    contact_name: String(l.contact_name ?? l.contact ?? l.contactName ?? ''),
    email: String(l.email ?? l.work_email ?? l.workEmail ?? ''),
    phone: String(l.phone ?? l.mobile ?? ''),
    source: (l.source as Lead['source']) || 'WEBSITE_DEMO',
    stage: (['NEW', 'QUALIFIED', 'PROPOSAL', 'CONVERTED', 'LOST'].includes(String(l.stage ?? l.status))
      ? (l.stage ?? l.status)
      : 'NEW') as Lead['stage'],
    estimated_value: Number(l.estimated_value ?? l.est_value ?? 0),
    owner_id: String(l.owner_id ?? ''),
    owner_name: String(l.owner_name ?? 'Sales Team'),
    next_action: String(l.next_action ?? l.notes ?? ''),
    created_at: String(l.created_at ?? new Date().toISOString()),
  }));
  const { mergeDemoLeads } = await import('@/services/pendingDemoLeads');
  const leads: Lead[] = mergeDemoLeads(mappedLeads);

  const customers: Customer[] = customersRaw.map((c) => ({
    id: String(c.id),
    tenant_id: String(c.tenant_id ?? tenantId),
    code: String(c.code ?? c.customer_code ?? ''),
    name: String(c.name ?? ''),
    gstin: String(c.gstin ?? c.tax_id ?? c.tax_no ?? ''),
    city: String(c.city ?? c.billing_city ?? ''),
    state: String(c.state ?? c.billing_state ?? ''),
    credit_limit: Number(c.credit_limit ?? 0),
    payment_terms_days: Number(c.payment_terms_days ?? 30),
    outstanding_ar: Number(c.outstanding_ar ?? c.current_balance ?? 0),
    contact_name: String(c.contact_name ?? ''),
    contact_email: String(c.contact_email ?? c.email ?? ''),
    contact_phone: String(c.contact_phone ?? c.phone ?? ''),
    status: (c.status as Customer['status']) || 'ACTIVE',
  }));

  const vendors: Vendor[] = vendorsRaw.map((v) => ({
    id: String(v.id),
    tenant_id: String(v.tenant_id ?? tenantId),
    code: String(v.code ?? v.vendor_code ?? ''),
    name: String(v.name ?? ''),
    gstin: String(v.gstin ?? v.tax_no ?? ''),
    city: String(v.city ?? ''),
    category: String(v.category ?? 'General'),
    payment_terms_days: Number(v.payment_terms_days ?? 30),
    outstanding_ap: Number(v.outstanding_ap ?? v.current_balance ?? 0),
    on_time_rate: Number(v.on_time_rate ?? 95),
    contact_name: String(v.contact_name ?? ''),
    contact_email: String(v.contact_email ?? v.email ?? ''),
    status: (v.status as Vendor['status']) || 'ACTIVE',
  }));

  const items: Item[] = itemsRaw.map((i) => {
    const categoryId = i.category_id ? String(i.category_id) : undefined;
    const uomId = i.uom_id ? String(i.uom_id) : undefined;
    const taxId = i.tax_code_id ? String(i.tax_code_id) : undefined;
    return {
      id: String(i.id),
      tenant_id: String(i.tenant_id ?? tenantId),
      sku: String(i.sku ?? ''),
      name: String(i.name ?? ''),
      category: String(i.category ?? (categoryId ? categoryMap.get(categoryId) : undefined) ?? 'General'),
      category_id: categoryId,
      uom: String(i.uom ?? (uomId ? uomMap.get(uomId)?.code : undefined) ?? 'PCS'),
      uom_id: uomId,
      hsn_code: String(i.hsn_code ?? ''),
      gst_rate: Number(i.gst_rate ?? (taxId ? taxMap.get(taxId)?.rate : undefined) ?? 18),
      tax_code_id: taxId,
      standard_cost: Number(i.standard_cost ?? i.cost_price ?? 0),
      selling_price: Number(i.selling_price ?? i.unit_price ?? 0),
      reorder_point: Number(i.reorder_point ?? 0),
      reorder_qty: Number(i.reorder_qty ?? 0),
      preferred_vendor_id: String(i.preferred_vendor_id ?? ''),
      status: i.is_active === false ? 'INACTIVE' : ((i.status as Item['status']) || 'ACTIVE'),
    };
  });

  const openOrderStatuses = new Set(['APPROVED', 'PICKED', 'CONFIRMED', 'READY', 'ALLOCATED', 'OPEN']);
  const reservedFromOpenOrders = new Map<string, number>();
  for (const so of salesOrdersRaw) {
    const st = String(so.status ?? '').toUpperCase();
    if (!openOrderStatuses.has(st) && st !== '' && !['DRAFT', 'NEW'].includes(st)) continue;
    if (['INVOICED', 'DISPATCHED', 'CANCELLED', 'COMPLETED', 'CLOSED'].includes(st)) continue;
    const wh = String(so.warehouse_id ?? '');
    for (const line of salesOrderLinesRaw.filter((l) => String(l.sales_order_id ?? l.order_id) === String(so.id))) {
      const key = `${String(line.item_id)}|${wh}`;
      const qty = Number(line.qty ?? line.quantity ?? line.ordered_qty ?? 0);
      reservedFromOpenOrders.set(key, (reservedFromOpenOrders.get(key) || 0) + qty);
    }
  }

  const stock_balances: StockBalance[] = stockBalancesRaw.map((b) => {
    const onHand = Number(b.on_hand_qty ?? b.qty_on_hand ?? 0);
    const key = `${String(b.item_id)}|${String(b.warehouse_id)}`;
    const fromOrders = reservedFromOpenOrders.get(key) || 0;
    const reservedRaw = Number(b.reserved_qty ?? b.qty_reserved ?? 0);
    const reserved = reservedRaw > 0 ? reservedRaw : fromOrders;
    return {
      id: String(b.id),
      tenant_id: String(b.tenant_id ?? tenantId),
      item_id: String(b.item_id),
      warehouse_id: String(b.warehouse_id),
      on_hand_qty: onHand,
      reserved_qty: reserved,
      available_qty: Number(b.available_qty ?? onHand - reserved),
      avg_unit_cost: Number(b.avg_unit_cost ?? b.weighted_avg_cost ?? 0),
    };
  });

  const stock_movements: StockMovement[] = stockMovementsRaw.map((m) => ({
    id: String(m.id),
    tenant_id: String(m.tenant_id ?? tenantId),
    item_id: String(m.item_id),
    warehouse_id: String(m.warehouse_id),
    movement_type: (m.movement_type as StockMovement['movement_type']) || 'ADJUSTMENT',
    qty_delta: Number(m.qty_delta ?? m.qty ?? 0),
    unit_cost: Number(m.unit_cost ?? 0),
    reference_type: String(m.reference_type ?? ''),
    reference_no: String(m.reference_no ?? m.notes ?? m.reference_type ?? ''),
    created_by: userNameById.get(String(m.created_by ?? '')) || String(m.created_by ?? 'System'),
    created_at: String(m.created_at ?? new Date().toISOString()),
  }));

  const stock_transfers: StockTransfer[] = stockTransfersRaw.map((t) => ({
    id: String(t.id),
    tenant_id: String(t.tenant_id ?? tenantId),
    transfer_no: String(t.transfer_no ?? ''),
    item_id: String(t.item_id),
    from_warehouse_id: String(t.from_warehouse_id),
    to_warehouse_id: String(t.to_warehouse_id),
    qty: Number(t.qty ?? 0),
    status: (t.status as StockTransfer['status']) || 'COMPLETED',
    created_by: String(t.created_by ?? 'System'),
    created_at: String(t.created_at ?? new Date().toISOString()),
  }));

  const mapDocLines = (rawLines: RawRow[], fkField: string, parentId: string) =>
    rawLines
      .filter((l) => String(l[fkField]) === parentId)
      .map((l) => {
        const it = itemMap.get(String(l.item_id));
        return {
          id: String(l.id),
          item_id: String(l.item_id ?? ''),
          sku: String(l.sku ?? it?.sku ?? ''),
          item_name: String(l.item_name ?? it?.name ?? ''),
          qty: Number(l.qty ?? l.ordered_qty ?? l.accepted_qty ?? 0),
          unit_price: Number(l.unit_price ?? 0),
          discount_pct: Number(l.discount_pct ?? 0),
          gst_rate: Number(
            l.gst_rate ??
              (Number(l.line_total) > 0 && Number(l.tax_amount) > 0
                ? Math.round((Number(l.tax_amount) / Number(l.line_total)) * 100)
                : it?.gst_rate ?? 18)
          ),
          line_total: Number(l.line_total ?? 0),
        };
      });

  const quotations: Quotation[] = quotationsRaw.map((q) => ({
    id: String(q.id),
    tenant_id: String(q.tenant_id ?? tenantId),
    quote_no: String(q.quote_no ?? q.quote_number ?? ''),
    customer_id: String(q.customer_id ?? ''),
    customer_name: String(q.customer_name ?? customerMap.get(String(q.customer_id))?.name ?? ''),
    quote_date: String(q.quote_date ?? String(q.created_at ?? '').slice(0, 10)),
    valid_until: String(q.valid_until ?? ''),
    status: (q.status as Quotation['status']) || 'DRAFT',
    subtotal: Number(q.subtotal ?? 0),
    tax_total: Number(q.tax_total ?? q.tax_amount ?? 0),
    grand_total: Number(q.grand_total ?? q.total_amount ?? 0),
    lines: mapDocLines(quotationLinesRaw, 'quotation_id', String(q.id)),
    created_by: userNameById.get(String(q.created_by ?? '')) || String(q.created_by ?? 'Sales'),
    sales_order_id: q.sales_order_id ? String(q.sales_order_id) : undefined,
  }));

  const quoteNoMap = new Map(quotations.map((q) => [q.id, q.quote_no]));

  const invoiceOrderIds = new Set(
    salesInvoicesRaw.map((inv) => String(inv.sales_order_id ?? inv.order_id ?? '')).filter(Boolean)
  );

  const normalizeSalesOrderStatus = (raw: unknown, orderId: string): SalesOrder['status'] => {
    const st = String(raw ?? '').toUpperCase();
    if (['INVOICED', 'BILLED'].includes(st) || invoiceOrderIds.has(orderId)) return 'INVOICED';
    if (['DISPATCHED', 'SHIPPED', 'COMPLETED', 'CLOSED', 'FULFILLED'].includes(st)) return 'DISPATCHED';
    if (['CANCELLED', 'CANCELED', 'VOID'].includes(st)) return 'CANCELLED';
    if (['PICKED', 'PICKING'].includes(st)) return 'PICKED';
    if (['APPROVED', 'CONFIRMED', 'READY', 'ALLOCATED', 'OPEN', 'NEW', 'DRAFT', ''].includes(st)) return 'APPROVED';
    return 'APPROVED';
  };

  const sales_orders: SalesOrder[] = salesOrdersRaw.map((so) => ({
    id: String(so.id),
    tenant_id: String(so.tenant_id ?? tenantId),
    order_no: String(so.order_no ?? ''),
    quotation_id: so.quotation_id ? String(so.quotation_id) : undefined,
    quote_no: so.quote_no ? String(so.quote_no) : so.quotation_id ? quoteNoMap.get(String(so.quotation_id)) : undefined,
    customer_id: String(so.customer_id ?? ''),
    customer_name: String(so.customer_name ?? customerMap.get(String(so.customer_id))?.name ?? ''),
    warehouse_id: String(so.warehouse_id ?? ''),
    order_date: String(so.order_date ?? String(so.created_at ?? '').slice(0, 10)),
    status: normalizeSalesOrderStatus(so.status, String(so.id)),
    subtotal: Number(so.subtotal ?? 0),
    tax_total: Number(so.tax_total ?? so.tax_amount ?? 0),
    grand_total: Number(so.grand_total ?? so.total_amount ?? 0),
    lines: mapDocLines(salesOrderLinesRaw, 'sales_order_id', String(so.id)),
    created_by: userNameById.get(String(so.created_by ?? '')) || String(so.created_by ?? 'Sales'),
  }));

  const soByQuoteId = new Map(
    sales_orders.filter((o) => o.quotation_id).map((o) => [String(o.quotation_id), o])
  );
  for (const q of quotations) {
    const linked = soByQuoteId.get(q.id);
    if (linked) {
      q.status = 'CONVERTED';
      q.sales_order_id = linked.id;
    }
  }

  const soNoMap = new Map(sales_orders.map((s) => [s.id, s.order_no]));

  const normalizePickStatus = (raw: unknown): PickList['status'] => {
    const st = String(raw ?? '').toUpperCase();
    if (['DISPATCHED', 'SHIPPED', 'COMPLETED', 'CLOSED'].includes(st)) return 'DISPATCHED';
    if (['PICKED', 'APPROVED', 'READY', 'CONFIRMED'].includes(st)) return 'PICKED';
    return 'OPEN';
  };

  const pick_lists: PickList[] = pickListsRaw.map((p) => ({
    id: String(p.id),
    tenant_id: String(p.tenant_id ?? tenantId),
    pick_no: String(p.pick_no ?? ''),
    sales_order_id: String(p.sales_order_id ?? ''),
    order_no: String(p.order_no ?? soNoMap.get(String(p.sales_order_id)) ?? ''),
    warehouse_id: String(p.warehouse_id ?? ''),
    status: normalizePickStatus(p.status),
    assigned_to:
      userNameById.get(String(p.assigned_to ?? '')) ||
      String(p.assigned_to_name ?? warehouseCodeById.get(String(p.warehouse_id ?? '')) ?? 'Warehouse'),
    created_at: String(p.created_at ?? new Date().toISOString()),
  }));

  const shipments: Shipment[] = shipmentsRaw.map((s) => ({
    id: String(s.id),
    tenant_id: String(s.tenant_id ?? tenantId),
    shipment_no: String(s.shipment_no ?? ''),
    sales_order_id: String(s.sales_order_id ?? ''),
    order_no: String(s.order_no ?? soNoMap.get(String(s.sales_order_id)) ?? ''),
    customer_name: String(s.customer_name ?? ''),
    warehouse_id: String(s.warehouse_id ?? ''),
    carrier: String(s.carrier ?? ''),
    tracking_no: String(s.tracking_no ?? ''),
    dispatched_at: String(s.dispatched_at ?? s.created_at ?? ''),
    status: (s.status as Shipment['status']) || 'DISPATCHED',
  }));

  const sales_invoices: SalesInvoice[] = salesInvoicesRaw.map((inv) => {
    // Live rows often store amount in total_amount while grand_total stays 0
    const rawGrand = Number(inv.grand_total ?? 0);
    const rawTotal = Number(inv.total_amount ?? 0);
    const grandTotal = rawGrand > 0 ? rawGrand : rawTotal;
    const balanceDue = Number(inv.balance_due ?? 0);
    return {
      id: String(inv.id),
      tenant_id: String(inv.tenant_id ?? tenantId),
      invoice_no: String(inv.invoice_no ?? ''),
      sales_order_id: inv.sales_order_id ? String(inv.sales_order_id) : undefined,
      order_no: inv.order_no ? String(inv.order_no) : inv.sales_order_id ? soNoMap.get(String(inv.sales_order_id)) : undefined,
      customer_id: String(inv.customer_id ?? ''),
      customer_name: String(inv.customer_name ?? customerMap.get(String(inv.customer_id))?.name ?? ''),
      invoice_date: String(inv.invoice_date ?? String(inv.created_at ?? '').slice(0, 10)),
      due_date: String(inv.due_date ?? ''),
      status: (inv.status as SalesInvoice['status']) || 'POSTED',
      subtotal: Number(inv.subtotal ?? 0),
      tax_total: Number(inv.tax_total ?? inv.tax_amount ?? 0),
      grand_total: grandTotal,
      amount_paid: Number(inv.amount_paid ?? inv.paid_amount ?? Math.max(0, grandTotal - balanceDue)),
      balance_due: balanceDue,
      lines: mapDocLines(salesInvoiceLinesRaw, 'invoice_id', String(inv.id)),
      journal_entry_id: inv.journal_entry_id ? String(inv.journal_entry_id) : undefined,
    };
  });

  const invNoMap = new Map(sales_invoices.map((i) => [i.id, i.invoice_no]));

  const receipts: CustomerReceipt[] = receiptsRaw.map((r) => ({
    id: String(r.id),
    tenant_id: String(r.tenant_id ?? tenantId),
    receipt_no: String(r.receipt_no ?? ''),
    invoice_id: String(r.invoice_id ?? ''),
    invoice_no: String(r.invoice_no ?? invNoMap.get(String(r.invoice_id)) ?? ''),
    customer_id: String(r.customer_id ?? ''),
    customer_name: String(r.customer_name ?? customerMap.get(String(r.customer_id))?.name ?? ''),
    receipt_date: String(r.receipt_date ?? String(r.created_at ?? '').slice(0, 10)),
    amount: Number(r.amount ?? 0),
    payment_method: (r.payment_method as CustomerReceipt['payment_method']) || 'NEFT',
    reference_no: String(r.reference_no ?? ''),
    journal_entry_id: r.journal_entry_id ? String(r.journal_entry_id) : undefined,
    created_by: String(r.created_by ?? 'Finance'),
  }));

  const sales_returns: SalesReturn[] = salesReturnsRaw.map((sr) => ({
    id: String(sr.id),
    tenant_id: String(sr.tenant_id ?? tenantId),
    return_no: String(sr.return_no ?? ''),
    invoice_no: String(sr.invoice_no ?? ''),
    customer_name: String(sr.customer_name ?? ''),
    item_name: String(sr.item_name ?? ''),
    qty: Number(sr.qty ?? 0),
    reason: String(sr.reason ?? ''),
    credit_amount: Number(sr.credit_amount ?? 0),
    status: (sr.status as SalesReturn['status']) || 'APPROVED',
    created_at: String(sr.created_at ?? new Date().toISOString()),
  }));

  const requesterNameByUserId = new Map(
    employeesRaw
      .filter((e) => e.user_id)
      .map((e) => [String(e.user_id), String(e.full_name ?? 'Employee')])
  );

  const purchase_requisitions: PurchaseRequisition[] = prsRaw.map((pr) => ({
    id: String(pr.id),
    tenant_id: String(pr.tenant_id ?? tenantId),
    pr_no: String(pr.pr_no ?? pr.req_no ?? ''),
    requested_by: String(pr.requested_by ?? pr.created_by ?? ''),
    requested_by_name: String(
      pr.requested_by_name ??
        requesterNameByUserId.get(String(pr.created_by ?? pr.requested_by ?? '')) ??
        'Requester'
    ),
    department: String(pr.department ?? 'Procurement'),
    required_date: String(pr.required_date ?? pr.required_by ?? ''),
    reason: String(pr.reason ?? ''),
    status: (pr.status as PurchaseRequisition['status']) || 'DRAFT',
    estimated_total: Number(pr.estimated_total ?? pr.total_amount ?? 0),
    source_agent_approval_id: pr.source_agent_approval_id ? String(pr.source_agent_approval_id) : undefined,
    lines: prLinesRaw
      .filter((l) => String(l.requisition_id ?? l.pr_id ?? l.purchase_requisition_id) === String(pr.id))
      .map((l) => {
        const it = itemMap.get(String(l.item_id));
        const qty = Number(l.qty ?? 0);
        const unitCost = Number(l.estimated_unit_cost ?? l.unit_cost ?? 0);
        return {
          id: String(l.id),
          item_id: String(l.item_id ?? ''),
          sku: String(l.sku ?? it?.sku ?? ''),
          item_name: String(l.item_name ?? it?.name ?? ''),
          qty,
          estimated_unit_cost: unitCost,
          line_total: Number(l.line_total ?? qty * unitCost),
        };
      }),
    created_at: String(pr.created_at ?? new Date().toISOString()),
  }));

  const purchase_orders: PurchaseOrder[] = posRaw.map((po) => ({
    id: String(po.id),
    tenant_id: String(po.tenant_id ?? tenantId),
    po_no: String(po.po_no ?? ''),
    pr_id: po.pr_id || po.requisition_id ? String(po.pr_id ?? po.requisition_id) : undefined,
    pr_no: po.pr_no ? String(po.pr_no) : undefined,
    vendor_id: String(po.vendor_id ?? ''),
    vendor_name: String(po.vendor_name ?? vendorMap.get(String(po.vendor_id))?.name ?? ''),
    warehouse_id: String(po.warehouse_id ?? ''),
    order_date: String(po.order_date ?? String(po.created_at ?? '').slice(0, 10)),
    expected_date: String(po.expected_date ?? po.expected_delivery_date ?? ''),
    status: (po.status as PurchaseOrder['status']) || 'ISSUED',
    subtotal: Number(po.subtotal ?? 0),
    tax_total: Number(po.tax_total ?? po.tax_amount ?? 0),
    grand_total: Number(po.grand_total ?? po.total_amount ?? 0),
    lines: poLinesRaw
      .filter((l) => String(l.po_id ?? l.purchase_order_id) === String(po.id))
      .map((l) => {
        const it = itemMap.get(String(l.item_id));
        return {
          id: String(l.id),
          item_id: String(l.item_id ?? ''),
          sku: String(l.sku ?? it?.sku ?? ''),
          item_name: String(l.item_name ?? it?.name ?? ''),
          qty_ordered: Number(l.qty_ordered ?? l.ordered_qty ?? l.qty ?? 0),
          qty_received: Number(l.qty_received ?? l.received_qty ?? 0),
          unit_cost: Number(l.unit_cost ?? 0),
          gst_rate: Number(l.gst_rate ?? 18),
          line_total: Number(
            l.line_total ??
              Number(l.qty_ordered ?? l.ordered_qty ?? l.qty ?? 0) * Number(l.unit_cost ?? 0)
          ),
        };
      }),
  }));

  const poNoMap = new Map(purchase_orders.map((p) => [p.id, p.po_no]));

  const poById = new Map(purchase_orders.map((p) => [p.id, p]));
  const poLineById = new Map(poLinesRaw.map((l) => [String(l.id), l]));

  const goods_receipts: GoodsReceipt[] = grnsRaw.map((g) => {
    const poId = String(g.purchase_order_id ?? g.po_id ?? '');
    const po = poById.get(poId);
    const vendorId = String(g.vendor_id ?? po?.vendor_id ?? '');
    let lines = grnLinesRaw
      .filter((l) => String(l.goods_receipt_id ?? l.grn_id) === String(g.id))
      .map((l) => {
        const it = itemMap.get(String(l.item_id));
        const poLine = poLineById.get(String(l.purchase_order_line_id ?? ''));
        const poLineItem = poLine ? itemMap.get(String(poLine.item_id ?? '')) : undefined;
        const accepted = Number(l.accepted_qty ?? l.qty_accepted ?? l.qty_received ?? 0);
        return {
          id: String(l.id),
          item_id: String(l.item_id ?? poLine?.item_id ?? ''),
          sku: String(l.sku ?? it?.sku ?? poLineItem?.sku ?? ''),
          item_name: String(l.item_name ?? it?.name ?? poLineItem?.name ?? ''),
          qty_received: Number(l.qty_received ?? accepted),
          qty_accepted: accepted,
          unit_cost: Number(l.unit_cost ?? poLine?.unit_cost ?? 0),
        };
      });
    if (lines.length === 0 && po) {
      lines = po.lines.map((pl) => {
        const accepted = pl.qty_received > 0 ? pl.qty_received : pl.qty_ordered;
        return {
          id: `${g.id}:${pl.id}`,
          item_id: pl.item_id,
          sku: pl.sku,
          item_name: pl.item_name,
          qty_received: accepted,
          qty_accepted: accepted,
          unit_cost: pl.unit_cost,
        };
      });
    }
    return {
      id: String(g.id),
      tenant_id: String(g.tenant_id ?? tenantId),
      grn_no: String(g.grn_no ?? ''),
      po_id: poId,
      po_no: String(g.po_no ?? po?.po_no ?? poNoMap.get(poId) ?? ''),
      vendor_name: String(
        g.vendor_name ?? po?.vendor_name ?? vendorMap.get(vendorId)?.name ?? ''
      ),
      warehouse_id: String(g.warehouse_id ?? po?.warehouse_id ?? ''),
      receipt_date: String(g.receipt_date ?? String(g.created_at ?? '').slice(0, 10)),
      status: (g.status as GoodsReceipt['status']) || 'DRAFT',
      posted_by: g.posted_by || g.received_by
        ? userNameById.get(String(g.posted_by ?? g.received_by)) || String(g.posted_by ?? g.received_by)
        : undefined,
      lines,
    };
  });

  const grnAmountByPoId = new Map<string, number>();
  const grnNoByPoId = new Map<string, string>();
  for (const grn of goods_receipts) {
    const amt = grn.lines.reduce((sum, line) => sum + line.qty_accepted * line.unit_cost, 0);
    grnAmountByPoId.set(grn.po_id, (grnAmountByPoId.get(grn.po_id) || 0) + amt);
    if (grn.po_id && !grnNoByPoId.has(grn.po_id)) grnNoByPoId.set(grn.po_id, grn.grn_no);
  }
  for (const po of purchase_orders) {
    if ((grnAmountByPoId.get(po.id) || 0) > 0) continue;
    const fromPoLines = po.lines.reduce((sum, line) => {
      const qty = line.qty_received > 0 ? line.qty_received : 0;
      return sum + qty * line.unit_cost;
    }, 0);
    if (fromPoLines > 0) grnAmountByPoId.set(po.id, fromPoLines);
  }

  const supplier_invoices: SupplierInvoice[] = supplierInvoicesRaw.map((b) => {
    const mismatchObj = asObj(b.mismatch_details);
    const poId = String(b.purchase_order_id ?? b.po_id ?? '');
    const po = poById.get(poId);
    const billedAmount = Number(b.billed_amount ?? b.total_amount ?? 0);
    const poAmount = Number(
      b.po_amount ?? mismatchObj.po_amount ?? po?.grand_total ?? po?.subtotal ?? 0
    );
    const grnAmount = Number(
      b.grn_amount ?? mismatchObj.grn_amount ?? (poId ? grnAmountByPoId.get(poId) : 0) ?? 0
    );
    const jsonVariance = extractMismatchVariance(b.mismatch_details);
    const computedVariance =
      jsonVariance ||
      (billedAmount && poAmount ? billedAmount - poAmount : 0) ||
      (billedAmount && grnAmount ? billedAmount - grnAmount : 0);
    return {
      id: String(b.id),
      tenant_id: String(b.tenant_id ?? tenantId),
      bill_no: String(b.bill_no ?? ''),
      vendor_id: String(b.vendor_id ?? ''),
      vendor_name: String(b.vendor_name ?? vendorMap.get(String(b.vendor_id))?.name ?? ''),
      po_no: b.po_no ? String(b.po_no) : poId ? poNoMap.get(poId) : undefined,
      grn_no: b.grn_no ? String(b.grn_no) : poId ? grnNoByPoId.get(poId) : undefined,
      bill_date: String(b.bill_date ?? b.invoice_date ?? String(b.created_at ?? '').slice(0, 10)),
      due_date: String(b.due_date ?? ''),
      po_amount: poAmount,
      grn_amount: grnAmount,
      billed_amount: billedAmount,
      variance_amount: Number(b.variance_amount ?? computedVariance),
      match_status: mapMatchStatus(b.match_status),
      status: (b.status as SupplierInvoice['status']) || 'DRAFT',
      extraction_job_id: b.extraction_job_id ? String(b.extraction_job_id) : undefined,
    };
  });

  const chart_of_accounts: ChartAccount[] = coaRaw.map((a) => ({
    id: String(a.id),
    code: String(a.code ?? a.account_code ?? ''),
    name: String(a.name ?? a.account_name ?? ''),
    type: (a.type ?? a.account_type ?? 'ASSET') as ChartAccount['type'],
    balance: Number(a.balance ?? a.current_balance ?? 0),
    is_system: Boolean(a.is_system),
  }));

  const fiscal_periods: FiscalPeriod[] = fiscalPeriodsRaw.map((fp) => ({
    id: String(fp.id),
    name: String(fp.name ?? ''),
    start_date: String(fp.start_date ?? ''),
    end_date: String(fp.end_date ?? ''),
    status: (fp.status as FiscalPeriod['status']) || 'OPEN',
  }));

  const bank_accounts: BankAccount[] = bankAccountsRaw
    .filter((b) => b.is_active !== false)
    .map((b) => ({
      id: String(b.id),
      bank_name: String(b.bank_name ?? ''),
      account_no_masked: String(b.account_no_masked ?? b.account_number_masked ?? b.account_no ?? '****'),
      ifsc: String(b.ifsc ?? ''),
      account_type: (b.account_type as BankAccount['account_type']) || 'CURRENT',
      gl_balance: Number(b.gl_balance ?? b.current_balance ?? 0),
      bank_statement_balance: Number(b.bank_statement_balance ?? b.statement_balance ?? b.current_balance ?? 0),
      last_reconciled: String(b.last_reconciled ?? b.updated_at ?? ''),
    }));

  const coaById = new Map(chart_of_accounts.map((a) => [a.id, a]));
  const journal_entries: JournalEntry[] = journalsRaw.map((j) => {
    let lines = journalLinesRaw
      .filter((l) => String(l.journal_entry_id ?? l.journal_id) === String(j.id))
      .map((l) => {
        const acc = coaById.get(String(l.account_id ?? ''));
        return {
          id: String(l.id),
          account_code: String(l.account_code ?? acc?.code ?? ''),
          account_name: String(l.account_name ?? acc?.name ?? ''),
          debit: Number(l.debit ?? l.debit_amount ?? 0),
          credit: Number(l.credit ?? l.credit_amount ?? 0),
          memo: l.memo ? String(l.memo) : l.description ? String(l.description) : undefined,
        };
      });
    let debitSum = lines.reduce((s, l) => s + l.debit, 0);
    let creditSum = lines.reduce((s, l) => s + l.credit, 0);
    if (debitSum === 0 && creditSum === 0) {
      const srcId = String(j.source_id ?? '');
      const inv =
        sales_invoices.find((i) => i.id === srcId || i.journal_entry_id === String(j.id)) ||
        sales_invoices.find((i) => i.invoice_no && String(j.memo ?? '').includes(i.invoice_no));
      const rec = receipts.find((r) => r.journal_entry_id === String(j.id) || r.id === srcId);
      const amt = Number(inv?.grand_total ?? rec?.amount ?? 0);
      if (amt > 0) {
        debitSum = amt;
        creditSum = amt;
        lines = [
          {
            id: `${j.id}-dr`,
            account_code: rec ? '1000' : '1100',
            account_name: rec ? 'Cash & Bank' : 'Accounts Receivable',
            debit: amt,
            credit: 0,
            memo: String(j.memo ?? inv?.invoice_no ?? rec?.receipt_no ?? ''),
          },
          {
            id: `${j.id}-cr`,
            account_code: rec ? '1100' : '4000',
            account_name: rec ? 'Accounts Receivable' : 'Trading Sales Revenue',
            debit: 0,
            credit: amt,
            memo: String(j.memo ?? inv?.invoice_no ?? rec?.receipt_no ?? ''),
          },
        ];
      }
    }
    return {
      id: String(j.id),
      tenant_id: String(j.tenant_id ?? tenantId),
      journal_no: String(j.journal_no ?? ''),
      entry_date: String(j.entry_date ?? String(j.created_at ?? '').slice(0, 10)),
      period_id: String(j.period_id ?? j.fiscal_period_id ?? ''),
      reference_type: String(j.reference_type ?? j.source_type ?? ''),
      reference_no: String(j.reference_no ?? j.source_id ?? j.journal_no ?? ''),
      description: String(j.description ?? j.memo ?? ''),
      status: (j.status as JournalEntry['status']) || 'POSTED',
      total_debit: Number(j.total_debit) > 0 ? Number(j.total_debit) : debitSum,
      total_credit: Number(j.total_credit) > 0 ? Number(j.total_credit) : creditSum,
      lines,
      posted_by: userNameById.get(String(j.posted_by ?? j.created_by ?? '')) || String(j.posted_by ?? 'System'),
      created_at: String(j.created_at ?? new Date().toISOString()),
    };
  });

  const expenses: ExpenseRecord[] = expensesRaw.map((e) => ({
    id: String(e.id),
    tenant_id: String(e.tenant_id ?? tenantId),
    expense_no: String(e.expense_no ?? ''),
    category: String(e.category ?? ''),
    vendor_or_payee: String(e.vendor_or_payee ?? ''),
    expense_date: String(e.expense_date ?? ''),
    amount: Number(e.amount ?? 0),
    gst_amount: Number(e.gst_amount ?? 0),
    status: (e.status as ExpenseRecord['status']) || 'POSTED',
    created_by: String(e.created_by ?? ''),
  }));

  const employees: Employee[] = employeesRaw.map((e) => ({
    id: String(e.id),
    emp_code: String(e.emp_code ?? ''),
    full_name: String(e.full_name ?? ''),
    designation: String(e.designation ?? ''),
    department: String(e.department ?? ''),
    branch_name: String(e.branch_name ?? 'HQ'),
    email: String(e.email ?? ''),
    status: (e.status as Employee['status']) || 'ACTIVE',
    leave_balance_days: Number(e.leave_balance_days ?? 0),
  }));

  const attendance_records: AttendanceRecord[] = attendanceRaw.map((a) => ({
    id: String(a.id),
    emp_code: String(a.emp_code ?? ''),
    employee_name: String(a.employee_name ?? ''),
    date: String(a.date ?? ''),
    check_in: String(a.check_in ?? ''),
    check_out: String(a.check_out ?? ''),
    status: (a.status as AttendanceRecord['status']) || 'PRESENT',
    source: (a.source as AttendanceRecord['source']) || 'BIOMETRIC',
  }));

  const leave_requests: LeaveRequest[] = leavesRaw.map((l) => ({
    id: String(l.id),
    emp_code: String(l.emp_code ?? ''),
    employee_name: String(l.employee_name ?? ''),
    leave_type: (l.leave_type as LeaveRequest['leave_type']) || 'CASUAL',
    from_date: String(l.from_date ?? ''),
    to_date: String(l.to_date ?? ''),
    days: Number(l.days ?? 1),
    reason: String(l.reason ?? ''),
    status: (l.status as LeaveRequest['status']) || 'PENDING',
  }));

  const expense_claims: ExpenseClaim[] = expenseClaimsRaw.map((c) => ({
    id: String(c.id),
    claim_no: String(c.claim_no ?? ''),
    employee_name: String(c.employee_name ?? ''),
    category: String(c.category ?? ''),
    claim_date: String(c.claim_date ?? ''),
    amount: Number(c.amount ?? 0),
    description: String(c.description ?? ''),
    status: (c.status as ExpenseClaim['status']) || 'SUBMITTED',
  }));

  const instanceById = new Map(workflowInstancesRaw.map((w) => [String(w.id), w]));
  const prById = new Map(purchase_requisitions.map((p) => [p.id, p]));
  const quoteById = new Map(quotations.map((q) => [q.id, q]));
  const billById = new Map(supplier_invoices.map((b) => [b.id, b]));

  const resolveApprovalMeta = (entityTypeRaw: unknown, entityIdRaw: unknown, initiatorIdRaw: unknown) => {
    const entityType = String(entityTypeRaw ?? 'PURCHASE_REQUISITION').toUpperCase();
    const entityId = String(entityIdRaw ?? '');
    const initiatorId = String(initiatorIdRaw ?? '');
    let entity_no = '';
    let amount = 0;
    let title = '';
    if (entityType.includes('REQUISITION') || entityType === 'PR') {
      const pr = prById.get(entityId);
      entity_no = pr?.pr_no || '';
      amount = pr?.estimated_total || 0;
      title = `Approve Purchase Requisition ${entity_no}`.trim();
    } else if (entityType.includes('QUOT')) {
      const qt = quoteById.get(entityId);
      entity_no = qt?.quote_no || '';
      amount = qt?.grand_total || 0;
      title = `Approve Quotation ${entity_no}`.trim();
    } else if (entityType.includes('INVOICE') || entityType.includes('BILL') || entityType.includes('SUPPLIER')) {
      const bill = billById.get(entityId);
      entity_no = bill?.bill_no || '';
      amount = bill?.billed_amount || 0;
      title = `Approve Supplier Bill ${entity_no}`.trim();
    }
    let initiator_name =
      userNameById.get(initiatorId) ||
      (initiatorId.includes('@') ? initiatorId : '');
    if (!initiator_name || initiator_name === 'Unknown') {
      const bill = billById.get(entityId);
      const pr = prById.get(entityId);
      initiator_name =
        (pr?.requested_by_name && pr.requested_by_name !== 'Requester' ? pr.requested_by_name : '') ||
        bill?.vendor_name ||
        'Aster Trading';
    }
    return {
      entity_type: (entityType.includes('QUOT')
        ? 'QUOTATION'
        : entityType.includes('INVOICE') || entityType.includes('BILL')
          ? 'SUPPLIER_INVOICE'
          : 'PURCHASE_REQUISITION') as ApprovalTask['entity_type'],
      entity_id: entityId,
      entity_no,
      amount,
      title,
      initiator_id: initiatorId,
      initiator_name,
    };
  };

  const approval_tasks: ApprovalTask[] = (approvalTasksRaw.length > 0 ? approvalTasksRaw : workflowInstancesRaw).map(
    (t) => {
      const inst = instanceById.get(String(t.workflow_instance_id ?? t.id));
      const meta = resolveApprovalMeta(
        t.entity_type ?? inst?.entity_type,
        t.entity_id ?? inst?.entity_id,
        t.initiator_id ?? inst?.initiator_id
      );
      const statusRaw = String(t.status ?? inst?.status ?? 'PENDING').toUpperCase();
      const status: ApprovalTask['status'] =
        statusRaw === 'APPROVED' || statusRaw === 'REJECTED' ? (statusRaw as ApprovalTask['status']) : 'PENDING';
      return {
        id: String(t.id),
        tenant_id: String(t.tenant_id ?? tenantId),
        entity_type: meta.entity_type,
        entity_id: meta.entity_id,
        entity_no: String(t.entity_no ?? meta.entity_no),
        title: String(t.title ?? meta.title ?? `${meta.entity_type} ${meta.entity_no}`),
        amount: Number(t.amount ?? meta.amount ?? 0),
        initiator_id: meta.initiator_id,
        initiator_name: String(t.initiator_name ?? meta.initiator_name),
        required_role: (t.required_role as ApprovalTask['required_role']) || 'FINANCE_APPROVER',
        status,
        created_at: String(t.created_at ?? inst?.created_at ?? new Date().toISOString()),
        decided_by: t.decided_by ? userNameById.get(String(t.decided_by)) || String(t.decided_by) : undefined,
        decided_at: t.decided_at ? String(t.decided_at) : undefined,
        comments: t.comments ? String(t.comments) : undefined,
      };
    }
  );

  const documents: DocumentRecord[] = documentsRaw.map((d) => ({
    id: String(d.id),
    tenant_id: String(d.tenant_id ?? tenantId),
    file_name: String(d.file_name ?? ''),
    doc_type: (d.doc_type ?? d.doc_category ?? 'SUPPLIER_INVOICE') as DocumentRecord['doc_type'],
    file_size_kb: Number(d.file_size_kb ?? Math.round(Number(d.file_size_bytes ?? 0) / 1024)),
    storage_path: String(d.storage_path ?? ''),
    uploaded_by: String(d.uploaded_by ?? 'User'),
    uploaded_at: String(d.uploaded_at ?? d.created_at ?? new Date().toISOString()),
    extraction_status: (d.extraction_status as DocumentRecord['extraction_status']) || 'PENDING',
  }));

  const docNameMap = new Map(documents.map((d) => [d.id, d.file_name]));

  const extraction_jobs: ExtractionJob[] = extractionJobsRaw.map((j) => {
    const rawPayload = {
      ...asObj(j.extracted_fields ?? j.extracted_payload),
      ...asObj(asObj(j.extracted_fields ?? j.extracted_payload).invoice),
      ...asObj(asObj(j.extracted_fields ?? j.extracted_payload).data),
      ...asObj(asObj(j.extracted_fields ?? j.extracted_payload).fields),
    };
    const flags = asArray<string>(j.validation_flags ?? j.validation_exceptions);
    return {
      id: String(j.id),
      tenant_id: String(j.tenant_id ?? tenantId),
      document_id: String(j.document_id ?? ''),
      file_name: String(j.file_name ?? docNameMap.get(String(j.document_id)) ?? 'Document'),
      status: (j.status as ExtractionJob['status']) || 'NEEDS_REVIEW',
      confidence_score: Number(j.confidence_score ?? 0),
      extracted_fields: {
        vendor_name: String(rawPayload.vendor_name ?? rawPayload.vendor ?? '—'),
        invoice_no: String(rawPayload.invoice_no ?? rawPayload.invoice_number ?? '—'),
        invoice_date: String(rawPayload.invoice_date ?? ''),
        po_no: String(rawPayload.po_no ?? rawPayload.purchase_order_no ?? '—'),
        grn_no: String(rawPayload.grn_no ?? '—'),
        subtotal: Number(rawPayload.subtotal ?? 0),
        gst_amount: Number(rawPayload.gst_amount ?? rawPayload.tax_amount ?? 0),
        grand_total: Number(rawPayload.grand_total ?? rawPayload.total_amount ?? rawPayload.total ?? 0),
        line_items: asArray(rawPayload.line_items),
      },
      validation_flags: flags,
      linked_bill_id: j.linked_bill_id ? String(j.linked_bill_id) : undefined,
      created_at: String(j.created_at ?? new Date().toISOString()),
    };
  });

  const DEFAULT_POLICIES: AgentPolicy[] = [
    { agent_code: 'ORCHESTRATOR', display_name: 'Business Orchestrator', description: 'Cross-functional executive assistant synthesizing stock, AR/AP & orders.', is_enabled: true, max_autonomy: 'L2', auto_approve_max_amount: 0, allowed_tools: ['query_erp'], escalation_role: 'OWNER_ADMIN' },
    { agent_code: 'CFO_AGENT', display_name: 'CFO Agent', description: 'Cash position, working capital & overdue AR analysis.', is_enabled: true, max_autonomy: 'L1', auto_approve_max_amount: 0, allowed_tools: ['query_gl'], escalation_role: 'FINANCE_APPROVER' },
    { agent_code: 'SALES_AGENT', display_name: 'Sales Agent', description: 'Stalled quotations, pipeline conversion & credit limits.', is_enabled: true, max_autonomy: 'L1', auto_approve_max_amount: 0, allowed_tools: ['query_sales'], escalation_role: 'SALES' },
    { agent_code: 'PROCUREMENT_AGENT', display_name: 'Procurement Agent', description: 'Vendor lead times & 3-way match bill discrepancy review.', is_enabled: true, max_autonomy: 'L2', auto_approve_max_amount: 50000, allowed_tools: ['query_p2p'], escalation_role: 'PROCUREMENT' },
    { agent_code: 'INVENTORY_AGENT', display_name: 'Inventory Agent', description: 'Monitors reorder-point breaches & drafts replenishment PRs.', is_enabled: true, max_autonomy: 'L2', auto_approve_max_amount: 100000, allowed_tools: ['queue_pr'], escalation_role: 'PROCUREMENT' },
    { agent_code: 'COLLECTIONS_AGENT', display_name: 'Collections Agent', description: 'Scans overdue invoices & drafts WF05 payment reminders.', is_enabled: true, max_autonomy: 'L2', auto_approve_max_amount: 0, allowed_tools: ['queue_email'], escalation_role: 'FINANCE_APPROVER' },
    { agent_code: 'DOCUMENT_AGENT', display_name: 'Document AI Agent', description: 'WF03 OCR extraction & 3-way match validation.', is_enabled: true, max_autonomy: 'L2', auto_approve_max_amount: 0, allowed_tools: ['extract_doc'], escalation_role: 'FINANCE_APPROVER' },
  ];

  const agent_policies: AgentPolicy[] =
    agentPoliciesRaw.length > 0
      ? agentPoliciesRaw.map((p) => ({
          agent_code: p.agent_code as AgentPolicy['agent_code'],
          display_name: String(p.display_name ?? p.agent_code ?? ''),
          description: String(p.description ?? ''),
          is_enabled: Boolean(p.is_enabled ?? true),
          max_autonomy: (p.max_autonomy as AgentPolicy['max_autonomy']) || 'L2',
          auto_approve_max_amount: Number(p.auto_approve_max_amount ?? 0),
          allowed_tools: asArray<string>(p.allowed_tools),
          escalation_role: (p.escalation_role as AgentPolicy['escalation_role']) || 'OWNER_ADMIN',
        }))
      : DEFAULT_POLICIES;

  const agent_runs: AgentRun[] = agentRunsRaw.map((r) => {
    const outputObj = asObj(r.final_output ?? r.output_payload ?? r.response_payload ?? r.result);
    const planObj = asObj(r.plan_json);
    const promptText = String(r.prompt ?? r.input_prompt ?? '');
    const looksAnalytical =
      /low[- ]stock|overdue|summariz|analys|audit 3-way|what is|how many|risks?\b/i.test(promptText) &&
      !/\b(draft pr|create pr|send reminder|queue)\b/i.test(promptText);
    let proposed_action = mapProposedAction(
      r.proposed_action ?? outputObj.proposed_action ?? planObj.proposed_action
    );
    if (looksAnalytical) proposed_action = undefined;
    const requiresApprovalFlag = outputObj.requires_approval ?? planObj.requires_approval;
    const requires_approval =
      !looksAnalytical &&
      Boolean(proposed_action) &&
      requiresApprovalFlag !== false &&
      requiresApprovalFlag !== 'false';
    const rawStatus = String(r.status ?? '').toUpperCase();
    const status: AgentRun['status'] =
      rawStatus === 'FAILED'
        ? 'FAILED'
        : looksAnalytical || rawStatus === 'COMPLETED' || rawStatus === 'SUCCEEDED' || rawStatus === 'SUCCESS'
          ? 'COMPLETED'
          : requires_approval
            ? 'AWAITING_APPROVAL'
            : 'COMPLETED';
    const durationMs =
      r.duration_ms !== undefined && r.duration_ms !== null
        ? Number(r.duration_ms)
        : r.started_at && r.completed_at
        ? Math.max(0, new Date(String(r.completed_at)).getTime() - new Date(String(r.started_at)).getTime())
        : 0;
    return {
      id: String(r.id),
      tenant_id: String(r.tenant_id ?? tenantId),
      agent_code: r.agent_code as AgentRun['agent_code'],
      prompt: String(r.prompt ?? r.input_prompt ?? ''),
      status,
      duration_ms: durationMs,
      summary: outputObj.summary ? String(outputObj.summary) : undefined,
      requires_approval,
      verified_facts: asArray<string>(r.verified_facts ?? outputObj.verified_facts ?? outputObj.facts),
      assumptions: asArray<string>(r.assumptions ?? outputObj.assumptions),
      recommendations: asArray<string>(r.recommendations ?? outputObj.recommendations),
      proposed_action,
      triggered_by:
        userNameById.get(String(r.triggered_by_user_id ?? r.triggered_by ?? '')) ||
        String(r.trigger_type ?? 'User'),
      created_at: String(r.started_at ?? r.created_at ?? new Date().toISOString()),
    };
  });

  const runMap = new Map(agent_runs.map((r) => [r.id, r]));

  const agent_approvals: AgentApproval[] = agentApprovalsRaw.map((a) => {
    const payloadObj = asObj(a.payload ?? a.proposed_payload);
    const linkedRun = a.agent_run_id ? runMap.get(String(a.agent_run_id)) : undefined;
    const actionType = (a.action_type ?? a.proposed_action_type ?? 'CREATE_DRAFT_PR') as AgentApproval['action_type'];
    const resolvedAgentCode = (a.agent_code ?? payloadObj.agent_code ?? linkedRun?.agent_code ?? 'ORCHESTRATOR') as AgentApproval['agent_code'];
    return {
      id: String(a.id),
      tenant_id: String(a.tenant_id ?? tenantId),
      agent_code: resolvedAgentCode,
      action_type: actionType,
      title: String(a.title ?? payloadObj.title ?? payloadObj.summary ?? `${actionType.replace(/_/g, ' ')}`),
      rationale: String(a.rationale ?? payloadObj.rationale ?? payloadObj.reason ?? 'Queued by specialist AI agent for human approval.'),
      evidence: asArray<string>(a.evidence ?? a.evidence_refs),
      payload: payloadObj,
      estimated_amount: (() => {
        const direct = Number(
          a.estimated_amount ?? a.estimated_impact ?? payloadObj.estimated_amount ?? payloadObj.estimated_impact ?? 0
        );
        if (direct > 0) return direct;
        const blobs = asArray<string>(a.evidence ?? a.evidence_refs ?? payloadObj.evidence);
        for (const line of blobs) {
          const m = String(line).match(/₹\s*([\d,]+(?:\.\d{1,2})?)/);
          if (m) return Number(m[1].replace(/,/g, ''));
        }
        return 0;
      })(),
      status: (a.status as AgentApproval['status']) || 'PENDING',
      created_at: String(a.created_at ?? new Date().toISOString()),
      reviewed_by: a.reviewed_by ? String(a.reviewed_by) : undefined,
      reviewed_at: a.reviewed_at ? String(a.reviewed_at) : undefined,
      review_notes: a.review_notes ? String(a.review_notes) : undefined,
      resulting_entity_no: a.resulting_entity_no ? String(a.resulting_entity_no) : undefined,
    };
  });

  const audit_events: AuditEvent[] = auditEventsRaw.map((ev) => {
    const afterObj = asObj(ev.after_state);
    return {
      id: String(ev.id),
      tenant_id: String(ev.tenant_id ?? tenantId),
      actor_id: String(ev.actor_id ?? ''),
      actor_name: String(ev.actor_name ?? afterObj.user_email ?? ev.actor_id ?? ev.actor_type ?? 'System'),
      actor_role: (ev.actor_role as AuditEvent['actor_role']) || 'OWNER_ADMIN',
      action: String(ev.action ?? ''),
      entity_type: String(ev.entity_type ?? ''),
      entity_no: String(ev.entity_no ?? afterObj.workflow ?? ev.entity_id ?? ''),
      details: String(ev.details ?? afterObj.message ?? (Object.keys(afterObj).length > 0 ? JSON.stringify(afterObj) : '')),
      created_at: String(ev.created_at ?? new Date().toISOString()),
    };
  });

  const domain_events: DomainEvent[] = domainEventsRaw.map((de) => ({
    id: String(de.id),
    tenant_id: String(de.tenant_id ?? tenantId),
    event_type: String(de.event_type ?? ''),
    entity_no: String(de.entity_no ?? ''),
    status: (de.status as DomainEvent['status']) || 'PROCESSED',
    n8n_workflow: String(de.n8n_workflow ?? 'WF01 Transactional Event Bus'),
    created_at: String(de.created_at ?? new Date().toISOString()),
  }));

  return {
    tenants,
    activeTenantId: tenantId,
    branches,
    warehouses,
    leads,
    customers,
    vendors,
    item_categories,
    units_of_measure,
    tax_codes,
    items,
    stock_balances,
    stock_movements,
    stock_transfers,
    quotations,
    sales_orders,
    pick_lists,
    shipments,
    sales_invoices,
    receipts,
    sales_returns,
    purchase_requisitions,
    purchase_orders,
    goods_receipts,
    supplier_invoices,
    chart_of_accounts,
    fiscal_periods,
    bank_accounts,
    journal_entries,
    expenses,
    employees,
    attendance_records,
    leave_requests,
    expense_claims,
    approval_tasks,
    documents,
    extraction_jobs,
    agent_policies,
    agent_runs,
    agent_approvals,
    audit_events,
    domain_events,
    idempotency_keys: [],
  };
}
