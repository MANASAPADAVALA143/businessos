import { AppDatabaseState, createSeedDatabase, DEMO_TENANT_ID } from '@/data/seedData';
import { isLiveBackendConfigured, supabase } from '@/lib/supabase';
import { generateId } from '@/lib/utils';
import { n8nWebhookClient } from '@/services/n8nWebhookClient';
import { loadLiveTenantDatabase } from '@/services/supabaseDataLoader';
import {
  AgentCode,
  AgentRun,
  DocumentRecord,
  JournalEntry,
  PurchaseRequisition,
  SalesInvoice,
  SalesOrder,
  UserProfile,
} from '@/types/domain';

const STORAGE_KEY = 'gnanova_agentic_os_db_v1';

export function loadLocalDb(): AppDatabaseState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as AppDatabaseState;
    }
  } catch {
    // Fallback if localStorage is restricted
  }
  const seed = createSeedDatabase();
  saveLocalDb(seed);
  return seed;
}

export function saveLocalDb(db: AppDatabaseState): void {
  if (isLiveBackendConfigured) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota / sandbox restriction
  }
}

export function resetLocalDb(): AppDatabaseState {
  const seed = createSeedDatabase();
  saveLocalDb(seed);
  return seed;
}

function nextSeq(prefix: string, existingCount: number): string {
  return `${prefix}-${String(existingCount + 1).padStart(5, '0')}`;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function markQuoteConverted(quoteId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('quotations').update({ status: 'CONVERTED' }).eq('id', quoteId);
  if (error) {
    console.warn('[convert] CONVERTED status not in enum, leaving live status:', error.message);
  }
}

/** Live RPC often skips reservation writes — ensure line + balance + stock_reservations. */
async function ensureLiveStockReservationForOrder(orderId: string, warehouseId: string): Promise<void> {
  if (!supabase || !orderId) return;
  const { data: lines, error: linesErr } = await supabase
    .from('sales_order_lines')
    .select('id, item_id, ordered_qty, qty, quantity, reserved_qty')
    .eq('sales_order_id', orderId);
  if (linesErr || !lines?.length) {
    console.warn('[convert] could not load SO lines for reservation:', linesErr?.message);
    return;
  }

  for (const line of lines) {
    const qty = Number(line.ordered_qty ?? line.qty ?? line.quantity ?? 0);
    const itemId = String(line.item_id ?? '');
    const lineId = String(line.id ?? '');
    if (!itemId || !lineId || qty <= 0) continue;

    if (Number(line.reserved_qty ?? 0) < qty) {
      const { error } = await supabase.from('sales_order_lines').update({ reserved_qty: qty }).eq('id', lineId);
      if (error) console.warn('[convert] SO line reserved_qty update failed:', error.message);
    }

    const { data: existingRes } = await supabase
      .from('stock_reservations')
      .select('id')
      .eq('sales_order_id', orderId)
      .eq('sales_order_line_id', lineId)
      .limit(1);
    if (!existingRes?.length) {
      const { data: so } = await supabase.from('sales_orders').select('tenant_id').eq('id', orderId).maybeSingle();
      const { error: resErr } = await supabase.from('stock_reservations').insert({
        tenant_id: so?.tenant_id || DEMO_TENANT_ID,
        sales_order_id: orderId,
        sales_order_line_id: lineId,
        item_id: itemId,
        warehouse_id: warehouseId,
        reserved_qty: qty,
        status: 'ACTIVE',
      });
      if (resErr) console.warn('[convert] stock_reservations insert failed:', resErr.message);
    }

    const { data: bal } = await supabase
      .from('stock_balances')
      .select('id, reserved_qty')
      .eq('item_id', itemId)
      .eq('warehouse_id', warehouseId)
      .maybeSingle();
    if (bal && Number(bal.reserved_qty ?? 0) < qty) {
      // available_qty is a generated column on live — update reserved_qty only
      const { error: balErr } = await supabase
        .from('stock_balances')
        .update({ reserved_qty: Number(bal.reserved_qty ?? 0) + qty, updated_at: new Date().toISOString() })
        .eq('id', bal.id);
      if (balErr) console.warn('[convert] stock_balances.reserved_qty update failed:', balErr.message);
    }
  }
}

function appendAudit(
  db: AppDatabaseState,
  actor: UserProfile,
  action: string,
  entity_type: string,
  entity_no: string,
  details: string
) {
  db.audit_events.unshift({
    id: generateId(),
    tenant_id: db.activeTenantId || DEMO_TENANT_ID,
    actor_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action,
    entity_type,
    entity_no,
    details,
    created_at: new Date().toISOString(),
  });
}

function appendDomainEvent(
  db: AppDatabaseState,
  event_type: string,
  entity_no: string,
  n8n_workflow = 'WF01 Transactional Event Bus'
) {
  db.domain_events.unshift({
    id: generateId(),
    tenant_id: db.activeTenantId || DEMO_TENANT_ID,
    event_type,
    entity_no,
    status: 'PROCESSED',
    n8n_workflow,
    created_at: new Date().toISOString(),
  });
}

export const BusinessEngine = {
  isLiveMode: isLiveBackendConfigured,

  async refreshLiveDb(tenantId: string): Promise<AppDatabaseState> {
    return loadLiveTenantDatabase(tenantId);
  },

  async rpcCreateTenantWorkspace(
    db: AppDatabaseState,
    actor: UserProfile,
    params: { legal_name: string; display_name: string; tax_no: string; currency: string; timezone: string }
  ): Promise<{ db: AppDatabaseState; tenantId: string }> {
    if (isLiveBackendConfigured && supabase) {
      const { data, error } = await supabase.rpc('rpc_create_tenant_workspace', {
        p_legal_name: params.legal_name,
        p_display_name: params.display_name,
        p_tax_no: params.tax_no,
        p_currency: params.currency,
        p_timezone: params.timezone,
      });
      if (error) throw new Error(error.message);
      const newTenantId = String(data);
      const liveDb = await loadLiveTenantDatabase(newTenantId);
      return { db: liveDb, tenantId: newTenantId };
    }

    const next = structuredClone(db);
    const newId = generateId();
    next.tenants.push({
      id: newId,
      legal_name: params.legal_name,
      display_name: params.display_name,
      tax_no: params.tax_no,
      currency: params.currency,
      timezone: params.timezone,
      industry_pack: 'Trading & Distribution',
      fiscal_year_start: '2026-04-01',
      is_demo: false,
    });
    next.activeTenantId = newId;
    appendAudit(next, actor, 'CREATE_TENANT', 'TENANT', params.display_name, `Created workspace ${params.legal_name}`);
    saveLocalDb(next);
    return { db: next, tenantId: newId };
  },

  async rpcJoinDemoTenant(db: AppDatabaseState, actor: UserProfile): Promise<AppDatabaseState> {
    if (isLiveBackendConfigured && supabase) {
      const { error } = await supabase.rpc('rpc_join_demo_tenant');
      if (error) throw new Error(error.message);
      return loadLiveTenantDatabase(DEMO_TENANT_ID);
    }
    const next = structuredClone(db);
    next.activeTenantId = DEMO_TENANT_ID;
    appendAudit(next, actor, 'JOIN_DEMO_TENANT', 'TENANT', 'Aster Trading', 'Joined Aster Trading & Distribution demo workspace');
    saveLocalDb(next);
    return next;
  },

  async rpcConvertQuoteToOrder(
    db: AppDatabaseState,
    actor: UserProfile,
    quotationId: string,
    warehouseId: string,
    idempotencyKey: string
  ): Promise<{ db: AppDatabaseState; order: SalesOrder }> {
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const quote = db.quotations.find((q) => q.id === quotationId);
      if (!quote) throw new Error('Quotation not found.');
      if (quote.status !== 'APPROVED' && quote.status !== 'CONVERTED') {
        throw new Error(`Quotation ${quote.quote_no} must be APPROVED before conversion (current: ${quote.status}).`);
      }
      const already = db.sales_orders.find((o) => o.quotation_id === quotationId);
      if (already) {
        await markQuoteConverted(quotationId);
        const liveDb = await loadLiveTenantDatabase(tenantId);
        const order = liveDb.sales_orders.find((o) => o.quotation_id === quotationId) || already;
        return { db: liveDb, order };
      }

      let rpcError: string | undefined;
      let rpcData: unknown;
      const rpcPayloads = [
        { p_quote_id: quotationId },
        { p_quotation_id: quotationId },
        { p_quote_id: quotationId, p_warehouse_id: warehouseId },
        { p_quotation_id: quotationId, p_warehouse_id: warehouseId },
        { quote_id: quotationId },
      ];
      for (const payload of rpcPayloads) {
        try {
          const rpcResult = await withTimeout(
            Promise.resolve(supabase.rpc('rpc_convert_quote_to_order', payload)),
            20000,
            'rpc_convert_quote_to_order'
          );
          if (!rpcResult.error) {
            rpcData = rpcResult.data;
            rpcError = undefined;
            break;
          }
          rpcError = rpcResult.error.message;
          if (!/could not find|does not exist|unexpected|unknown|named/i.test(rpcError)) break;
        } catch (e) {
          rpcError = (e as Error).message;
        }
      }

      let liveDb = await loadLiveTenantDatabase(tenantId);
      let order =
        liveDb.sales_orders.find((o) => o.quotation_id === quotationId) ||
        liveDb.sales_orders.find((o) => {
          const payload = rpcData as { id?: string; order_id?: string; sales_order_id?: string; order_no?: string } | null;
          if (!payload || typeof payload !== 'object') return false;
          return (
            o.id === payload.id ||
            o.id === payload.order_id ||
            o.id === payload.sales_order_id ||
            o.order_no === payload.order_no
          );
        });

      if (order) {
        await markQuoteConverted(quotationId);
        // Live RPC may create SO without updating reserved_qty / stock_reservations — backfill.
        await ensureLiveStockReservationForOrder(order.id, warehouseId || order.warehouse_id);
        liveDb = await loadLiveTenantDatabase(tenantId);
        order = liveDb.sales_orders.find((o) => o.quotation_id === quotationId) || order;
      }
      if (!order) {
        throw new Error(
          rpcError ||
            'rpc_convert_quote_to_order did not create a sales order. Quote must be APPROVED; conversion is RPC-only (n8n is not used for stock/SO writes).'
        );
      }
      return { db: liveDb, order };
    }

    const next = structuredClone(db);
    if (next.idempotency_keys.includes(idempotencyKey)) {
      throw new Error('Duplicate request blocked by idempotency guard.');
    }
    const quote = next.quotations.find((q) => q.id === quotationId);
    if (!quote) throw new Error('Quotation not found.');
    if (quote.status !== 'APPROVED') {
      throw new Error(`Quotation ${quote.quote_no} must be APPROVED before conversion (current: ${quote.status}).`);
    }

    for (const line of quote.lines) {
      const bal = next.stock_balances.find((b) => b.item_id === line.item_id && b.warehouse_id === warehouseId);
      if (!bal || bal.available_qty < line.qty) {
        throw new Error(`Insufficient available stock for ${line.sku} in selected warehouse.`);
      }
      bal.reserved_qty += line.qty;
      bal.available_qty = bal.on_hand_qty - bal.reserved_qty;
    }

    const orderNo = nextSeq('SO', next.sales_orders.length);
    const order: SalesOrder = {
      id: generateId(),
      tenant_id: next.activeTenantId || DEMO_TENANT_ID,
      order_no: orderNo,
      quotation_id: quote.id,
      quote_no: quote.quote_no,
      customer_id: quote.customer_id,
      customer_name: quote.customer_name,
      warehouse_id: warehouseId,
      order_date: new Date().toISOString().slice(0, 10),
      status: 'APPROVED',
      subtotal: quote.subtotal,
      tax_total: quote.tax_total,
      grand_total: quote.grand_total,
      lines: quote.lines,
      created_by: actor.full_name,
    };

    quote.status = 'CONVERTED';
    quote.sales_order_id = order.id;
    next.sales_orders.unshift(order);

    next.pick_lists.unshift({
      id: generateId(),
      tenant_id: order.tenant_id,
      pick_no: nextSeq('PL', next.pick_lists.length),
      sales_order_id: order.id,
      order_no: orderNo,
      warehouse_id: warehouseId,
      status: 'OPEN',
      assigned_to: 'Karthik Reddy',
      created_at: new Date().toISOString(),
    });

    next.idempotency_keys.push(idempotencyKey);
    appendDomainEvent(next, 'sales_order.approved', orderNo);
    appendAudit(next, actor, 'CONVERT_QUOTE_TO_ORDER', 'SALES_ORDER', orderNo, `Converted ${quote.quote_no} to ${orderNo} & reserved stock.`);
    saveLocalDb(next);
    return { db: next, order };
  },

  async rpcDispatchAndInvoiceOrder(
    db: AppDatabaseState,
    actor: UserProfile,
    salesOrderId: string,
    idempotencyKey: string
  ): Promise<{ db: AppDatabaseState; invoice: SalesInvoice; journal?: JournalEntry }> {
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { data, error } = await supabase.rpc('rpc_dispatch_and_invoice_order', {
        p_tenant_id: tenantId,
        p_sales_order_id: salesOrderId,
        p_idempotency_key: idempotencyKey,
      });
      if (error) throw new Error(error.message);
      const liveDb = await loadLiveTenantDatabase(tenantId);
      const invoice =
        liveDb.sales_invoices.find((i) => i.sales_order_id === salesOrderId || i.id === (data as { id?: string })?.id) ||
        liveDb.sales_invoices[0] ||
        (data as SalesInvoice);
      return { db: liveDb, invoice, journal: liveDb.journal_entries[0] };
    }

    const next = structuredClone(db);
    if (next.idempotency_keys.includes(idempotencyKey)) {
      throw new Error('Duplicate dispatch blocked by idempotency guard.');
    }

    const so = next.sales_orders.find((s) => s.id === salesOrderId);
    if (!so) throw new Error('Sales Order not found.');
    if (so.status === 'INVOICED' || so.status === 'CANCELLED') {
      throw new Error(`Sales Order ${so.order_no} is already ${so.status}.`);
    }

    const openPeriod = next.fiscal_periods.find((p) => p.status === 'OPEN');
    if (!openPeriod) throw new Error('No OPEN fiscal period available for journal posting.');

    let totalCogs = 0;
    for (const line of so.lines) {
      const bal = next.stock_balances.find((b) => b.item_id === line.item_id && b.warehouse_id === so.warehouse_id);
      if (!bal) throw new Error(`No stock balance record for ${line.sku}`);
      if (bal.on_hand_qty < line.qty) {
        throw new Error(`Negative stock blocked: ${line.sku} has ${bal.on_hand_qty} on-hand vs ${line.qty} required.`);
      }
      bal.on_hand_qty -= line.qty;
      bal.reserved_qty = Math.max(0, bal.reserved_qty - line.qty);
      bal.available_qty = bal.on_hand_qty - bal.reserved_qty;
      totalCogs += line.qty * bal.avg_unit_cost;

      next.stock_movements.unshift({
        id: generateId(),
        tenant_id: so.tenant_id,
        item_id: line.item_id,
        warehouse_id: so.warehouse_id,
        movement_type: 'SALES_DISPATCH',
        qty_delta: -line.qty,
        unit_cost: bal.avg_unit_cost,
        reference_type: 'SALES_ORDER',
        reference_no: so.order_no,
        created_by: actor.full_name,
        created_at: new Date().toISOString(),
      });

      const item = next.items.find((i) => i.id === line.item_id);
      const totalAvail = next.stock_balances
        .filter((b) => b.item_id === line.item_id)
        .reduce((sum, b) => sum + b.available_qty, 0);
      if (item && totalAvail < item.reorder_point) {
        appendDomainEvent(next, 'stock.below_reorder_point', item.sku);
      }
    }

    const shipmentNo = nextSeq('SHP', next.shipments.length);
    next.shipments.unshift({
      id: generateId(),
      tenant_id: so.tenant_id,
      shipment_no: shipmentNo,
      sales_order_id: so.id,
      order_no: so.order_no,
      customer_name: so.customer_name,
      warehouse_id: so.warehouse_id,
      carrier: 'BlueDart Surface Cargo',
      tracking_no: `BD-${Math.floor(100000 + Math.random() * 900000)}`,
      dispatched_at: new Date().toISOString(),
      status: 'DISPATCHED',
    });

    const pl = next.pick_lists.find((p) => p.sales_order_id === so.id);
    if (pl) pl.status = 'DISPATCHED';

    const invoiceNo = nextSeq('INV', next.sales_invoices.length);
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 30);

    const journalNo = nextSeq('JE', next.journal_entries.length);
    const totalDebit = so.grand_total + totalCogs;
    const journal: JournalEntry = {
      id: generateId(),
      tenant_id: so.tenant_id,
      journal_no: journalNo,
      entry_date: new Date().toISOString().slice(0, 10),
      period_id: openPeriod.id,
      reference_type: 'SALES_INVOICE',
      reference_no: invoiceNo,
      description: `Auto-posted O2C revenue, GST & COGS for ${invoiceNo} (${so.customer_name})`,
      status: 'POSTED',
      total_debit: totalDebit,
      total_credit: totalDebit,
      posted_by: actor.full_name,
      created_at: new Date().toISOString(),
      lines: [
        { id: generateId(), account_code: '1100', account_name: 'Accounts Receivable (Trade Debtors)', debit: so.grand_total, credit: 0, memo: invoiceNo },
        { id: generateId(), account_code: '4000', account_name: 'Trading Sales Revenue', debit: 0, credit: so.subtotal, memo: so.order_no },
        { id: generateId(), account_code: '2100', account_name: 'Output GST Payable', debit: 0, credit: so.tax_total, memo: 'GST Output' },
        { id: generateId(), account_code: '5000', account_name: 'Cost of Goods Sold (COGS)', debit: totalCogs, credit: 0, memo: 'Weighted Avg COGS' },
        { id: generateId(), account_code: '1200', account_name: 'Inventory Asset (Weighted Avg)', debit: 0, credit: totalCogs, memo: 'Stock deduction' },
      ],
    };

    const invoice: SalesInvoice = {
      id: generateId(),
      tenant_id: so.tenant_id,
      invoice_no: invoiceNo,
      sales_order_id: so.id,
      order_no: so.order_no,
      customer_id: so.customer_id,
      customer_name: so.customer_name,
      invoice_date: new Date().toISOString().slice(0, 10),
      due_date: dueDate.toISOString().slice(0, 10),
      status: 'POSTED',
      subtotal: so.subtotal,
      tax_total: so.tax_total,
      grand_total: so.grand_total,
      amount_paid: 0,
      balance_due: so.grand_total,
      lines: so.lines,
      journal_entry_id: journal.id,
    };

    so.status = 'INVOICED';
    next.sales_invoices.unshift(invoice);
    next.journal_entries.unshift(journal);

    const cust = next.customers.find((c) => c.id === so.customer_id);
    if (cust) cust.outstanding_ar += so.grand_total;
    const arAcc = next.chart_of_accounts.find((a) => a.code === '1100');
    const revAcc = next.chart_of_accounts.find((a) => a.code === '4000');
    const gstAcc = next.chart_of_accounts.find((a) => a.code === '2100');
    const cogsAcc = next.chart_of_accounts.find((a) => a.code === '5000');
    const invAcc = next.chart_of_accounts.find((a) => a.code === '1200');
    if (arAcc) arAcc.balance += so.grand_total;
    if (revAcc) revAcc.balance += so.subtotal;
    if (gstAcc) gstAcc.balance += so.tax_total;
    if (cogsAcc) cogsAcc.balance += totalCogs;
    if (invAcc) invAcc.balance = Math.max(0, invAcc.balance - totalCogs);

    next.idempotency_keys.push(idempotencyKey);
    appendDomainEvent(next, 'invoice.created', invoiceNo);
    appendAudit(next, actor, 'DISPATCH_AND_INVOICE', 'SALES_INVOICE', invoiceNo, `Dispatched ${so.order_no} (${shipmentNo}), generated ${invoiceNo}, posted balanced ${journalNo}.`);
    saveLocalDb(next);
    return { db: next, invoice, journal };
  },

  async rpcRecordCustomerReceipt(
    db: AppDatabaseState,
    actor: UserProfile,
    params: {
      invoiceId: string;
      amount: number;
      paymentMethod: 'NEFT' | 'RTGS' | 'UPI' | 'CHEQUE';
      referenceNo: string;
      idempotencyKey: string;
    }
  ): Promise<{ db: AppDatabaseState }> {
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { error } = await supabase.rpc('rpc_record_customer_receipt', {
        p_tenant_id: tenantId,
        p_invoice_id: params.invoiceId,
        p_amount: params.amount,
        p_payment_method: params.paymentMethod,
        p_reference_no: params.referenceNo,
        p_idempotency_key: params.idempotencyKey,
      });
      if (error) throw new Error(error.message);
      const liveDb = await loadLiveTenantDatabase(tenantId);
      return { db: liveDb };
    }

    const next = structuredClone(db);
    if (next.idempotency_keys.includes(params.idempotencyKey)) {
      throw new Error('Duplicate receipt blocked by idempotency guard.');
    }
    const inv = next.sales_invoices.find((i) => i.id === params.invoiceId);
    if (!inv) throw new Error('Invoice not found.');
    if (params.amount <= 0 || params.amount > inv.balance_due) {
      throw new Error(`Amount must be between ₹1 and balance due (₹${inv.balance_due}).`);
    }

    const openPeriod = next.fiscal_periods.find((p) => p.status === 'OPEN');
    if (!openPeriod) throw new Error('No OPEN fiscal period available.');

    const rcptNo = nextSeq('RCPT', next.receipts.length);
    const journalNo = nextSeq('JE', next.journal_entries.length);

    const journal: JournalEntry = {
      id: generateId(),
      tenant_id: inv.tenant_id,
      journal_no: journalNo,
      entry_date: new Date().toISOString().slice(0, 10),
      period_id: openPeriod.id,
      reference_type: 'CUSTOMER_RECEIPT',
      reference_no: rcptNo,
      description: `Customer receipt ${rcptNo} against ${inv.invoice_no} (${params.paymentMethod})`,
      status: 'POSTED',
      total_debit: params.amount,
      total_credit: params.amount,
      posted_by: actor.full_name,
      created_at: new Date().toISOString(),
      lines: [
        { id: generateId(), account_code: '1000', account_name: 'HDFC Current Account (Cash & Bank)', debit: params.amount, credit: 0, memo: params.referenceNo },
        { id: generateId(), account_code: '1100', account_name: 'Accounts Receivable (Trade Debtors)', debit: 0, credit: params.amount, memo: inv.invoice_no },
      ],
    };

    inv.amount_paid += params.amount;
    inv.balance_due = Math.max(0, inv.grand_total - inv.amount_paid);
    inv.status = inv.balance_due === 0 ? 'COMPLETED' : 'PARTIAL';

    next.receipts.unshift({
      id: generateId(),
      tenant_id: inv.tenant_id,
      receipt_no: rcptNo,
      invoice_id: inv.id,
      invoice_no: inv.invoice_no,
      customer_id: inv.customer_id,
      customer_name: inv.customer_name,
      receipt_date: new Date().toISOString().slice(0, 10),
      amount: params.amount,
      payment_method: params.paymentMethod,
      reference_no: params.referenceNo,
      journal_entry_id: journal.id,
      created_by: actor.full_name,
    });

    next.journal_entries.unshift(journal);
    const cust = next.customers.find((c) => c.id === inv.customer_id);
    if (cust) cust.outstanding_ar = Math.max(0, cust.outstanding_ar - params.amount);
    const bankAcc = next.chart_of_accounts.find((a) => a.code === '1000');
    const arAcc = next.chart_of_accounts.find((a) => a.code === '1100');
    if (bankAcc) bankAcc.balance += params.amount;
    if (arAcc) arAcc.balance = Math.max(0, arAcc.balance - params.amount);

    next.idempotency_keys.push(params.idempotencyKey);
    appendAudit(next, actor, 'RECORD_RECEIPT', 'RECEIPT', rcptNo, `Allocated ₹${params.amount} to ${inv.invoice_no}; posted ${journalNo}.`);
    saveLocalDb(next);
    return { db: next };
  },

  async rpcPostGoodsReceipt(
    db: AppDatabaseState,
    actor: UserProfile,
    grnId: string,
    idempotencyKey: string
  ): Promise<AppDatabaseState> {
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { error } = await supabase.rpc('rpc_post_goods_receipt', {
        p_tenant_id: tenantId,
        p_grn_id: grnId,
        p_idempotency_key: idempotencyKey,
      });
      if (error) throw new Error(error.message);
      return loadLiveTenantDatabase(tenantId);
    }

    const next = structuredClone(db);
    if (next.idempotency_keys.includes(idempotencyKey)) {
      throw new Error('Duplicate GRN posting blocked by idempotency guard.');
    }

    const grn = next.goods_receipts.find((g) => g.id === grnId);
    if (!grn) throw new Error('Goods Receipt not found.');
    if (grn.status === 'POSTED') throw new Error(`${grn.grn_no} is already POSTED.`);

    for (const line of grn.lines) {
      const bal = next.stock_balances.find((b) => b.item_id === line.item_id && b.warehouse_id === grn.warehouse_id);
      if (bal) {
        const oldVal = bal.on_hand_qty * bal.avg_unit_cost;
        const newVal = line.qty_accepted * line.unit_cost;
        const newQty = bal.on_hand_qty + line.qty_accepted;
        bal.avg_unit_cost = newQty > 0 ? Math.round((oldVal + newVal) / newQty) : line.unit_cost;
        bal.on_hand_qty = newQty;
        bal.available_qty = newQty - bal.reserved_qty;
      }

      next.stock_movements.unshift({
        id: generateId(),
        tenant_id: grn.tenant_id,
        item_id: line.item_id,
        warehouse_id: grn.warehouse_id,
        movement_type: 'PURCHASE_RECEIPT',
        qty_delta: line.qty_accepted,
        unit_cost: line.unit_cost,
        reference_type: 'GOODS_RECEIPT',
        reference_no: grn.grn_no,
        created_by: actor.full_name,
        created_at: new Date().toISOString(),
      });
    }

    grn.status = 'POSTED';
    grn.posted_by = actor.full_name;
    const po = next.purchase_orders.find((p) => p.id === grn.po_id);
    if (po) {
      po.lines.forEach((pl) => {
        const matched = grn.lines.find((gl) => gl.item_id === pl.item_id);
        if (matched) pl.qty_received += matched.qty_accepted;
      });
      const allReceived = po.lines.every((pl) => pl.qty_received >= pl.qty_ordered);
      po.status = allReceived ? 'RECEIVED' : 'PARTIAL_RECEIVED';
    }

    next.idempotency_keys.push(idempotencyKey);
    appendDomainEvent(next, 'goods_receipt.posted', grn.grn_no);
    appendAudit(next, actor, 'POST_GRN', 'GOODS_RECEIPT', grn.grn_no, `Posted ${grn.grn_no} for ${grn.po_no} & recalculated weighted-avg cost.`);
    saveLocalDb(next);
    return next;
  },

  async rpcSubmitApprovalDecision(
    db: AppDatabaseState,
    actor: UserProfile,
    taskId: string,
    decision: 'APPROVED' | 'REJECTED',
    comments: string
  ): Promise<AppDatabaseState> {
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const { error } = await supabase.rpc('rpc_submit_approval_decision', {
        p_tenant_id: tenantId,
        p_task_id: taskId,
        p_decision: decision,
        p_comments: comments,
      });
      if (error) throw new Error(error.message);
      return loadLiveTenantDatabase(tenantId);
    }

    const next = structuredClone(db);
    const task = next.approval_tasks.find((t) => t.id === taskId);
    if (!task) throw new Error('Approval task not found.');
    if (task.status !== 'PENDING') throw new Error(`Task is already ${task.status}.`);

    if (actor.id === task.initiator_id) {
      throw new Error(
        `Maker-Checker Segregation of Duties Violation: ${actor.full_name} initiated ${task.entity_no} and cannot self-approve it. Switch to Finance Approver or Owner/Admin.`
      );
    }

    task.status = decision;
    task.decided_by = actor.full_name;
    task.decided_at = new Date().toISOString();
    task.comments = comments;

    if (task.entity_type === 'PURCHASE_REQUISITION') {
      const pr = next.purchase_requisitions.find((p) => p.id === task.entity_id);
      if (pr) pr.status = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
    } else if (task.entity_type === 'QUOTATION') {
      const qt = next.quotations.find((q) => q.id === task.entity_id);
      if (qt) qt.status = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
    }

    appendDomainEvent(next, 'approval.completed', task.entity_no);
    appendAudit(next, actor, `APPROVAL_${decision}`, task.entity_type, task.entity_no, `${decision} by ${actor.full_name}: ${comments || 'No comments'}`);
    saveLocalDb(next);
    return next;
  },

  async rpcReviewAgentApproval(
    db: AppDatabaseState,
    actor: UserProfile,
    approvalId: string,
    decision: 'APPROVED' | 'REJECTED',
    notes: string
  ): Promise<{ db: AppDatabaseState; wf05Triggered: boolean }> {
    if (isLiveBackendConfigured && supabase) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      const item = db.agent_approvals.find((a) => a.id === approvalId);

      const { error } = await supabase.rpc('rpc_review_agent_approval', {
        p_tenant_id: tenantId,
        p_approval_id: approvalId,
        p_decision: decision,
        p_notes: notes,
      });
      if (error) throw new Error(error.message);

      let wf05Triggered = false;
      const actionType =
        (item as { proposed_action_type?: string } | undefined)?.proposed_action_type || item?.action_type;

      if (decision === 'APPROVED' && actionType === 'SEND_COLLECTION_REMINDER') {
        await n8nWebhookClient.callExecuteApprovedAgentWorkflow({
          tenant_id: tenantId,
          approval_id: approvalId,
        });
        wf05Triggered = true;
      }

      const liveDb = await loadLiveTenantDatabase(tenantId);
      return { db: liveDb, wf05Triggered };
    }

    const next = structuredClone(db);
    const proposal = next.agent_approvals.find((a) => a.id === approvalId);
    if (!proposal) throw new Error('Agent approval item not found.');
    if (proposal.status !== 'PENDING') throw new Error(`Proposal is already ${proposal.status}.`);

    proposal.status = decision;
    proposal.reviewed_by = actor.full_name;
    proposal.reviewed_at = new Date().toISOString();
    proposal.review_notes = notes;

    if (decision === 'APPROVED') {
      if (proposal.action_type === 'CREATE_DRAFT_PR') {
        const p = proposal.payload as { item_id: string; sku: string; item_name: string; qty: number; unit_cost: number };
        const prNo = nextSeq('PR', next.purchase_requisitions.length);
        const total = p.qty * p.unit_cost;
        const newPr: PurchaseRequisition = {
          id: generateId(),
          tenant_id: proposal.tenant_id,
          pr_no: prNo,
          requested_by: actor.id,
          requested_by_name: `${actor.full_name} (via Inventory Agent)`,
          department: 'Procurement',
          required_date: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
          reason: `AI Replenishment Proposal: ${proposal.title}`,
          status: 'DRAFT',
          estimated_total: total,
          source_agent_approval_id: proposal.id,
          created_at: new Date().toISOString(),
          lines: [
            {
              id: generateId(),
              item_id: p.item_id,
              sku: p.sku,
              item_name: p.item_name,
              qty: p.qty,
              estimated_unit_cost: p.unit_cost,
              line_total: total,
            },
          ],
        };
        next.purchase_requisitions.unshift(newPr);
        proposal.resulting_entity_no = prNo;
        appendAudit(next, actor, 'AGENT_APPROVED_PR_DRAFT', 'PURCHASE_REQUISITION', prNo, `Approved AI proposal -> created DRAFT ${prNo}`);
      } else if (proposal.action_type === 'SEND_COLLECTION_REMINDER') {
        const invNo = String(proposal.payload.invoice_no || 'INV-00002');
        proposal.resulting_entity_no = `WF05-${invNo}`;
        appendDomainEvent(next, 'collection.reminder_sent', invNo, 'WF05 Approved Agent Executor');
        appendAudit(next, actor, 'AGENT_APPROVED_WF05', 'SALES_INVOICE', invNo, `Triggered WF05 email reminder to ${String(proposal.payload.customer_email || 'customer')}`);
      }
    } else {
      appendAudit(next, actor, 'AGENT_REJECTED', 'AGENT_APPROVAL', proposal.id, `Rejected AI proposal: ${notes || 'Declined'}`);
    }

    saveLocalDb(next);
    return { db: next, wf05Triggered: false };
  },

  async uploadAndExtractDocument(
    db: AppDatabaseState,
    actor: UserProfile,
    params: {
      file?: File | null;
      fileName: string;
      docCategory: DocumentRecord['doc_type'];
      fileSizeBytes: number;
    }
  ): Promise<AppDatabaseState> {
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;

    if (isLiveBackendConfigured && supabase) {
      const fileToUpload =
        params.file ||
        new File([`Document upload placeholder for ${params.fileName}`], params.fileName, {
          type: 'application/pdf',
        });

      const storagePath = `${tenantId}/${params.docCategory}/${crypto.randomUUID()}-${fileToUpload.name}`;

      const { error: uploadErr } = await supabase.storage
        .from('gnanova-documents')
        .upload(storagePath, fileToUpload, {
          contentType: fileToUpload.type || 'application/octet-stream',
          upsert: false,
        });
      if (uploadErr) {
        throw new Error(`Storage upload failed: ${uploadErr.message}`);
      }

      const { data: insertedDoc, error: insertErr } = await supabase
        .from('documents')
        .insert({
          tenant_id: tenantId,
          doc_category: params.docCategory,
          file_name: fileToUpload.name,
          mime_type: fileToUpload.type || 'application/pdf',
          file_size_bytes: fileToUpload.size || params.fileSizeBytes,
          storage_path: storagePath,
          uploaded_by: actor.id,
        })
        .select('id')
        .single();

      if (insertErr || !insertedDoc?.id) {
        throw new Error(`Document metadata insert failed: ${insertErr?.message || 'Missing document ID'}`);
      }

      await n8nWebhookClient.callDocExtractWorkflow({
        tenant_id: tenantId,
        document_id: String(insertedDoc.id),
      });

      return loadLiveTenantDatabase(tenantId);
    }

    const next = structuredClone(db);
    const docId = generateId();
    next.documents.unshift({
      id: docId,
      tenant_id: tenantId,
      file_name: params.fileName,
      doc_type: params.docCategory,
      file_size_kb: Math.max(1, Math.round(params.fileSizeBytes / 1024)),
      storage_path: `${tenantId}/${params.docCategory}/${params.fileName}`,
      uploaded_by: actor.full_name,
      uploaded_at: new Date().toISOString(),
      extraction_status: params.docCategory === 'SUPPLIER_INVOICE' ? 'NEEDS_REVIEW' : 'VERIFIED',
    });

    if (params.docCategory === 'SUPPLIER_INVOICE') {
      next.extraction_jobs.unshift({
        id: generateId(),
        tenant_id: tenantId,
        document_id: docId,
        file_name: params.fileName,
        status: 'NEEDS_REVIEW',
        confidence_score: 0.96,
        validation_flags: [],
        created_at: new Date().toISOString(),
        extracted_fields: {
          vendor_name: 'Havells Regional Wholesale',
          invoice_no: `EXT-${Math.floor(1000 + Math.random() * 9000)}`,
          invoice_date: new Date().toISOString().slice(0, 10),
          po_no: 'PO-00001',
          grn_no: 'GRN-00002',
          subtotal: 85000,
          gst_amount: 15300,
          grand_total: 100300,
          line_items: [{ description: 'Industrial LED High-Bay 150W', qty: 25, unit_price: 3400, total: 85000 }],
        },
      });
    }
    saveLocalDb(next);
    return next;
  },

  async askBusinessAgent(
    db: AppDatabaseState,
    actor: UserProfile,
    agentCode: AgentCode,
    prompt: string
  ): Promise<{ db: AppDatabaseState; run: AgentRun & { summary?: string; requires_approval?: boolean } }> {
    const start = Date.now();
    const tenantId = db.activeTenantId || DEMO_TENANT_ID;

    if (isLiveBackendConfigured) {
      const payload = await n8nWebhookClient.callAgentWorkflow({
        tenant_id: tenantId,
        agent_code: agentCode,
        prompt,
      });

      const liveDb = await loadLiveTenantDatabase(tenantId);
      const resBody = payload.result || payload;
      const existingIdx = liveDb.agent_runs.findIndex((r) => r.id === payload.run_id);
      const existingRun = existingIdx >= 0 ? liveDb.agent_runs[existingIdx] : undefined;
      const rawProposal = resBody.proposed_action ?? existingRun?.proposed_action;
      const proposalObj =
        rawProposal && typeof rawProposal === 'object' ? (rawProposal as Record<string, unknown>) : null;
      const hasActionableProposal = Boolean(
        proposalObj &&
          proposalObj.requires_approval !== false &&
          (String(proposalObj.action_type ?? proposalObj.type ?? '').trim() ||
            String(proposalObj.summary ?? '').trim())
      );
      const requires_approval = Boolean(
        hasActionableProposal && (resBody.requires_approval ?? proposalObj?.requires_approval) !== false
      );
      const failed = payload.status === 'FAILED';
      const run: AgentRun = {
        id: payload.run_id || existingRun?.id || generateId(),
        tenant_id: tenantId,
        agent_code: agentCode,
        prompt,
        status: failed ? 'FAILED' : requires_approval ? 'AWAITING_APPROVAL' : 'COMPLETED',
        duration_ms: Date.now() - start,
        summary: resBody.summary || existingRun?.summary,
        requires_approval,
        verified_facts: resBody.verified_facts || resBody.facts || existingRun?.verified_facts || [],
        assumptions: resBody.assumptions || existingRun?.assumptions || [],
        recommendations: resBody.recommendations || existingRun?.recommendations || [],
        proposed_action: hasActionableProposal
          ? {
              action_type: String(proposalObj?.action_type ?? proposalObj?.type ?? 'PROPOSED_ACTION'),
              summary: String(proposalObj?.summary ?? ''),
              estimated_impact: Number(proposalObj?.estimated_impact ?? 0),
              requires_approval: true,
            }
          : undefined,
        triggered_by: actor.full_name,
        created_at: existingRun?.created_at || new Date().toISOString(),
      };

      if (existingIdx >= 0) {
        liveDb.agent_runs[existingIdx] = run;
      } else {
        liveDb.agent_runs.unshift(run);
      }
      return { db: liveDb, run };
    }

    const next = structuredClone(db);
    const lowStock = next.items.filter((item) => {
      const avail = next.stock_balances
        .filter((b) => b.item_id === item.id)
        .reduce((s, b) => s + b.available_qty, 0);
      return avail <= item.reorder_point;
    });
    const overdueInvs = next.sales_invoices.filter((i) => i.status === 'OVERDUE' || (i.balance_due > 0 && i.due_date < '2026-12-13'));
    const totalOverdue = overdueInvs.reduce((s, i) => s + i.balance_due, 0);
    const mismatchBills = next.supplier_invoices.filter((b) => b.match_status !== 'MATCHED');

    const run: AgentRun & { summary?: string; requires_approval?: boolean } = {
      id: generateId(),
      tenant_id: next.activeTenantId || DEMO_TENANT_ID,
      agent_code: agentCode,
      prompt,
      status: lowStock.length > 0 ? 'AWAITING_APPROVAL' : 'COMPLETED',
      duration_ms: 840,
      summary: `${lowStock.length} low-stock SKUs and ${overdueInvs.length} overdue invoices identified.`,
      requires_approval: lowStock.length > 0,
      verified_facts: [
        `${lowStock.length} SKUs are currently at or below reorder point (${lowStock.map((i) => i.sku).join(', ') || 'None'}).`,
        `${overdueInvs.length} customer invoices are overdue totaling ₹${totalOverdue.toLocaleString('en-IN')} (${overdueInvs.map((i) => i.invoice_no).join(', ') || 'None'}).`,
        `${mismatchBills.length} supplier bill has a 3-way match variance (${mismatchBills.map((b) => `${b.bill_no}: ₹${b.variance_amount.toLocaleString('en-IN')}`).join(', ') || 'None'}).`,
      ],
      assumptions: [
        'Lead times are based on preferred vendor SLAs (15–45 days payment terms, 4–6 days delivery).',
        'Overdue AR prioritizes accounts >7 days past due for WF05 reminder dispatch.',
      ],
      recommendations: [
        lowStock.length > 0
          ? `Approve replenishment PR draft for ${lowStock[0].sku} (${lowStock[0].name}) in Human Review Queue.`
          : 'Stock levels are healthy across both warehouses.',
        overdueInvs.length > 0
          ? `Dispatch polite payment reminder for ${overdueInvs[0].invoice_no} via WF05 after Finance Approver sign-off.`
          : 'No overdue AR reminders needed.',
      ],
      proposed_action:
        lowStock.length > 0
          ? {
              action_type: 'CREATE_DRAFT_PR',
              summary: `Queue Draft PR for ${lowStock[0].reorder_qty} x ${lowStock[0].sku} (${lowStock[0].name})`,
              estimated_impact: lowStock[0].reorder_qty * lowStock[0].standard_cost,
              requires_approval: true,
            }
          : undefined,
      triggered_by: actor.full_name,
      created_at: new Date().toISOString(),
    };

    next.agent_runs.unshift(run);
    appendAudit(next, actor, 'AI_AGENT_QUERY', 'AGENT_RUN', agentCode, `Queried ${agentCode}: "${prompt.slice(0, 60)}"`);
    saveLocalDb(next);
    return { db: next, run };
  },

  async submitDemoLead(
    db: AppDatabaseState,
    lead: { company_name: string; contact_name: string; email: string; phone: string; industry?: string; notes?: string }
  ): Promise<AppDatabaseState> {
    if (isLiveBackendConfigured) {
      const tenantId = db.activeTenantId || DEMO_TENANT_ID;
      await n8nWebhookClient.callDemoLeadWorkflow({
        company_name: lead.company_name,
        contact_name: lead.contact_name,
        email: lead.email,
        phone: lead.phone,
        industry: lead.industry || 'Trading & Distribution',
        notes: lead.notes,
      });
      const { buildDemoLead, persistDemoLeadToSupabase, rememberDemoLead } = await import('@/services/pendingDemoLeads');
      const row = buildDemoLead(lead, tenantId);
      rememberDemoLead(row);
      await persistDemoLeadToSupabase(row);
      const next = structuredClone(db);
      next.leads = [row, ...next.leads.filter((l) => l.email.toLowerCase() !== row.email.toLowerCase())];
      return next;
    }

    const next = structuredClone(db);
    next.leads.unshift({
      id: generateId(),
      tenant_id: next.activeTenantId || DEMO_TENANT_ID,
      company_name: lead.company_name,
      contact_name: lead.contact_name,
      email: lead.email,
      phone: lead.phone,
      source: 'WEBSITE_DEMO',
      stage: 'NEW',
      estimated_value: 250000,
      owner_id: 'usr-sales-01',
      owner_name: 'Priya Nair',
      next_action: lead.notes ? `Follow up: ${lead.notes.slice(0, 40)}` : 'Schedule product walkthrough',
      created_at: new Date().toISOString(),
    });
    saveLocalDb(next);
    return next;
  },
};
