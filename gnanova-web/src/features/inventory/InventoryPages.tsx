import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData, useBusinessMutations, useWorkspaceMeta } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { stockAdjustmentSchema, type StockAdjustmentInput } from '@/schemas';
import { formatINR, formatNumber } from '@/lib/utils';
import { LoadingSkeleton, PageHeader, liveQueryFallback, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function ProductsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { data: meta } = useWorkspaceMeta();
  const { adjustStock } = useBusinessMutations();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'LOW'>('ALL');
  const [adjOpen, setAdjOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [cost, setCost] = useState('0');
  const [price, setPrice] = useState('0');
  const [reorder, setReorder] = useState('10');
  const [openingQty, setOpeningQty] = useState('0');

  const form = useForm<StockAdjustmentInput>({
    resolver: zodResolver(stockAdjustmentSchema),
    defaultValues: { sku: '', deltaQty: 1, reason: 'Cycle count adjustment' },
  });

  const addProductMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/master/products', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          sku: sku.trim(),
          name: name.trim(),
          base_uom_id: meta?.uoms?.[0]?.id,
          standard_cost: Number(cost) || 0,
          selling_price: Number(price) || 0,
          reorder_level: Number(reorder) || 0,
          opening_qty: Number(openingQty) || 0,
          warehouse_id: meta?.warehouses?.[0]?.id,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Product created', `${sku.toUpperCase()} saved.`, 'success');
      setAddOpen(false);
      setSku('');
      setName('');
      setCost('0');
      setPrice('0');
      setOpeningQty('0');
    },
    onError: (err: Error) => pushToast('Could not create product', err.message, 'error'),
  });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const list = data.products
    .filter((p) => filter === 'ALL' || (p.reorderPoint > 0 && p.available <= p.reorderPoint))
    .filter((p) => !search || `${p.sku} ${p.name} ${p.category}`.toLowerCase().includes(search.toLowerCase()));

  const onSubmitAdj = form.handleSubmit(async (values) => {
    await adjustStock.mutateAsync(values);
    setAdjOpen(false);
  });

  return (
    <div>
      <PageHeader
        title="Products & Inventory"
        description={`${data.products.length} SKUs tracked in the weighted-average ledger.`}
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setAdjOpen(true)} disabled={data.products.length === 0}>
              <SlidersHorizontal className="h-3.5 w-3.5" /> Adjust Stock
            </Button>
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Product
            </Button>
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, product, category..." className="w-64" />
        <Select value={filter} onChange={(e) => setFilter(e.target.value as 'ALL' | 'LOW')}>
          <option value="ALL">All SKUs</option>
          <option value="LOW">Low Stock Only</option>
        </Select>
      </div>
      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>SKU</TableHead><TableHead>Product</TableHead><TableHead>Warehouse</TableHead>
              <TableHead className="text-right">On Hand</TableHead><TableHead className="text-right">Reserved</TableHead>
              <TableHead className="text-right">Available</TableHead><TableHead className="text-right">Unit Cost</TableHead>
              <TableHead className="text-right">Sell Price</TableHead><TableHead>Health</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {list.map((p) => {
              const low = p.reorderPoint > 0 && p.available <= p.reorderPoint;
              return (
                <TableRow key={p.sku}>
                  <TableCell className="font-mono-num text-ink-muted">{p.sku}</TableCell>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{p.warehouse}</TableCell>
                  <TableCell className="text-right font-mono-num">{p.onHand}</TableCell>
                  <TableCell className="text-right font-mono-num text-ink-muted">{p.reserved}</TableCell>
                  <TableCell className={`text-right font-mono-num font-semibold ${low ? 'text-red-600' : ''}`}>{p.available}</TableCell>
                  <TableCell className="text-right font-mono-num">{formatINR(p.unitCost)}</TableCell>
                  <TableCell className="text-right font-mono-num">{formatINR(p.sellPrice)}</TableCell>
                  <TableCell><StatusBadge status={low ? 'LOW STOCK' : 'HEALTHY'} /></TableCell>
                </TableRow>
              );
            })}
            {list.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-ink-muted">
                  No products yet. Click <strong>Add Product</strong> to create your first SKU.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Add Product SKU">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addProductMut.mutate();
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">SKU</label>
              <Input required value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU-1001" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Reorder Level</label>
              <Input type="number" min="0" value={reorder} onChange={(e) => setReorder(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Product Name</label>
            <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Industrial LED Floodlight 100W" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Unit Cost (₹)</label>
              <Input type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Sell Price (₹)</label>
              <Input type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Opening Qty</label>
              <Input type="number" min="0" step="1" value={openingQty} onChange={(e) => setOpeningQty(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={addProductMut.isPending}>
              {addProductMut.isPending ? 'Saving...' : 'Create Product'}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={adjOpen} onClose={() => setAdjOpen(false)} title="Post Stock Adjustment">
        <form onSubmit={onSubmitAdj} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">SKU</label>
            <Select className="w-full" {...form.register('sku')}>
              {data.products.map((p) => (
                <option key={p.sku} value={p.sku}>{p.sku} · {p.name} (Avail: {p.available})</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Delta Quantity (+/-)</label>
            <Input type="number" className="font-mono-num" {...form.register('deltaQty')} />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Reason / Reference</label>
            <Input {...form.register('reason')} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAdjOpen(false)}>Cancel</Button>
            <Button type="submit">Post Movement</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function WarehousesPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { data: meta, isLoading: metaLoading, isError: metaError, error: metaErr, refetch: refetchMeta } = useWorkspaceMeta();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ code: '', name: '' });
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  if (metaLoading) return <LoadingSkeleton />;
  if (metaError) return <QueryError message={metaErr instanceof Error ? metaErr.message : 'Unable to load warehouses.'} onRetry={() => void refetchMeta()} />;
  const whs = meta?.warehouses ?? [];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !meta?.branches[0]?.id) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/admin/warehouses', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ branch_id: meta.branches[0].id, code: form.code, name: form.name }),
      });
      qc.invalidateQueries({ queryKey: ['business-os-meta', activeTenantId] });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Warehouse created', `${form.name} saved.`, 'success');
      setOpen(false);
    } catch (err) {
      pushToast('Warehouse blocked', err instanceof Error ? err.message : 'Check unique code and permissions.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Warehouses"
        description="Live warehouse allocation and weighted-average valuation."
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Add Warehouse</Button>}
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {whs.map((w) => {
          const items = data.products.filter((p) => p.warehouse === w.code);
          const units = items.reduce((s, p) => s + p.onHand, 0);
          const value = items.reduce((s, p) => s + p.onHand * p.unitCost, 0);
          return (
            <Card key={w.id} className="p-5">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-mono-num text-[11px] text-ink-muted">{w.code}</div>
                  <h3 className="text-[15px] font-semibold text-ink-primary">{w.name}</h3>
                </div>
                <StatusBadge status="ACTIVE" />
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3 border-t border-border-subtle pt-3 text-[12px]">
                <div><span className="block text-ink-muted">SKUs</span><span className="font-mono-num font-semibold">{items.length}</span></div>
                <div><span className="block text-ink-muted">Total Units</span><span className="font-mono-num font-semibold">{formatNumber(units)}</span></div>
                <div><span className="block text-ink-muted">Stock Value</span><span className="font-mono-num font-semibold">{formatINR(value)}</span></div>
              </div>
            </Card>
          );
        })}
        {whs.length === 0 && (
          <Card className="p-8 text-center text-ink-muted md:col-span-2">No warehouses found.</Card>
        )}
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add Warehouse">
        <form onSubmit={handleCreate} className="space-y-3 text-[12.5px]">
          <Input required placeholder="WH-02" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          <Input required placeholder="Overflow Warehouse" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Warehouse'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function StockMovementsPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader title="Stock Movements Ledger" description="Immutable append-only stock movement history." />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>ID</TableHead><TableHead>Date</TableHead><TableHead>SKU</TableHead><TableHead>Type</TableHead><TableHead>Warehouse</TableHead><TableHead className="text-right">Qty</TableHead><TableHead>Reference</TableHead></tr>
          </TableHeader>
          <TableBody>
            {data.stockMovements.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-mono-num text-ink-muted">{m.id}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{m.date}</TableCell>
                <TableCell className="font-mono-num font-medium">{m.sku}</TableCell>
                <TableCell><StatusBadge status={m.type} /></TableCell>
                <TableCell className="font-mono-num">{m.warehouse}</TableCell>
                <TableCell className={`text-right font-mono-num font-semibold ${m.qty < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{m.ref}</TableCell>
              </TableRow>
            ))}
            {data.stockMovements.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-ink-muted">No stock movements posted yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function TransfersPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data: meta, isLoading: metaLoading } = useWorkspaceMeta();
  const [open, setOpen] = useState(false);
  const [trNo, setTrNo] = useState(`TR-${Date.now().toString().slice(-5)}`);
  const [fromWh, setFromWh] = useState('');
  const [toWh, setToWh] = useState('');
  const [prodId, setProdId] = useState('');
  const [qty, setQty] = useState('1');

  const q = useQuery({
    queryKey: ['inv-transfers', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: { id: string; transfer_number: string; from_warehouse_id: string; to_warehouse_id: string; transfer_date: string; status: string }[] }>('/api/v1/inventory/transfers', { tenantId: activeTenantId ?? undefined }),
  });
  const prodsQ = useQuery({
    queryKey: ['master-products-raw', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: { id: string; sku: string; name: string }[] }>('/api/v1/master/products', { tenantId: activeTenantId ?? undefined }),
  });

  const whList = meta?.warehouses ?? [];
  const whName = (id: string) => whList.find((w) => w.id === id)?.code ?? id.slice(0, 6);

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/inventory/transfers', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          transfer_number: trNo.trim(),
          from_warehouse_id: fromWh || whList[0]?.id,
          to_warehouse_id: toWh || whList[1]?.id || whList[0]?.id,
          items: [{ product_id: prodId || prodsQ.data?.items?.[0]?.id, requested_qty: Number(qty) }],
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inv-transfers', activeTenantId] });
      pushToast('Transfer created', 'Dispatch from source warehouse to place stock in transit.', 'success');
      setOpen(false);
      setTrNo(`TR-${Date.now().toString().slice(-5)}`);
    },
    onError: (err: Error) => pushToast('Transfer failed', err.message, 'error'),
  });

  const actionMut = useMutation({
    mutationFn: ({ id, op }: { id: string; op: 'dispatch' | 'receive' }) =>
      apiRequest(`/api/v1/inventory/transfers/${id}/${op}`, { method: 'POST', tenantId: activeTenantId ?? undefined }),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['inv-transfers', activeTenantId] });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast(vars.op === 'dispatch' ? 'Transfer dispatched' : 'Transfer received', 'Stock ledger updated atomically.', 'success');
    },
    onError: (err: Error) => pushToast('Action failed', err.message, 'error'),
  });

  if (q.isLoading || metaLoading) return <LoadingSkeleton />;
  if (q.isError) return <QueryError message={q.error instanceof Error ? q.error.message : "Live data failed to load."} onRetry={() => void q.refetch()} />;
  const items = q.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Stock Transfers"
        description="Inter-warehouse transfers posting transfer_out and transfer_in movements in the immutable stock ledger."
        actions={
          <Button onClick={() => setOpen(true)} disabled={whList.length < 2}>
            <Plus className="h-3.5 w-3.5" /> New Transfer
          </Button>
        }
      />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Transfer #</TableHead><TableHead>From</TableHead><TableHead>To</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr></TableHeader>
          <TableBody>
            {items.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-mono-num font-medium">{t.transfer_number}</TableCell>
                <TableCell className="font-mono-num">{whName(t.from_warehouse_id)}</TableCell>
                <TableCell className="font-mono-num">{whName(t.to_warehouse_id)}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{t.transfer_date}</TableCell>
                <TableCell><StatusBadge status={t.status.toUpperCase()} /></TableCell>
                <TableCell>
                  {t.status === 'approved' || t.status === 'draft' ? (
                    <Button size="sm" onClick={() => actionMut.mutate({ id: t.id, op: 'dispatch' })}>Dispatch</Button>
                  ) : t.status === 'in_transit' ? (
                    <Button size="sm" onClick={() => actionMut.mutate({ id: t.id, op: 'receive' })}>Receive</Button>
                  ) : (
                    <span className="text-[11px] text-emerald-600">Received</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {items.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">{whList.length < 2 ? 'Add a second warehouse to enable inter-warehouse transfers.' : 'No inter-warehouse transfers created yet.'}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Stock Transfer">
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div><label className="mb-1 block font-medium text-ink-secondary">Transfer #</label><Input required value={trNo} onChange={(e) => setTrNo(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">From Warehouse</label>
              <Select className="w-full" value={fromWh} onChange={(e) => setFromWh(e.target.value)}>
                {whList.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">To Warehouse</label>
              <Select className="w-full" value={toWh} onChange={(e) => setToWh(e.target.value)}>
                {whList.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Product</label>
              <Select className="w-full" value={prodId} onChange={(e) => setProdId(e.target.value)}>
                {(prodsQ.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}
              </Select>
            </div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Qty</label><Input required type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending}>Create Transfer</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
