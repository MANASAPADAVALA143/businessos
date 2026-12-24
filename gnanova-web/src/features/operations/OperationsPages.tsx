import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCheck, PackageCheck, Plus, RotateCcw, SlidersHorizontal, Truck } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData, useWorkspaceMeta } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { LoadingSkeleton, PageHeader, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface RowRecord {
  id: string;
  [k: string]: unknown;
}

export function StockAdjustmentsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data: meta } = useWorkspaceMeta();
  const [open, setOpen] = useState(false);
  const [adjNo, setAdjNo] = useState(`ADJ-${Date.now().toString().slice(-5)}`);
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [reasonCode, setReasonCode] = useState('count_variance');
  const [qtyDelta, setQtyDelta] = useState('1');
  const [notes, setNotes] = useState('');

  const q = useQuery({
    queryKey: ['inv-adjustments', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/inventory/adjustments', { tenantId: activeTenantId ?? undefined }),
  });

  const prodsQ = useQuery({
    queryKey: ['master-products-raw', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/master/products', { tenantId: activeTenantId ?? undefined }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/inventory/adjustments', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          warehouse_id: warehouseId || meta?.warehouses?.[0]?.id,
          adjustment_number: adjNo.trim(),
          reason_code: reasonCode,
          notes: notes || null,
          items: [{ product_id: productId || prodsQ.data?.items?.[0]?.id, quantity_delta: Number(qtyDelta) }],
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inv-adjustments', activeTenantId] });
      pushToast('Adjustment submitted', 'Draft stock adjustment created for approval and posting.', 'success');
      setOpen(false);
      setAdjNo(`ADJ-${Date.now().toString().slice(-5)}`);
    },
    onError: (err: Error) => pushToast('Could not create adjustment', err.message, 'error'),
  });

  const postMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/inventory/adjustments/${id}/post`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        headers: { 'Idempotency-Key': `post-adj-${id}` },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inv-adjustments', activeTenantId] });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Adjustment posted', 'Immutable stock ledger movement recorded.', 'success');
    },
    onError: (err: Error) => pushToast('Posting failed', err.message, 'error'),
  });

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <QueryError message={q.error instanceof Error ? q.error.message : "Live data failed to load."} onRetry={() => void q.refetch()} />;
  const items = q.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Stock Adjustments"
        description="Controlled inventory adjustments posted through the immutable weighted-average stock ledger (Maker-Checker enforced)."
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> New Adjustment</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>Number</TableHead><TableHead>Date</TableHead><TableHead>Reason</TableHead><TableHead>Lines</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr>
          </TableHeader>
          <TableBody>
            {items.map((a) => {
              const lines = (a.stock_adjustment_items as RowRecord[] | undefined) ?? [];
              const st = String(a.status ?? 'draft');
              return (
                <TableRow key={a.id}>
                  <TableCell className="font-mono-num font-medium">{String(a.adjustment_number)}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{String(a.adjustment_date ?? '')}</TableCell>
                  <TableCell className="capitalize">{String(a.reason_code ?? '').replace('_', ' ')}</TableCell>
                  <TableCell className="font-mono-num">{lines.length}</TableCell>
                  <TableCell><StatusBadge status={st.toUpperCase()} /></TableCell>
                  <TableCell>
                    {st !== 'posted' ? (
                      <Button size="sm" onClick={() => postMut.mutate(a.id)} disabled={postMut.isPending}>
                        <SlidersHorizontal className="h-3 w-3" /> Approve &amp; Post
                      </Button>
                    ) : (
                      <span className="text-[11px] text-emerald-600">Posted to ledger</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {items.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">No stock adjustments yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Stock Adjustment">
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Adjustment #</label><Input required value={adjNo} onChange={(e) => setAdjNo(e.target.value)} /></div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Reason Code</label>
              <Select className="w-full" value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
                {['count_variance', 'damage', 'shrinkage', 'expiry', 'found', 'opening', 'other'].map((r) => (
                  <option key={r} value={r}>{r.replace('_', ' ')}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Warehouse</label>
              <Select className="w-full" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                {(meta?.warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Product</label>
              <Select className="w-full" value={productId} onChange={(e) => setProductId(e.target.value)}>
                {(prodsQ.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{String(p.sku)} · {String(p.name)}</option>)}
              </Select>
            </div>
          </div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Quantity Delta (+/-)</label><Input required type="number" step="0.01" value={qtyDelta} onChange={(e) => setQtyDelta(e.target.value)} /></div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Notes</label><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Audit rationale..." /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending}>{createMut.isPending ? 'Saving...' : 'Submit Adjustment'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function StockCountsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data: meta } = useWorkspaceMeta();
  const [open, setOpen] = useState(false);
  const [countNo, setCountNo] = useState(`CNT-${Date.now().toString().slice(-5)}`);
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [countedQty, setCountedQty] = useState('0');

  const q = useQuery({
    queryKey: ['inv-counts', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/inventory/counts', { tenantId: activeTenantId ?? undefined }),
  });
  const prodsQ = useQuery({
    queryKey: ['master-products-raw', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/master/products', { tenantId: activeTenantId ?? undefined }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/inventory/counts', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          warehouse_id: warehouseId || meta?.warehouses?.[0]?.id,
          count_number: countNo.trim(),
          items: [{ product_id: productId || prodsQ.data?.items?.[0]?.id, counted_qty: Number(countedQty) }],
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inv-counts', activeTenantId] });
      pushToast('Stock count recorded', 'Variances computed against live system balances.', 'success');
      setOpen(false);
      setCountNo(`CNT-${Date.now().toString().slice(-5)}`);
    },
    onError: (err: Error) => pushToast('Count failed', err.message, 'error'),
  });

  const reconcileMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ variance_count: number }>(`/api/v1/inventory/counts/${id}/reconcile`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['inv-counts', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['inv-adjustments', activeTenantId] });
      pushToast('Count reconciled', `${res.variance_count} variance(s) queued as Stock Adjustment (never overwrites ledger).`, 'success');
    },
    onError: (err: Error) => pushToast('Reconciliation failed', err.message, 'error'),
  });

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <QueryError message={q.error instanceof Error ? q.error.message : "Live data failed to load."} onRetry={() => void q.refetch()} />;
  const items = q.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Physical Stock Counts"
        description="Cycle counts compare physical quantities against system balances and generate controlled variance adjustments."
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Record Count</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Count #</TableHead><TableHead>Date</TableHead><TableHead>Items</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr></TableHeader>
          <TableBody>
            {items.map((c) => {
              const lines = (c.stock_count_items as RowRecord[] | undefined) ?? [];
              const st = String(c.status ?? 'draft');
              return (
                <TableRow key={c.id}>
                  <TableCell className="font-mono-num font-medium">{String(c.count_number)}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{String(c.count_date ?? '')}</TableCell>
                  <TableCell className="font-mono-num">{lines.length}</TableCell>
                  <TableCell><StatusBadge status={st.toUpperCase()} /></TableCell>
                  <TableCell>
                    {st !== 'posted' ? (
                      <Button size="sm" onClick={() => reconcileMut.mutate(c.id)} disabled={reconcileMut.isPending}>
                        <ClipboardCheck className="h-3 w-3" /> Reconcile Variances
                      </Button>
                    ) : <span className="text-[11px] text-emerald-600">Reconciled</span>}
                  </TableCell>
                </TableRow>
              );
            })}
            {items.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-ink-muted">No stock counts recorded yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Record Physical Stock Count">
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div><label className="mb-1 block font-medium text-ink-secondary">Count #</label><Input required value={countNo} onChange={(e) => setCountNo(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Warehouse</label>
              <Select className="w-full" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                {(meta?.warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Product</label>
              <Select className="w-full" value={productId} onChange={(e) => setProductId(e.target.value)}>
                {(prodsQ.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{String(p.sku)} · {String(p.name)}</option>)}
              </Select>
            </div>
          </div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Counted Qty</label><Input required type="number" min="0" step="0.01" value={countedQty} onChange={(e) => setCountedQty(e.target.value)} /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending}>{createMut.isPending ? 'Saving...' : 'Save Count'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function PickListsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data: meta } = useWorkspaceMeta();
  const [open, setOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [pickNo, setPickNo] = useState(`PK-${Date.now().toString().slice(-5)}`);

  const q = useQuery({
    queryKey: ['ops-picks', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/operations/pick-lists', { tenantId: activeTenantId ?? undefined }),
  });
  const ordersQ = useQuery({
    queryKey: ['sales-orders-raw', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/sales/orders', { tenantId: activeTenantId ?? undefined }),
  });

  const items = q.data?.items ?? [];
  const orders = ordersQ.data?.items ?? [];
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const pickedOrderIds = new Set(
    items
      .filter((p) => String(p.status ?? '').toLowerCase() !== 'cancelled')
      .map((p) => String(p.sales_order_id ?? '')),
  );
  const activePickListOrderIds = new Set(
    items
      .filter(
        (p) =>
          String(p.status ?? '').toLowerCase() !== 'cancelled' &&
          String(p.status ?? '').toLowerCase() !== 'completed' &&
          String(p.status ?? '').toLowerCase() !== 'packed',
      )
      .map((p) => String(p.sales_order_id ?? '')),
  );
  const eligibleOrders = orders.filter(
    (o) =>
      !pickedOrderIds.has(o.id) &&
      !activePickListOrderIds.has(o.id) &&
      !['fulfilled', 'invoiced', 'dispatched', 'delivered', 'cancelled'].includes(String(o.status ?? '').toLowerCase()),
  );
  const selectedOrder = orderById.get(orderId || eligibleOrders[0]?.id || '');
  const selectedOrderItems = ((selectedOrder?.sales_order_items as RowRecord[] | undefined) ?? []);
  const selectedOrderCustomer = (selectedOrder?.customers as { name?: string } | undefined)?.name;

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/operations/pick-lists', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          sales_order_id: orderId || eligibleOrders[0]?.id,
          warehouse_id: meta?.warehouses?.[0]?.id,
          pick_number: pickNo.trim(),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ops-picks', activeTenantId] });
      pushToast('Pick list created', 'Ready for warehouse picking.', 'success');
      setOpen(false);
      setOrderId('');
      setPickNo(`PK-${Date.now().toString().slice(-5)}`);
    },
    onError: (err: Error) => pushToast('Pick list failed', err.message, 'error'),
  });

  const completeMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/v1/operations/pick-lists/${id}/complete`, { method: 'POST', tenantId: activeTenantId ?? undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ops-picks', activeTenantId] });
      pushToast('Picked & ready', 'Order items are now eligible for dispatch.', 'success');
    },
    onError: (err: Error) => pushToast('Complete failed', err.message, 'error'),
  });

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <QueryError message={q.error instanceof Error ? q.error.message : "Live data failed to load."} onRetry={() => void q.refetch()} />;

  return (
    <div>
      <PageHeader
        title="Pick Lists"
        description="Warehouse picking workflow linked to confirmed Sales Orders. Picking alone does not dispatch goods."
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Create Pick List</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Pick #</TableHead><TableHead>Order Ref</TableHead><TableHead>Products to Pick</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr></TableHeader>
          <TableBody>
            {items.map((p) => {
              const st = String(p.status ?? 'draft');
              const lines = (p.pick_list_items as RowRecord[] | undefined) ?? [];
              const linkedOrder = orderById.get(String(p.sales_order_id ?? ''));
              const itemSummary = lines
                .map((ln) => {
                  const prod = ln.products as { sku?: string; name?: string } | undefined;
                  const qty = Number(ln.requested_qty ?? ln.picked_qty ?? 0);
                  const label = prod?.name ? `${prod.sku ? `${prod.sku} · ` : ''}${prod.name}` : `Item`;
                  return `${label} × ${qty}`;
                })
                .join(', ');
              return (
                <TableRow key={p.id}>
                  <TableCell className="font-mono-num font-medium">{String(p.pick_number)}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{String(linkedOrder?.order_number ?? p.sales_order_id ?? '').slice(0, 24)}</TableCell>
                  <TableCell className="max-w-xs text-[12px] text-ink-primary">{itemSummary || `${lines.length} line(s)`}</TableCell>
                  <TableCell><StatusBadge status={st.toUpperCase()} /></TableCell>
                  <TableCell>
                    {!['picked', 'packed', 'cancelled'].includes(st) ? (
                      <Button size="sm" onClick={() => completeMut.mutate(p.id)} disabled={completeMut.isPending}>
                        <PackageCheck className="h-3 w-3" /> Confirm Picked
                      </Button>
                    ) : <span className="text-[11px] text-emerald-600">Ready for dispatch</span>}
                  </TableCell>
                </TableRow>
              );
            })}
            {items.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-ink-muted">No pick lists created yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Pick List">
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div><label className="mb-1 block font-medium text-ink-secondary">Pick #</label><Input required value={pickNo} onChange={(e) => setPickNo(e.target.value)} /></div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Sales Order</label>
            <Select className="w-full" value={orderId || eligibleOrders[0]?.id || ''} onChange={(e) => setOrderId(e.target.value)}>
              {eligibleOrders.length === 0 ? (
                <option value="">All confirmed orders already have pick lists</option>
              ) : (
                eligibleOrders.map((o) => {
                  const cust = (o.customers as { name?: string } | undefined)?.name;
                  return (
                    <option key={o.id} value={o.id}>
                      {String(o.order_number)}{cust ? ` · ${cust}` : ''} ({String(o.status)})
                    </option>
                  );
                })
              )}
            </Select>
          </div>
          {selectedOrder && (
            <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Products to Pick</span>
                {selectedOrderCustomer && <span className="normal-case font-medium text-ink-primary">{selectedOrderCustomer}</span>}
              </div>
              {selectedOrderItems.length === 0 ? (
                <div className="text-[11.5px] text-ink-muted">No line items attached to this order.</div>
              ) : (
                selectedOrderItems.map((ln, idx) => {
                  const prod = ln.products as { sku?: string; name?: string } | undefined;
                  return (
                    <div key={String(ln.id ?? idx)} className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="truncate text-ink-primary">
                        {prod?.sku ? <span className="font-mono-num text-ink-muted">{prod.sku} · </span> : null}
                        {prod?.name ?? 'Product'}
                      </span>
                      <span className="shrink-0 font-mono-num font-semibold text-ink-primary">
                        Qty: {Number(ln.ordered_qty ?? 0)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending || eligibleOrders.length === 0}>Create</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function DispatchPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data: meta } = useWorkspaceMeta();
  const [open, setOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [pickId, setPickId] = useState('');
  const [dispNo, setDispNo] = useState(`DSP-${Date.now().toString().slice(-5)}`);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');

  const q = useQuery({
    queryKey: ['ops-dispatches', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/operations/dispatches', { tenantId: activeTenantId ?? undefined }),
  });
  const ordersQ = useQuery({
    queryKey: ['sales-orders-raw', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/sales/orders', { tenantId: activeTenantId ?? undefined }),
  });
  const picksQ = useQuery({
    queryKey: ['ops-picks', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/operations/pick-lists', { tenantId: activeTenantId ?? undefined }),
  });

  const items = q.data?.items ?? [];
  const orders = ordersQ.data?.items ?? [];
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const dispatchedOrderIds = new Set(
    items
      .filter((d) => String(d.status ?? '').toLowerCase() !== 'cancelled')
      .map((d) => String(d.sales_order_id ?? '')),
  );
  const activePickListOrderIdsForDispatch = new Set(
    (picksQ.data?.items ?? []).filter(
      (p) =>
        String(p.status ?? '').toLowerCase() !== 'cancelled' &&
        String(p.status ?? '').toLowerCase() !== 'completed' &&
        String(p.status ?? '').toLowerCase() !== 'packed',
    ).map((p) => String(p.sales_order_id ?? '')),
  );
  const eligibleDispatchOrders = orders.filter(
    (o) =>
      !dispatchedOrderIds.has(o.id) &&
      !activePickListOrderIdsForDispatch.has(o.id) &&
      !['dispatched', 'delivered', 'cancelled'].includes(
        String(o.status ?? '').toLowerCase(),
      ),
  );
  const readyPicks = (picksQ.data?.items ?? []).filter((p) =>
    ['picked', 'packed'].includes(String(p.status ?? '').toLowerCase()),
  );
  const formatShipTo = (order?: RowRecord) => {
    const cust = order?.customers as {
      name?: string;
      phone?: string;
      email?: string;
      customer_addresses?: { address_type?: string; line1?: string; city?: string; state_region?: string; postal_code?: string }[];
    } | undefined;
    if (!cust) return { name: '—', detail: '' };
    const addrs = cust.customer_addresses ?? [];
    const ship = addrs.find((a) => a.address_type === 'shipping') ?? addrs[0];
    const addrText = ship
      ? [ship.line1, ship.city, ship.state_region, ship.postal_code].filter(Boolean).join(', ')
      : [cust.phone, cust.email].filter(Boolean).join(' · ');
    return { name: cust.name ?? 'Customer', detail: addrText || 'Address not on file' };
  };
  const selectedDispatchOrder = orderById.get(orderId || eligibleDispatchOrders[0]?.id || '');
  const selectedDispatchShipTo = formatShipTo(selectedDispatchOrder);
  const selectedDispatchItems = ((selectedDispatchOrder?.sales_order_items as RowRecord[] | undefined) ?? []);

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/operations/dispatches', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          sales_order_id: orderId || eligibleDispatchOrders[0]?.id,
          warehouse_id: meta?.warehouses?.[0]?.id,
          branch_id: meta?.branches?.[0]?.id,
          pick_list_id: pickId || null,
          dispatch_number: dispNo.trim(),
          carrier_name: carrier || null,
          tracking_number: tracking || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ops-dispatches', activeTenantId] });
      pushToast('Dispatch prepared', 'Confirm dispatch to deduct stock via ledger RPC.', 'success');
      setOpen(false);
      setOrderId('');
      setPickId('');
      setDispNo(`DSP-${Date.now().toString().slice(-5)}`);
    },
    onError: (err: Error) => pushToast('Dispatch preparation failed', err.message, 'error'),
  });

  const confirmMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/operations/dispatches/${id}/dispatch`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        headers: { 'Idempotency-Key': `disp-${id}` },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ops-dispatches', activeTenantId] });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Goods dispatched', 'Stock movement posted and Sales Order updated.', 'success');
    },
    onError: (err: Error) => pushToast('Dispatch failed', err.message, 'error'),
  });

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <QueryError message={q.error instanceof Error ? q.error.message : "Live data failed to load."} onRetry={() => void q.refetch()} />;

  return (
    <div>
      <PageHeader
        title="Dispatch"
        description="Outbound shipment posting that atomically updates the stock ledger and Sales Order fulfilment status."
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Prepare Dispatch</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Dispatch #</TableHead><TableHead>Order</TableHead><TableHead>Ship To</TableHead><TableHead>Carrier</TableHead><TableHead>Tracking</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr></TableHeader>
          <TableBody>
            {items.map((d) => {
              const st = String(d.status ?? 'draft');
              const linkedOrder = orderById.get(String(d.sales_order_id ?? ''));
              const shipTo = formatShipTo(linkedOrder);
              return (
                <TableRow key={d.id}>
                  <TableCell className="font-mono-num font-medium">{String(d.dispatch_number)}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{String(linkedOrder?.order_number ?? d.sales_order_id ?? '').slice(0, 24)}</TableCell>
                  <TableCell className="max-w-xs">
                    <div className="truncate text-[12px] font-medium text-ink-primary">{shipTo.name}</div>
                    {shipTo.detail && <div className="truncate text-[11px] text-ink-muted">{shipTo.detail}</div>}
                  </TableCell>
                  <TableCell>{String(d.carrier_name ?? '—')}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{String(d.tracking_number ?? '—')}</TableCell>
                  <TableCell><StatusBadge status={st.toUpperCase()} /></TableCell>
                  <TableCell>
                    {['draft', 'packed'].includes(st) ? (
                      <Button size="sm" onClick={() => confirmMut.mutate(d.id)} disabled={confirmMut.isPending}>
                        <Truck className="h-3 w-3" /> Confirm Dispatch
                      </Button>
                    ) : <span className="text-[11px] text-emerald-600">Dispatched</span>}
                  </TableCell>
                </TableRow>
              );
            })}
            {items.length === 0 && <TableRow><TableCell colSpan={7} className="py-8 text-center text-ink-muted">No dispatches yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Prepare Dispatch">
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div><label className="mb-1 block font-medium text-ink-secondary">Dispatch #</label><Input required value={dispNo} onChange={(e) => setDispNo(e.target.value)} /></div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Sales Order</label>
            <Select className="w-full" value={orderId || eligibleDispatchOrders[0]?.id || ''} onChange={(e) => setOrderId(e.target.value)}>
              {eligibleDispatchOrders.length === 0 ? (
                <option value="">All active orders already prepared for dispatch</option>
              ) : (
                eligibleDispatchOrders.map((o) => {
                  const cust = (o.customers as { name?: string } | undefined)?.name;
                  return (
                    <option key={o.id} value={o.id}>
                      {String(o.order_number)}{cust ? ` · ${cust}` : ''} ({String(o.status)})
                    </option>
                  );
                })
              )}
            </Select>
          </div>
          {selectedDispatchOrder && (
            <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Ship To</div>
              <div className="text-[12.5px] font-semibold text-ink-primary">{selectedDispatchShipTo.name}</div>
              <div className="text-[11.5px] text-ink-muted">{selectedDispatchShipTo.detail}</div>
              {selectedDispatchItems.length > 0 && (
                <div className="border-t border-border-subtle pt-1.5 mt-1.5 space-y-1">
                  {selectedDispatchItems.map((ln, idx) => {
                    const prod = ln.products as { sku?: string; name?: string } | undefined;
                    return (
                      <div key={String(ln.id ?? idx)} className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="truncate text-ink-primary">
                          {prod?.sku ? <span className="font-mono-num text-ink-muted">{prod.sku} · </span> : null}
                          {prod?.name ?? 'Product'}
                        </span>
                        <span className="shrink-0 font-mono-num font-semibold">Qty: {Number(ln.ordered_qty ?? 0)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Pick List (Optional, must be picked)</label>
            <Select className="w-full" value={pickId} onChange={(e) => setPickId(e.target.value)}>
              <option value="">None</option>
              {readyPicks.map((p) => <option key={p.id} value={p.id}>{String(p.pick_number)} ({String(p.status)})</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Carrier</label><Input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="BlueDart / Fleet" /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Tracking #</label><Input value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="TRK-..." /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending || eligibleDispatchOrders.length === 0}>Create Dispatch</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function DeliveriesPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const [podOpen, setPodOpen] = useState<RowRecord | null>(null);
  const [podRef, setPodRef] = useState('');

  const q = useQuery({
    queryKey: ['ops-dispatches', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/operations/dispatches', { tenantId: activeTenantId ?? undefined }),
  });

  const deliverMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/operations/dispatches/${id}/deliver`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ proof_reference: podRef.trim() }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ops-dispatches', activeTenantId] });
      pushToast('Delivery confirmed', 'Proof-of-delivery reference saved.', 'success');
      setPodOpen(null);
      setPodRef('');
    },
    onError: (err: Error) => pushToast('Update failed', err.message, 'error'),
  });

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <QueryError message={q.error instanceof Error ? q.error.message : "Live data failed to load."} onRetry={() => void q.refetch()} />;
  const items = (q.data?.items ?? []).filter((d) => ['dispatched', 'in_transit', 'delivered', 'exception'].includes(String(d.status)));

  return (
    <div>
      <PageHeader title="Deliveries & POD" description="Track dispatched shipments and capture proof-of-delivery references." />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Dispatch #</TableHead><TableHead>Carrier</TableHead><TableHead>POD Reference</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr></TableHeader>
          <TableBody>
            {items.map((d) => {
              const st = String(d.status);
              return (
                <TableRow key={d.id}>
                  <TableCell className="font-mono-num font-medium">{String(d.dispatch_number)}</TableCell>
                  <TableCell>{String(d.carrier_name ?? '—')}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{String(d.proof_reference ?? '—')}</TableCell>
                  <TableCell><StatusBadge status={st.toUpperCase()} /></TableCell>
                  <TableCell>
                    {st !== 'delivered' ? (
                      <Button size="sm" onClick={() => setPodOpen(d)}><CheckCircle2 className="h-3 w-3" /> Record POD</Button>
                    ) : <span className="text-[11px] text-emerald-600">Delivered</span>}
                  </TableCell>
                </TableRow>
              );
            })}
            {items.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-ink-muted">No dispatched shipments awaiting delivery.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={Boolean(podOpen)} onClose={() => setPodOpen(null)} title={`Proof of Delivery · ${String(podOpen?.dispatch_number ?? '')}`}>
        <form onSubmit={(e) => { e.preventDefault(); if (podOpen) deliverMut.mutate(podOpen.id); }} className="space-y-3 text-[12.5px]">
          <div><label className="mb-1 block font-medium text-ink-secondary">POD Reference / Recipient</label><Input required value={podRef} onChange={(e) => setPodRef(e.target.value)} placeholder="e.g. POD-SIGNED-2026-001" /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPodOpen(null)}>Cancel</Button>
            <Button type="submit" disabled={deliverMut.isPending}>Confirm Delivered</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function SalesReturnsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data } = useBusinessData();
  const { data: meta } = useWorkspaceMeta();
  const [open, setOpen] = useState(false);
  const [retNo, setRetNo] = useState(`RET-${Date.now().toString().slice(-5)}`);
  const [reason, setReason] = useState('Damaged in transit');
  const [orderId, setOrderId] = useState('');
  const [custId, setCustId] = useState('');
  const [prodId, setProdId] = useState('');
  const [qty, setQty] = useState('1');
  const [disp, setDisp] = useState<'restock' | 'quarantine' | 'scrap'>('restock');

  const q = useQuery({
    queryKey: ['ops-returns', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/operations/returns', { tenantId: activeTenantId ?? undefined }),
  });
  const ordersQ = useQuery({ queryKey: ['sales-orders-raw', activeTenantId], enabled: Boolean(activeTenantId), queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/sales/orders', { tenantId: activeTenantId ?? undefined }) });
  const custsQ = useQuery({ queryKey: ['master-customers-raw', activeTenantId], enabled: Boolean(activeTenantId), queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/master/customers', { tenantId: activeTenantId ?? undefined }) });
  const prodsQ = useQuery({ queryKey: ['master-products-raw', activeTenantId], enabled: Boolean(activeTenantId), queryFn: () => apiRequest<{ items: RowRecord[] }>('/api/v1/master/products', { tenantId: activeTenantId ?? undefined }) });

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/operations/returns', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          branch_id: meta?.branches?.[0]?.id,
          warehouse_id: meta?.warehouses?.[0]?.id,
          customer_id: custId || custsQ.data?.items?.[0]?.id,
          sales_order_id: orderId || ordersQ.data?.items?.[0]?.id,
          return_number: retNo.trim(),
          reason,
          items: [{ product_id: prodId || prodsQ.data?.items?.[0]?.id, quantity: Number(qty), disposition: disp }],
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ops-returns', activeTenantId] });
      pushToast('Return created', 'Receive return to restock eligible items.', 'success');
      setOpen(false);
      setRetNo(`RET-${Date.now().toString().slice(-5)}`);
    },
    onError: (err: Error) => pushToast('Return failed', err.message, 'error'),
  });

  const receiveMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/v1/operations/returns/${id}/receive`, { method: 'POST', tenantId: activeTenantId ?? undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ops-returns', activeTenantId] });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Return received', 'Restock items posted to inventory ledger.', 'success');
    },
    onError: (err: Error) => pushToast('Receive failed', err.message, 'error'),
  });

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <QueryError message={q.error instanceof Error ? q.error.message : "Live data failed to load."} onRetry={() => void q.refetch()} />;
  const items = q.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Sales Returns"
        description="Customer return authorization with restock, quarantine, or scrap disposition."
        actions={<Button onClick={() => setOpen(true)} disabled={(data?.salesOrders.length ?? 0) === 0}><Plus className="h-3.5 w-3.5" /> Log Return</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Return #</TableHead><TableHead>Date</TableHead><TableHead>Reason</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr></TableHeader>
          <TableBody>
            {items.map((r) => {
              const st = String(r.status ?? 'draft');
              return (
                <TableRow key={r.id}>
                  <TableCell className="font-mono-num font-medium">{String(r.return_number)}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{String(r.return_date ?? '')}</TableCell>
                  <TableCell>{String(r.reason ?? '')}</TableCell>
                  <TableCell><StatusBadge status={st.toUpperCase()} /></TableCell>
                  <TableCell>
                    {!['received', 'credited'].includes(st) ? (
                      <Button size="sm" onClick={() => receiveMut.mutate(r.id)} disabled={receiveMut.isPending}>
                        <RotateCcw className="h-3 w-3" /> Receive Return
                      </Button>
                    ) : <span className="text-[11px] text-emerald-600">Received</span>}
                  </TableCell>
                </TableRow>
              );
            })}
            {items.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-ink-muted">No sales returns recorded.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Log Sales Return">
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Return #</label><Input required value={retNo} onChange={(e) => setRetNo(e.target.value)} /></div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Disposition</label>
              <Select className="w-full" value={disp} onChange={(e) => setDisp(e.target.value as typeof disp)}>
                <option value="restock">Restock</option>
                <option value="quarantine">Quarantine</option>
                <option value="scrap">Scrap</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Customer</label>
              <Select className="w-full" value={custId} onChange={(e) => setCustId(e.target.value)}>
                {(custsQ.data?.items ?? []).map((c) => <option key={c.id} value={c.id}>{String(c.name)}</option>)}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Sales Order</label>
              <Select className="w-full" value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                {(ordersQ.data?.items ?? []).map((o) => <option key={o.id} value={o.id}>{String(o.order_number)}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Product</label>
              <Select className="w-full" value={prodId} onChange={(e) => setProdId(e.target.value)}>
                {(prodsQ.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{String(p.sku)} · {String(p.name)}</option>)}
              </Select>
            </div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Qty</label><Input required type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
          </div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Reason</label><Input required value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending}>Create Return</Button>
          </div>
        </form>
      </Dialog>
      <Card className="mt-4 p-3 text-[11.5px] text-ink-muted">
        Only items with <strong>Restock</strong> disposition post back to available warehouse inventory; quarantine and scrap remain excluded from sellable stock.
      </Card>
    </div>
  );
}
