import React, { useState } from 'react';
import { ArrowRight, Plus, Receipt, Truck, CheckCircle2 } from 'lucide-react';
import { EmptyState, GuardedButton, PageHeader, StatusBadge } from '@/components/common';
import { Button, Card, CardContent, Input, Modal, Select } from '@/components/ui';
import { formatDateIN, formatINR, generateId } from '@/lib/utils';
import { useApp } from '@/services/store';

export const SalesPage: React.FC<{ section: string }> = ({ section }) => {
  const {
    db,
    convertLeadToCustomer,
    createQuotation,
    submitQuotation,
    convertQuoteToOrder,
    dispatchAndInvoiceOrder,
    recordCustomerReceipt,
  } = useApp();

  const [search, setSearch] = useState('');
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [newQuoteCust, setNewQuoteCust] = useState(db.customers[0]?.id || '');
  const [newQuoteItem, setNewQuoteItem] = useState(db.items[0]?.id || '');
  const [newQuoteQty, setNewQuoteQty] = useState(10);
  const [newQuoteDisc, setNewQuoteDisc] = useState(0);

  const [convertWh, setConvertWh] = useState(db.warehouses[0]?.id || '');

  const effectiveCustId = db.customers.some((c) => c.id === newQuoteCust) ? newQuoteCust : db.customers[0]?.id || '';
  const effectiveItemId = db.items.some((i) => i.id === newQuoteItem) ? newQuoteItem : db.items[0]?.id || '';
  const effectiveWhId = db.warehouses.some((w) => w.id === convertWh) ? convertWh : db.warehouses[0]?.id || '';

  const [receiptModalInvId, setReceiptModalInvId] = useState<string | null>(null);
  const [receiptAmount, setReceiptAmount] = useState<number>(0);
  const [receiptMethod, setReceiptMethod] = useState<'NEFT' | 'RTGS' | 'UPI' | 'CHEQUE'>('NEFT');
  const [receiptRef, setReceiptRef] = useState('UTR261213001');

  if (section === 'leads') {
    const filtered = db.leads.filter((l) =>
      `${l.company_name} ${l.contact_name}`.toLowerCase().includes(search.toLowerCase())
    );
    return (
      <div className="space-y-4">
        <PageHeader
          title="CRM Leads"
          description="Book a Demo (WF06) leads land here — not on Quotations. Use Sync if a new demo was just submitted."
          actions={
            <Input
              placeholder="Search leads..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-56"
            />
          }
        />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3 text-right">Est. Value</th>
                  <th className="px-4 py-3">Next Action</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-xs text-muted">
                      No leads yet. Logout → Book a Demo, then open this page (Sales & CRM → Leads) and click Sync.
                    </td>
                  </tr>
                )}
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-hover">
                    <td className="px-4 py-3 font-semibold text-ink">{l.company_name}</td>
                    <td className="px-4 py-3 text-muted">{l.contact_name}<div className="text-[11px] text-muted">{l.email}</div></td>
                    <td className="px-4 py-3"><StatusBadge status={l.source} /></td>
                    <td className="px-4 py-3"><StatusBadge status={l.stage} /></td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">{formatINR(l.estimated_value)}</td>
                    <td className="px-4 py-3 text-muted">{l.next_action}</td>
                    <td className="px-4 py-3 text-right">
                      {l.stage !== 'CONVERTED' && l.stage !== 'LOST' ? (
                        <GuardedButton permission="sales:write" size="sm" variant="outline" onClick={() => convertLeadToCustomer(l.id)}>
                          Convert to Customer
                        </GuardedButton>
                      ) : (
                        <span className="text-[11px] text-muted font-mono">{l.stage}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'customers') {
    const filtered = db.customers.filter((c) =>
      `${c.name} ${c.code} ${c.city}`.toLowerCase().includes(search.toLowerCase())
    );
    return (
      <div className="space-y-4">
        <PageHeader
          title={`Customer Master (${db.customers.length})`}
          description="B2B buyers with GSTIN, credit limits, payment terms, and live AR balances"
          actions={
            <Input
              placeholder="Search customer or city..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-64"
            />
          }
        />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Customer Name</th>
                  <th className="px-4 py-3">GSTIN</th>
                  <th className="px-4 py-3">City / State</th>
                  <th className="px-4 py-3 text-right">Credit Limit</th>
                  <th className="px-4 py-3 text-right">Outstanding AR</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-hover">
                    <td className="px-4 py-3 font-mono text-muted">{c.code}</td>
                    <td className="px-4 py-3 font-semibold text-ink">{c.name}</td>
                    <td className="px-4 py-3 font-mono text-muted">{c.gstin}</td>
                    <td className="px-4 py-3 text-muted">{c.city}, {c.state}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(c.credit_limit)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-ink">{formatINR(c.outstanding_ar)}</td>
                    <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'quotations') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Sales Quotations"
          description="Create, submit for approval, and convert approved quotes to Sales Orders (rpc_convert_quote_to_order)"
          actions={
            <div className="flex items-center gap-2">
              <Select value={effectiveWhId} onChange={(e) => setConvertWh(e.target.value)} className="w-48 text-xs">
                {db.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} — {w.city}</option>
                ))}
              </Select>
              <GuardedButton permission="sales:write" variant="secondary" size="sm" onClick={() => setQuoteModalOpen(true)}>
                <Plus className="w-4 h-4" /> New Quotation
              </GuardedButton>
            </div>
          }
        />

        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Quote #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Subtotal</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.quotations.map((q) => (
                  <tr key={q.id} className="hover:bg-hover">
                    <td className="px-4 py-3 font-mono font-bold text-ink">{q.quote_no}</td>
                    <td className="px-4 py-3 font-medium text-ink">{q.customer_name}</td>
                    <td className="px-4 py-3 text-muted">{formatDateIN(q.quote_date)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(q.subtotal)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(q.tax_total)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">{formatINR(q.grand_total)}</td>
                    <td className="px-4 py-3"><StatusBadge status={q.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {q.status === 'DRAFT' && (
                        <GuardedButton permission="sales:write" size="sm" variant="outline" onClick={() => submitQuotation(q.id)}>
                          Submit
                        </GuardedButton>
                      )}
                      {q.status === 'APPROVED' && (
                        <GuardedButton
                          permission="sales:convert_order"
                          size="sm"
                          variant="secondary"
                          onClick={() => convertQuoteToOrder(q.id, effectiveWhId)}
                        >
                          Convert to Sales Order <ArrowRight className="w-3.5 h-3.5" />
                        </GuardedButton>
                      )}
                      {q.status === 'CONVERTED' && (
                        <span className="text-[11px] text-emerald-400 font-medium">Converted</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Modal open={quoteModalOpen} onClose={() => setQuoteModalOpen(false)} title="Create Sales Quotation">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const item = db.items.find((i) => i.id === effectiveItemId);
              if (!item) return;
              const lineTotal = newQuoteQty * item.selling_price * (1 - newQuoteDisc / 100);
              void (async () => {
                const ok = await createQuotation(effectiveCustId, [
                  {
                    id: generateId(),
                    item_id: item.id,
                    sku: item.sku,
                    item_name: item.name,
                    qty: newQuoteQty,
                    unit_price: item.selling_price,
                    discount_pct: newQuoteDisc,
                    gst_rate: item.gst_rate,
                    line_total: Math.round(lineTotal),
                  },
                ]);
                if (ok) setQuoteModalOpen(false);
              })();
            }}
          >
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Customer</label>
              <Select value={effectiveCustId} onChange={(e) => setNewQuoteCust(e.target.value)}>
                {db.customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.city})</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Item (SKU)</label>
              <Select value={effectiveItemId} onChange={(e) => setNewQuoteItem(e.target.value)}>
                {db.items.map((i) => (
                  <option key={i.id} value={i.id}>{i.sku} — {i.name} ({formatINR(i.selling_price)})</option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Quantity</label>
                <Input type="number" min={1} value={newQuoteQty} onChange={(e) => setNewQuoteQty(Number(e.target.value))} />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Discount %</label>
                <Input type="number" min={0} max={30} value={newQuoteDisc} onChange={(e) => setNewQuoteDisc(Number(e.target.value))} />
              </div>
            </div>
            <Button type="submit" variant="primary" className="w-full">Save Draft Quotation</Button>
          </form>
        </Modal>
      </div>
    );
  }

  if (section === 'orders') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Sales Orders"
          description="Dispatch & Post Invoice atomically deducts stock, creates a Shipment, and posts a 5-line COGS/AR Journal (rpc_dispatch_and_invoice_order)"
        />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Source Quote</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.sales_orders.map((so) => (
                  <tr key={so.id} className="hover:bg-hover">
                    <td className="px-4 py-3 font-mono font-bold text-ink">{so.order_no}</td>
                    <td className="px-4 py-3 font-mono text-muted">{so.quote_no || 'Direct'}</td>
                    <td className="px-4 py-3 font-medium text-ink">{so.customer_name}</td>
                    <td className="px-4 py-3 text-muted">{formatDateIN(so.order_date)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">{formatINR(so.grand_total)}</td>
                    <td className="px-4 py-3"><StatusBadge status={so.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {so.status === 'APPROVED' || so.status === 'PICKED' ? (
                        <GuardedButton
                          permission="delivery:dispatch"
                          size="sm"
                          variant="secondary"
                          onClick={() => dispatchAndInvoiceOrder(so.id)}
                        >
                          <Truck className="w-3.5 h-3.5" /> Dispatch & Post Invoice
                        </GuardedButton>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Invoiced
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'invoices') {
    const selectedInv = db.sales_invoices.find((i) => i.id === receiptModalInvId);
    return (
      <div className="space-y-4">
        <PageHeader
          title="Sales Invoices & Collections"
          description="Record customer payments (rpc_record_customer_receipt) to update AR balance & post Bank vs AR journal"
        />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.sales_invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-hover">
                    <td className="px-4 py-3 font-bold text-navy-900">{inv.invoice_no}</td>
                    <td className="px-4 py-3 font-medium text-ink">{inv.customer_name}</td>
                    <td className="px-4 py-3 text-muted">{formatDateIN(inv.due_date)}</td>
                    <td className="px-4 py-3 text-right">{formatINR(inv.grand_total)}</td>
                    <td className="px-4 py-3 text-right text-emerald-400">{formatINR(inv.amount_paid)}</td>
                    <td className="px-4 py-3 text-right font-bold">{formatINR(inv.balance_due)}</td>
                    <td className="px-4 py-3"><StatusBadge status={inv.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {inv.balance_due > 0 ? (
                        <GuardedButton
                          permission="finance:record_receipt"
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            setReceiptModalInvId(inv.id);
                            setReceiptAmount(inv.balance_due);
                          }}
                        >
                          <Receipt className="w-3.5 h-3.5" /> Record Receipt
                        </GuardedButton>
                      ) : (
                        <span className="text-[11px] text-emerald-400 font-semibold">Settled</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Modal
          open={Boolean(selectedInv)}
          onClose={() => setReceiptModalInvId(null)}
          title={`Record Customer Receipt — ${selectedInv?.invoice_no || ''}`}
          subtitle={selectedInv ? `${selectedInv.customer_name} • Balance Due: ${formatINR(selectedInv.balance_due)}` : ''}
        >
          {selectedInv && (
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                await recordCustomerReceipt(selectedInv.id, receiptAmount, receiptMethod, receiptRef);
                setReceiptModalInvId(null);
              }}
            >
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Amount (INR)</label>
                <Input
                  type="number"
                  min={1}
                  max={selectedInv.balance_due}
                  value={receiptAmount}
                  onChange={(e) => setReceiptAmount(Number(e.target.value))}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">Payment Method</label>
                  <Select value={receiptMethod} onChange={(e) => setReceiptMethod(e.target.value as 'NEFT' | 'RTGS' | 'UPI' | 'CHEQUE')}>
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="UPI">UPI</option>
                    <option value="CHEQUE">Cheque</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">UTR / Reference No *</label>
                  <Input value={receiptRef} onChange={(e) => setReceiptRef(e.target.value)} required />
                </div>
              </div>
              <Button type="submit" variant="secondary" className="w-full">
                Confirm Receipt & Post Journal
              </Button>
            </form>
          )}
        </Modal>
      </div>
    );
  }

  if (section === 'receipts') {
    return (
      <div className="space-y-4">
        <PageHeader title="Customer Receipts" description="Settled and partial receipts allocated to sales invoices" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Method & Ref</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-bold text-navy-900">{r.receipt_no}</td>
                    <td className="px-4 py-3 font-medium">{r.invoice_no}</td>
                    <td className="px-4 py-3">{r.customer_name}</td>
                    <td className="px-4 py-3 text-muted">{formatDateIN(r.receipt_date)}</td>
                    <td className="px-4 py-3 font-mono text-muted">{r.payment_method} • {r.reference_no}</td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-400">{formatINR(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  // returns
  return (
    <div className="space-y-4">
      <PageHeader title="Sales Returns" description="Customer credit notes and returned stock" />
      <Card>
        <CardContent className="p-0">
          {db.sales_returns.length === 0 ? (
            <EmptyState title="No sales returns" subtitle="Customer returns will appear here." />
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Return #</th>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Credit Note</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.sales_returns.map((sr) => (
                  <tr key={sr.id}>
                    <td className="px-4 py-3 font-bold">{sr.return_no}</td>
                    <td className="px-4 py-3">{sr.invoice_no}</td>
                    <td className="px-4 py-3">{sr.customer_name}</td>
                    <td className="px-4 py-3">{sr.item_name}</td>
                    <td className="px-4 py-3 text-right">{sr.qty}</td>
                    <td className="px-4 py-3 text-right font-semibold">{formatINR(sr.credit_amount)}</td>
                    <td className="px-4 py-3"><StatusBadge status={sr.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
