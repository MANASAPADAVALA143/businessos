import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FileText,
  Lock,
  Mail,
  MessageSquare,
  PackageCheck,
  Phone,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useWorkspaceMeta } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { formatINR } from '@/lib/utils';
import { KpiCard, LoadingSkeleton, PageHeader, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface RawQuotation {
  id: string;
  quotation_number: string;
  customer_id: string;
  branch_id: string;
  quote_date: string;
  valid_until?: string | null;
  subtotal_amount: number | string;
  discount_amount: number | string;
  discount_percent: number | string;
  tax_amount: number | string;
  total_amount: number | string;
  approval_required: boolean;
  status: string;
  notes?: string | null;
}

interface RawSalesOrder {
  id: string;
  order_number: string;
  customer_id: string;
  branch_id: string;
  warehouse_id?: string | null;
  order_date: string;
  promised_delivery_date?: string | null;
  total_amount: number | string;
  status: string;
}

interface RawFollowUp {
  id: string;
  entity_type: string;
  entity_id: string;
  title: string;
  channel: 'call' | 'email' | 'whatsapp' | 'meeting' | 'task';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  draft_message?: string | null;
  due_at: string;
  completed_at?: string | null;
  status: string;
}

interface MasterCustomer {
  id: string;
  name: string;
  customer_code?: string;
}

interface MasterProduct {
  id: string;
  sku: string;
  name: string;
  base_uom_id?: string;
  selling_price?: number | string;
}

interface RawLead {
  id: string;
  company_name?: string;
  contact_name: string;
}

interface QuoteLineDraft {
  product_id: string;
  quantity: string;
  unit_price: string;
  discount_pct: string;
  tax_pct: string;
}

export function QuotationsFullPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const { data: meta } = useWorkspaceMeta();
  const qc = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [quoteNo, setQuoteNo] = useState(`QT-${Date.now().toString().slice(-5)}`);
  const [customerId, setCustomerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [validUntil, setValidUntil] = useState(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<QuoteLineDraft[]>([
    { product_id: '', quantity: '10', unit_price: '0', discount_pct: '0', tax_pct: '18' },
  ]);

  const quotesQ = useQuery({
    queryKey: ['sales-quotations-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RawQuotation[] }>('/api/v1/sales/quotations', { tenantId: activeTenantId ?? undefined }),
  });

  const customersQ = useQuery({
    queryKey: ['master-customers-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: MasterCustomer[] }>('/api/v1/master/customers', { tenantId: activeTenantId ?? undefined }),
  });

  const productsQ = useQuery({
    queryKey: ['master-products-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: MasterProduct[] }>('/api/v1/master/products', { tenantId: activeTenantId ?? undefined }),
  });

  const customers = customersQ.data?.items ?? [];
  const products = productsQ.data?.items ?? [];
  const branches = meta?.branches ?? [];
  const uoms = meta?.uoms ?? [];
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const prodMap = new Map(products.map((p) => [p.id, p]));

  const computeTotals = () => {
    let subtotal = 0;
    let discount = 0;
    let tax = 0;
    let maxDisc = 0;
    for (const l of lines) {
      const qty = Number(l.quantity) || 0;
      const price = Number(l.unit_price) || 0;
      const discPct = Math.min(100, Math.max(0, Number(l.discount_pct) || 0));
      const taxPct = Math.max(0, Number(l.tax_pct) || 0);
      const gross = qty * price;
      const disc = (gross * discPct) / 100;
      const taxable = gross - disc;
      subtotal += gross;
      discount += disc;
      tax += (taxable * taxPct) / 100;
      if (discPct > maxDisc) maxDisc = discPct;
    }
    return { subtotal, discount, tax, total: subtotal - discount + tax, maxDisc };
  };

  const [discountThresholdPct, setDiscountThresholdPct] = useState(10);
  const [previewQuote, setPreviewQuote] = useState<RawQuotation | null>(null);
  const totals = computeTotals();
  const needsApproval = totals.maxDisc > discountThresholdPct;

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['sales-quotations-live', activeTenantId] });
    qc.invalidateQueries({ queryKey: ['sales-orders-live', activeTenantId] });
    qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
  };

  const createMut = useMutation({
    mutationFn: () => {
      const effBranch = branchId || branches[0]?.id;
      const effCustomer = customerId || customers[0]?.id;
      if (!effBranch || !effCustomer) {
        throw new Error('Select a branch and customer first.');
      }
      const fallbackUom = uoms[0]?.id;
      const items = lines.map((l) => {
        const prod = prodMap.get(l.product_id || products[0]?.id || '');
        const qty = Number(l.quantity) || 0;
        const unitPrice = Number(l.unit_price) || 0;
        const discPct = Math.min(100, Math.max(0, Number(l.discount_pct) || 0));
        const taxPct = Math.max(0, Number(l.tax_pct) || 0);
        const gross = qty * unitPrice;
        const taxable = gross - (gross * discPct) / 100;
        const taxAmt = Number(((taxable * taxPct) / 100).toFixed(2));
        return {
          product_id: prod?.id || null,
          description: prod ? `${prod.sku} — ${prod.name}` : 'Quoted item',
          uom_id: prod?.base_uom_id || fallbackUom,
          quantity: qty,
          unit_price: unitPrice,
          discount_pct: discPct,
          tax_amount: taxAmt,
        };
      });
      if (!items.every((it) => it.uom_id && it.quantity > 0)) {
        throw new Error('Each line needs a valid quantity and Unit of Measure.');
      }
      return apiRequest('/api/v1/sales/quotations', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        headers: { 'Idempotency-Key': `qt-create-${effCustomer}-${quoteNo.trim().toUpperCase()}` },
        body: JSON.stringify({
          branch_id: effBranch,
          customer_id: effCustomer,
          quotation_number: quoteNo.trim().toUpperCase(),
          valid_until: validUntil || null,
          discount_threshold_pct: discountThresholdPct,
          items,
          notes: notes.trim() || null,
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      pushToast(
        'Quotation created',
        needsApproval ? `Saved as Draft. Discount >${discountThresholdPct}% will require Maker-Checker approval.` : 'Saved as Draft.',
        'success',
      );
      setCreateOpen(false);
      setQuoteNo(`QT-${Date.now().toString().slice(-5)}`);
      setNotes('');
    },
    onError: (err: Error) => pushToast('Create failed', err.message, 'error'),
  });

  const actionMut = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'submit' | 'approve' | 'convert-to-order' }) =>
      apiRequest(`/api/v1/sales/quotations/${id}/${action}`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        headers: { 'Idempotency-Key': `qt-${action}-${id}` },
      }),
    onSuccess: (_data, vars) => {
      invalidateAll();
      const labels = {
        submit: 'Quotation submitted',
        approve: 'Quotation approved',
        'convert-to-order': 'Converted to Sales Order',
      };
      pushToast(labels[vars.action], 'Workflow state updated.', 'success');
    },
    onError: (err: Error) => pushToast('Action blocked', err.message, 'error'),
  });

  const handleOpenCreate = () => {
    const firstProd = products[0];
    setQuoteNo(`QT-${Date.now().toString().slice(-5)}`);
    setCustomerId(customers[0]?.id ?? '');
    setBranchId(branches[0]?.id ?? '');
    setLines([
      {
        product_id: firstProd?.id ?? '',
        quantity: '10',
        unit_price: String(firstProd?.selling_price ?? 0),
        discount_pct: '0',
        tax_pct: '18',
      },
    ]);
    setCreateOpen(true);
  };

  if (quotesQ.isLoading || customersQ.isLoading || productsQ.isLoading) return <LoadingSkeleton />;
  if (quotesQ.isError || customersQ.isError || productsQ.isError) return <QueryError message="Unable to load quotations." onRetry={() => { void quotesQ.refetch(); void customersQ.refetch(); void productsQ.refetch(); }} />;
  const quotes = quotesQ.data?.items ?? [];
  const pendingApprovalCount = quotes.filter((q) => q.status === 'submitted').length;
  const approvedCount = quotes.filter((q) => q.status === 'approved' || q.status === 'accepted').length;
  const totalValue = quotes.reduce((s, q) => s + Number(q.total_amount || 0), 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quotations & Discount Approvals"
        description="Draft quotes, trigger Maker-Checker approval for discounts above 10%, and convert approved quotes to sales orders."
        actions={
          <Button onClick={handleOpenCreate} disabled={customers.length === 0 || branches.length === 0}>
            <Plus className="h-3.5 w-3.5" /> New Quotation
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Total Quotations" value={String(quotes.length)} sublabel="Open and closed quotes" to="/sales/quotations" />
        <KpiCard label="Total Value" value={formatINR(totalValue)} sublabel="Gross quoted incl. tax" to="/sales/quotations" />
        <KpiCard
          label="Pending Approval"
          value={String(pendingApprovalCount)}
          sublabel="Discounts >10%"
          trend={pendingApprovalCount > 0 ? 'Action' : 'Clear'}
          trendPositive={pendingApprovalCount === 0}
          to="/approvals"
        />
        <KpiCard label="Approved / Accepted" value={String(approvedCount)} sublabel="Ready for Sales Order" to="/sales/orders" />
      </div>

      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Quote #</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Valid Until</TableHead>
              <TableHead className="text-right">Discount</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {quotes.map((q) => {
              const cust = custMap.get(q.customer_id);
              const discPct = Number(q.discount_percent || 0);
              return (
                <TableRow key={q.id}>
                  <TableCell className="font-mono-num font-medium">{q.quotation_number}</TableCell>
                  <TableCell>{cust?.name ?? q.customer_id.slice(0, 8)}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{q.quote_date?.slice(0, 10) || '—'}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{q.valid_until?.slice(0, 10) || '—'}</TableCell>
                  <TableCell className="text-right font-mono-num">
                    <span className={discPct > 10 ? 'font-semibold text-amber-600' : 'text-ink-muted'}>
                      {discPct}%
                    </span>
                    {q.approval_required && <span className="ml-1 text-[10px] text-amber-600">★</span>}
                  </TableCell>
                  <TableCell className="text-right font-mono-num font-semibold">{formatINR(Number(q.total_amount || 0))}</TableCell>
                  <TableCell><StatusBadge status={q.status.toUpperCase()} /></TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setPreviewQuote(q)}>
                        Preview
                      </Button>
                      {(q.status === 'draft' || q.status === 'returned') && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={actionMut.isPending}
                          onClick={() => actionMut.mutate({ id: q.id, action: 'submit' })}
                        >
                          <Send className="h-3 w-3" /> Submit
                        </Button>
                      )}
                      {q.status === 'submitted' && (
                        <Button
                          size="sm"
                          disabled={actionMut.isPending}
                          onClick={() => actionMut.mutate({ id: q.id, action: 'approve' })}
                        >
                          <CheckCircle2 className="h-3 w-3" /> Approve
                        </Button>
                      )}
                      {(q.status === 'approved' || q.status === 'accepted') && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={actionMut.isPending}
                          onClick={() => actionMut.mutate({ id: q.id, action: 'convert-to-order' })}
                        >
                          <ArrowRight className="h-3 w-3" /> Convert to SO
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {quotes.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-ink-muted">
                  No quotations yet. Click <strong>New Quotation</strong> to create your first draft.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Quotation">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Quotation Number *</label>
              <Input required value={quoteNo} onChange={(e) => setQuoteNo(e.target.value)} className="font-mono-num" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Valid Until</label>
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Customer *</label>
              <Select className="w-full" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Branch *</label>
              <Select className="w-full" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border-subtle bg-surface-subtle p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink-primary">Line Items</span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      product_id: products[0]?.id ?? '',
                      quantity: '1',
                      unit_price: String(products[0]?.selling_price ?? 0),
                      discount_pct: '0',
                      tax_pct: '18',
                    },
                  ])
                }
              >
                <Plus className="h-3 w-3" /> Add Line
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 items-end gap-2">
                <div className="col-span-5">
                  <label className="mb-0.5 block text-[10.5px] text-ink-muted">Product</label>
                  <Select
                    className="w-full"
                    value={line.product_id}
                    onChange={(e) => {
                      const prod = prodMap.get(e.target.value);
                      setLines((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, product_id: e.target.value, unit_price: String(prod?.selling_price ?? row.unit_price) }
                            : row,
                        ),
                      );
                    }}
                  >
                    {products.map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}
                  </Select>
                </div>
                <div className="col-span-2">
                  <label className="mb-0.5 block text-[10.5px] text-ink-muted">Qty</label>
                  <Input
                    type="number"
                    min="0.01"
                    step="any"
                    className="font-mono-num"
                    value={line.quantity}
                    onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))}
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-0.5 block text-[10.5px] text-ink-muted">Price</label>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    className="font-mono-num"
                    value={line.unit_price}
                    onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unit_price: e.target.value } : r)))}
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-0.5 block text-[10.5px] text-ink-muted">Disc %</label>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    className="font-mono-num"
                    value={line.discount_pct}
                    onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, discount_pct: e.target.value } : r)))}
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove line"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-ink-muted" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-[12px]">
            <label className="font-medium text-ink-secondary">Approval Discount Threshold (%)</label>
            <Input
              type="number"
              min="0"
              max="100"
              step="1"
              className="h-7 w-20 text-right font-mono-num"
              value={discountThresholdPct}
              onChange={(e) => setDiscountThresholdPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
            />
          </div>

          {needsApproval && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[12px] text-amber-800 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Max discount is <strong>{totals.maxDisc}%</strong> (&gt;{discountThresholdPct}% threshold). Submitting this quotation will route it to Maker-Checker approval (a different authorized user must approve).
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Notes</label>
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Terms or delivery notes..." />
            </div>
            <div className="space-y-1 rounded-lg border border-border-subtle bg-surface-subtle p-2.5 text-[12px]">
              <div className="flex justify-between text-ink-muted"><span>Subtotal</span><span className="font-mono-num">{formatINR(totals.subtotal)}</span></div>
              <div className="flex justify-between text-ink-muted"><span>Discount</span><span className="font-mono-num">-{formatINR(totals.discount)}</span></div>
              <div className="flex justify-between text-ink-muted"><span>Tax (GST 18%)</span><span className="font-mono-num">{formatINR(totals.tax)}</span></div>
              <div className="flex justify-between border-t border-border-subtle pt-1 font-semibold text-ink-primary">
                <span>Grand Total</span><span className="font-mono-num">{formatINR(totals.total)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending}>{createMut.isPending ? 'Saving...' : 'Create Quotation'}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(previewQuote)}
        onClose={() => setPreviewQuote(null)}
        title={`Quotation Preview · ${previewQuote?.quotation_number ?? ''}`}
      >
        {previewQuote && (
          <div className="space-y-4 text-[12.5px]">
            <div className="rounded-lg border border-border-subtle bg-surface p-4 space-y-3">
              <div className="flex items-start justify-between border-b border-border-subtle pb-3">
                <div>
                  <div className="text-[15px] font-bold text-ink-primary">{previewQuote.quotation_number}</div>
                  <div className="text-[11.5px] text-ink-muted">Customer: {custMap.get(previewQuote.customer_id)?.name ?? previewQuote.customer_id.slice(0, 8)}</div>
                </div>
                <StatusBadge status={previewQuote.status.toUpperCase()} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-[12px]">
                <div><span className="block text-[10.5px] text-ink-muted">Quote Date</span><span className="font-mono-num">{previewQuote.quote_date?.slice(0, 10) || '—'}</span></div>
                <div><span className="block text-[10.5px] text-ink-muted">Valid Until</span><span className="font-mono-num">{previewQuote.valid_until?.slice(0, 10) || '—'}</span></div>
                <div><span className="block text-[10.5px] text-ink-muted">Max Discount</span><span className="font-mono-num">{Number(previewQuote.discount_percent || 0)}%</span></div>
              </div>
              <div className="border-t border-border-subtle pt-2.5 space-y-1 text-[12px]">
                <div className="flex justify-between font-semibold text-ink-primary text-[13.5px]">
                  <span>Total Amount</span>
                  <span className="font-mono-num">{formatINR(Number(previewQuote.total_amount || 0))}</span>
                </div>
                <div className="text-[11px] text-ink-muted">
                  Terms &amp; Conditions: Prices valid until expiry date. Taxes applicable as per GST schedule. Standard payment terms apply.
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPreviewQuote(null)}>Close</Button>
              <Button onClick={() => window.print()}>Print / Save PDF</Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

export function SalesOrdersFullPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const { data: meta } = useWorkspaceMeta();
  const qc = useQueryClient();
  const [selectedWhId, setSelectedWhId] = useState('');

  const ordersQ = useQuery({
    queryKey: ['sales-orders-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RawSalesOrder[] }>('/api/v1/sales/orders', { tenantId: activeTenantId ?? undefined }),
  });

  const customersQ = useQuery({
    queryKey: ['master-customers-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: MasterCustomer[] }>('/api/v1/master/customers', { tenantId: activeTenantId ?? undefined }),
  });

  const warehouses = meta?.warehouses ?? [];
  const defaultWhId = selectedWhId || warehouses[0]?.id || '';
  const custMap = new Map((customersQ.data?.items ?? []).map((c) => [c.id, c]));

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['sales-orders-live', activeTenantId] });
    qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
  };

  const reserveMut = useMutation({
    mutationFn: (order: RawSalesOrder) =>
      apiRequest(`/api/v1/sales/orders/${order.id}/reserve`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ warehouse_id: order.warehouse_id || defaultWhId }),
      }),
    onSuccess: () => {
      invalidate();
      pushToast('Stock reserved', 'Inventory reservation lock applied.', 'success');
    },
    onError: (err: Error) => pushToast('Reservation failed', err.message, 'error'),
  });

  const pickListMut = useMutation({
    mutationFn: (order: RawSalesOrder) =>
      apiRequest('/api/v1/operations/pick-lists', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          sales_order_id: order.id,
          warehouse_id: order.warehouse_id || defaultWhId,
          pick_number: `PK-${order.order_number}-${Date.now().toString().slice(-4)}`,
        }),
      }),
    onSuccess: () => {
      invalidate();
      pushToast('Pick list created', 'Open Operations → Pick Lists to complete picking.', 'success');
    },
    onError: (err: Error) => pushToast('Pick list failed', err.message, 'error'),
  });

  const invoiceMut = useMutation({
    mutationFn: (orderId: string) =>
      apiRequest(`/api/v1/sales/orders/${orderId}/generate-invoice`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
      }),
    onSuccess: () => {
      invalidate();
      pushToast('Invoice generated', 'Posted invoice created from dispatched quantities.', 'success');
    },
    onError: (err: Error) => pushToast('Invoice blocked', err.message, 'error'),
  });

  const cancelMut = useMutation({
    mutationFn: (orderId: string) =>
      apiRequest(`/api/v1/sales/orders/${orderId}/cancel`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
      }),
    onSuccess: () => {
      invalidate();
      pushToast('Order cancelled', 'Sales order cancelled and stock reservations released.', 'warning');
    },
    onError: (err: Error) => pushToast('Cancel failed', err.message, 'error'),
  });

  if (ordersQ.isLoading || customersQ.isLoading) return <LoadingSkeleton />;
  if (ordersQ.isError || customersQ.isError) return <QueryError message="Unable to load sales orders." onRetry={() => { void ordersQ.refetch(); void customersQ.refetch(); }} />;
  const orders = ordersQ.data?.items ?? [];
  const totalValue = orders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const confirmedCount = orders.filter((o) => o.status === 'confirmed' || o.status === 'partially_fulfilled').length;
  const fulfilledCount = orders.filter((o) => o.status === 'fulfilled' || o.status === 'invoiced' || o.status === 'closed').length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Orders & Fulfilment Actions"
        description="Reserve warehouse stock, create pick lists, and generate invoices directly from eligible dispatched quantities."
        actions={
          warehouses.length > 0 ? (
            <div className="flex items-center gap-2 text-[12px]">
              <span className="text-ink-muted">Default Warehouse:</span>
              <Select value={defaultWhId} onChange={(e) => setSelectedWhId(e.target.value)}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </Select>
            </div>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Total Orders" value={String(orders.length)} sublabel="Confirmed and in-progress orders" to="/sales/orders" />
        <KpiCard label="Order Value" value={formatINR(totalValue)} sublabel="Cumulative gross value" to="/sales/orders" />
        <KpiCard label="Open / In Fulfilment" value={String(confirmedCount)} sublabel="Confirmed or partial" to="/operations/dispatch" />
        <KpiCard label="Fulfilled / Invoiced" value={String(fulfilledCount)} sublabel="Completed shipments" to="/sales/invoices" />
      </div>

      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Order #</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Order Date</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {orders.map((o) => {
              const canReserve = ['draft', 'confirmed', 'partially_fulfilled'].includes(o.status);
              const canPick = ['confirmed', 'partially_fulfilled'].includes(o.status);
              const canInvoice = ['partially_fulfilled', 'fulfilled'].includes(o.status);
              const hasWh = Boolean(o.warehouse_id || defaultWhId);
              return (
                <TableRow key={o.id}>
                  <TableCell className="font-mono-num font-medium">{o.order_number}</TableCell>
                  <TableCell>{custMap.get(o.customer_id)?.name ?? o.customer_id.slice(0, 8)}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{o.order_date?.slice(0, 10) || '—'}</TableCell>
                  <TableCell className="text-right font-mono-num font-semibold">{formatINR(Number(o.total_amount || 0))}</TableCell>
                  <TableCell><StatusBadge status={o.status.toUpperCase()} /></TableCell>
                  <TableCell>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {canReserve && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!hasWh || reserveMut.isPending}
                          onClick={() => reserveMut.mutate(o)}
                        >
                          <PackageCheck className="h-3 w-3" /> Reserve Stock
                        </Button>
                      )}
                      {canPick && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!hasWh || pickListMut.isPending}
                          onClick={() => pickListMut.mutate(o)}
                        >
                          <ClipboardList className="h-3 w-3" /> Pick List
                        </Button>
                      )}
                      {canInvoice && (
                        <Button
                          size="sm"
                          disabled={invoiceMut.isPending}
                          onClick={() => invoiceMut.mutate(o.id)}
                        >
                          <FileText className="h-3 w-3" /> Generate Invoice
                        </Button>
                      )}
                      {['draft', 'confirmed', 'partially_fulfilled'].includes(o.status) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={cancelMut.isPending}
                          onClick={() => cancelMut.mutate(o.id)}
                        >
                          <Trash2 className="h-3 w-3 text-red-500" /> Cancel
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {orders.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-ink-muted">
                  No sales orders yet. Convert an approved quotation to create one.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function FollowUpsFullPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [entityType, setEntityType] = useState<'lead' | 'customer'>('lead');
  const [entityId, setEntityId] = useState('');
  const [title, setTitle] = useState('');
  const [channel, setChannel] = useState<'email' | 'whatsapp' | 'call' | 'meeting' | 'task'>('email');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [dueAt, setDueAt] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  const [draftMessage, setDraftMessage] = useState('');

  const listQ = useQuery({
    queryKey: ['sales-follow-ups-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RawFollowUp[] }>('/api/v1/sales/follow-ups', { tenantId: activeTenantId ?? undefined }),
  });

  const leadsQ = useQuery({
    queryKey: ['sales-leads-mini', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RawLead[] }>('/api/v1/sales/leads', { tenantId: activeTenantId ?? undefined }),
  });

  const customersQ = useQuery({
    queryKey: ['master-customers-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: MasterCustomer[] }>('/api/v1/master/customers', { tenantId: activeTenantId ?? undefined }),
  });

  const leads = leadsQ.data?.items ?? [];
  const customers = customersQ.data?.items ?? [];

  const createMut = useMutation({
    mutationFn: () => {
      const targetId = entityId || (entityType === 'lead' ? leads[0]?.id : customers[0]?.id);
      if (!targetId) throw new Error(`No ${entityType} available to attach follow-up.`);
      return apiRequest('/api/v1/sales/follow-ups', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        headers: { 'Idempotency-Key': `follow-up-${targetId}-${title.trim()}-${dueAt}` },
        body: JSON.stringify({
          entity_type: entityType,
          entity_id: targetId,
          title: title.trim(),
          channel,
          priority,
          due_at: new Date(dueAt).toISOString(),
          draft_message: draftMessage.trim() || null,
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-follow-ups-live', activeTenantId] });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Follow-up saved', 'Draft stored safely — NOT sent externally.', 'success');
      setCreateOpen(false);
      setTitle('');
      setDraftMessage('');
    },
    onError: (err: Error) => pushToast('Save failed', err.message, 'error'),
  });

  const completeMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/sales/follow-ups/${id}/complete`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-follow-ups-live', activeTenantId] });
      pushToast('Completed', 'Follow-up marked complete.', 'success');
    },
    onError: (err: Error) => pushToast('Complete failed', err.message, 'error'),
  });

  if (listQ.isLoading || leadsQ.isLoading || customersQ.isLoading) return <LoadingSkeleton />;
  if (listQ.isError || leadsQ.isError || customersQ.isError) return <QueryError message="Unable to load follow-ups." onRetry={() => { void listQ.refetch(); void leadsQ.refetch(); void customersQ.refetch(); }} />;
  const items = listQ.data?.items ?? [];
  const pendingCount = items.filter((f) => f.status === 'pending').length;
  const completedCount = items.filter((f) => f.status === 'completed').length;
  const overdueCount = items.filter((f) => f.status === 'pending' && new Date(f.due_at).getTime() < Date.now()).length;

  const channelIcon = (ch: string) => {
    if (ch === 'email') return <Mail className="h-3.5 w-3.5 text-teal-600" />;
    if (ch === 'whatsapp') return <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />;
    return <Phone className="h-3.5 w-3.5 text-slate-500" />;
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Follow-Ups & Message Drafts"
        description="Schedule calls, emails, and WhatsApp follow-ups. All composed messages remain Draft Only — never auto-sent externally."
        actions={
          <Button
            onClick={() => {
              setEntityId(leads[0]?.id ?? customers[0]?.id ?? '');
              setCreateOpen(true);
            }}
            disabled={leads.length === 0 && customers.length === 0}
          >
            <Plus className="h-3.5 w-3.5" /> New Follow-Up / Draft
          </Button>
        }
      />

      <Card className="border-amber-500/30 bg-amber-500/5">
        <CardContent className="flex items-center gap-2.5 py-2.5 text-[12px] text-amber-800 dark:text-amber-200">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            <strong>Draft Only — Not Sent:</strong> Email and WhatsApp connectors run in draft/simulated mode. Human review is required before sending through any external tool.
          </span>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Total Follow-Ups" value={String(items.length)} sublabel="Sales reminder queue" to="/sales/follow-ups" />
        <KpiCard label="Pending" value={String(pendingCount)} sublabel="Open reminders" to="/sales/follow-ups" />
        <KpiCard label="Overdue" value={String(overdueCount)} sublabel="Past due date" trend={overdueCount > 0 ? 'Overdue' : 'On Track'} trendPositive={overdueCount === 0} to="/sales/follow-ups" />
        <KpiCard label="Completed" value={String(completedCount)} sublabel="Closed activities" to="/sales/follow-ups" />
      </div>

      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Title &amp; Draft</TableHead>
              <TableHead>Entity</TableHead>
              <TableHead>Channel</TableHead>
              <TableHead>Priority</TableHead>
              <TableHead>Due</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {items.map((f) => {
              const isOverdue = f.status === 'pending' && new Date(f.due_at).getTime() < Date.now();
              return (
                <TableRow key={f.id}>
                  <TableCell className="max-w-sm">
                    <div className="font-medium text-ink-primary">{f.title}</div>
                    {f.draft_message && (
                      <div className="mt-1 line-clamp-2 rounded border border-border-subtle bg-surface-subtle px-2 py-1 text-[11px] text-ink-secondary">
                        <span className="mr-1.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9.5px] font-semibold uppercase text-amber-700">
                          Draft Only — Not Sent
                        </span>
                        {f.draft_message}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="font-mono-num text-[11px] uppercase text-ink-muted">{f.entity_type}</TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 capitalize">{channelIcon(f.channel)} {f.channel}</span>
                  </TableCell>
                  <TableCell><StatusBadge status={f.priority.toUpperCase()} /></TableCell>
                  <TableCell className={`font-mono-num text-[11.5px] ${isOverdue ? 'font-semibold text-red-600' : 'text-ink-muted'}`}>
                    {new Date(f.due_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                  </TableCell>
                  <TableCell><StatusBadge status={isOverdue ? 'OVERDUE' : f.status.toUpperCase()} /></TableCell>
                  <TableCell className="text-right">
                    {f.status === 'pending' && (
                      <Button size="sm" variant="secondary" disabled={completeMut.isPending} onClick={() => completeMut.mutate(f.id)}>
                        <CheckCircle2 className="h-3 w-3" /> Complete
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {items.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-ink-muted">
                  No follow-ups scheduled yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="New Follow-Up / Draft Composer">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Title *</label>
            <Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Send revised Q4 pricing deck" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Record Type</label>
              <Select
                className="w-full"
                value={entityType}
                onChange={(e) => {
                  const next = e.target.value as 'lead' | 'customer';
                  setEntityType(next);
                  setEntityId(next === 'lead' ? (leads[0]?.id ?? '') : (customers[0]?.id ?? ''));
                }}
              >
                <option value="lead">Lead</option>
                <option value="customer">Customer</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Target Record</label>
              <Select className="w-full" value={entityId} onChange={(e) => setEntityId(e.target.value)}>
                {entityType === 'lead'
                  ? leads.map((l) => <option key={l.id} value={l.id}>{l.company_name || l.contact_name}</option>)
                  : customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Channel</label>
              <Select className="w-full" value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)}>
                <option value="email">Email (Draft)</option>
                <option value="whatsapp">WhatsApp (Draft)</option>
                <option value="call">Call</option>
                <option value="meeting">Meeting</option>
                <option value="task">Task</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Priority</label>
              <Select className="w-full" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Due Date/Time *</label>
              <Input required type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="font-medium text-ink-secondary">Message Draft</label>
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-700">
                Draft Only — Not Sent
              </span>
            </div>
            <Textarea
              rows={4}
              value={draftMessage}
              onChange={(e) => setDraftMessage(e.target.value)}
              placeholder="Write your email or WhatsApp follow-up draft here..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending}>{createMut.isPending ? 'Saving...' : 'Save Follow-Up Draft'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
