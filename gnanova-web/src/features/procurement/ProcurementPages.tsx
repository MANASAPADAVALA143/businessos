import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Archive, CheckCircle2, Pencil, Plus } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData, useBusinessMutations, useWorkspaceMeta } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { createPurchaseRequestSchema, type CreatePurchaseRequestInput } from '@/schemas';
import { formatINR } from '@/lib/utils';
import { LoadingSkeleton, PageHeader, liveQueryFallback } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function ProcurementOverviewPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { createPR } = useBusinessMutations();
  const [open, setOpen] = useState(false);
  const [rfqOpen, setRfqOpen] = useState(false);
  const [rfqPrId, setRfqPrId] = useState('');
  const [rfqVendorId, setRfqVendorId] = useState('');
  const [rfqRef, setRfqRef] = useState('');
  const [rfqTotal, setRfqTotal] = useState('');
  const [rfqNotes, setRfqNotes] = useState('');

  const rfqsQ = useQuery({
    queryKey: ['procurement-rfqs', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () =>
      apiRequest<{
        items: {
          id: string;
          purchase_requisition_id: string | null;
          requisition_number?: string | null;
          vendor_id: string;
          vendor_name: string;
          vendor_quote_ref: string;
          total_amount: string | number;
          lead_time_days?: number | null;
          payment_terms_days?: number | null;
          is_selected: boolean;
          status: string;
        }[];
      }>('/api/v1/procurement/rfqs', { tenantId: activeTenantId ?? undefined }),
  });

  const addRfqMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/procurement/rfqs', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          purchase_requisition_id: rfqPrId || null,
          vendor_id: rfqVendorId,
          vendor_quote_ref: rfqRef.trim(),
          total_amount: Number(rfqTotal || 0),
          notes: rfqNotes.trim() || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['procurement-rfqs', activeTenantId] });
      pushToast('Vendor quote recorded', 'RFQ comparison updated.', 'success');
      setRfqOpen(false);
      setRfqRef('');
      setRfqTotal('');
      setRfqNotes('');
    },
    onError: (err: Error) => pushToast('Could not save quote', err.message, 'error'),
  });

  const selectRfqMut = useMutation({
    mutationFn: (rfqId: string) =>
      apiRequest(`/api/v1/procurement/rfqs/${rfqId}/select`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['procurement-rfqs', activeTenantId] });
      pushToast('Quote selected', 'Selected vendor quote for PO conversion.', 'success');
    },
    onError: (err: Error) => pushToast('Selection blocked', err.message, 'error'),
  });

  const form = useForm<CreatePurchaseRequestInput>({
    resolver: zodResolver(createPurchaseRequestSchema),
    defaultValues: { sku: '', qty: 10, reason: 'Reorder replenishment' },
  });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const onSubmit = form.handleSubmit(async (values) => {
    await createPR.mutateAsync(values);
    setOpen(false);
    form.reset();
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Procurement & Purchase Requests"
        description="Requisitions, approvals, and 3-way match checks."
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> New PR</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>PR ID</TableHead><TableHead>Requester</TableHead><TableHead>Reason</TableHead><TableHead className="text-right">Est. Total</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead></tr>
          </TableHeader>
          <TableBody>
            {data.purchaseRequests.map((pr) => (
              <TableRow key={pr.id}>
                <TableCell className="font-mono-num font-medium">{pr.id}</TableCell>
                <TableCell>{pr.requester}</TableCell>
                <TableCell className="max-w-xs truncate text-ink-secondary">{pr.reason}</TableCell>
                <TableCell className="text-right font-mono-num font-semibold">{formatINR(pr.estTotal)}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{pr.date}</TableCell>
                <TableCell><StatusBadge status={pr.status} /></TableCell>
              </TableRow>
            ))}
            {data.purchaseRequests.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">No purchase requests yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Card>
        <CardHeader><CardTitle>3-Way Match Exceptions (PO vs GRN vs Supplier Bill)</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <tr><TableHead>Bill</TableHead><TableHead>Vendor</TableHead><TableHead>PO / GRN</TableHead><TableHead className="text-right">Billed</TableHead><TableHead>Match</TableHead><TableHead>Status</TableHead></tr>
            </TableHeader>
            <TableBody>
              {data.supplierBills.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-mono-num font-medium">{b.id}</TableCell>
                  <TableCell>{b.vendor}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{b.poRef} / {b.grnRef}</TableCell>
                  <TableCell className="text-right font-mono-num">{formatINR(b.billedAmount)}</TableCell>
                  <TableCell><StatusBadge status={b.flag} /></TableCell>
                  <TableCell><StatusBadge status={b.status} /></TableCell>
                </TableRow>
              ))}
              {data.supplierBills.length === 0 && (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">No supplier bills recorded yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>RFQs &amp; Vendor Quotations Comparison</CardTitle>
          <Button
            size="sm"
            variant="secondary"
            disabled={data.vendors.length === 0}
            onClick={() => {
              setRfqVendorId(data.vendors[0]?.id ?? '');
              setRfqPrId(data.purchaseRequests[0]?.dbId ?? '');
              setRfqOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Record Vendor Quote
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Quote Ref</TableHead>
                <TableHead>PR #</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead>Lead Time</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Action</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {(rfqsQ.data?.items ?? []).map((q) => (
                <TableRow key={q.id}>
                  <TableCell className="font-mono-num font-medium">{q.vendor_quote_ref}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{q.requisition_number || '—'}</TableCell>
                  <TableCell>{q.vendor_name || q.vendor_id.slice(0, 8)}</TableCell>
                  <TableCell className="font-mono-num text-ink-muted">{q.lead_time_days ?? '—'}d</TableCell>
                  <TableCell className="text-right font-mono-num font-semibold">{formatINR(Number(q.total_amount || 0))}</TableCell>
                  <TableCell><StatusBadge status={q.status.toUpperCase()} /></TableCell>
                  <TableCell>
                    {q.is_selected ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Selected
                      </span>
                    ) : (
                      <Button size="sm" variant="secondary" disabled={selectRfqMut.isPending} onClick={() => selectRfqMut.mutate(q.id)}>
                        Select Quote
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {(rfqsQ.data?.items ?? []).length === 0 && (
                <TableRow><TableCell colSpan={7} className="py-6 text-center text-ink-muted">No vendor quotes recorded yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={rfqOpen} onClose={() => setRfqOpen(false)} title="Record Vendor Quotation">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addRfqMut.mutate();
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Vendor *</label>
            <Select className="w-full" value={rfqVendorId} onChange={(e) => setRfqVendorId(e.target.value)}>
              {data.vendors.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </Select>
          </div>
          {data.purchaseRequests.length > 0 && (
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Linked PR (optional)</label>
              <Select className="w-full" value={rfqPrId} onChange={(e) => setRfqPrId(e.target.value)}>
                <option value="">— Standalone RFQ —</option>
                {data.purchaseRequests.map((pr) => (
                  <option key={pr.dbId || pr.id} value={pr.dbId || ''}>{pr.id} · {pr.reason.slice(0, 40)}</option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Vendor Quote Ref *</label>
              <Input required value={rfqRef} onChange={(e) => setRfqRef(e.target.value)} placeholder="VQ-2026-01" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Quoted Total (INR) *</label>
              <Input required type="number" min="0" value={rfqTotal} onChange={(e) => setRfqTotal(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Commercial Terms / Notes</label>
            <Input value={rfqNotes} onChange={(e) => setRfqNotes(e.target.value)} placeholder="Delivery terms, warranty, etc." />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRfqOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={addRfqMut.isPending}>{addRfqMut.isPending ? 'Saving...' : 'Save Quote'}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Purchase Request">
        <form onSubmit={onSubmit} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Product / SKU</label>
            {data.products.length > 0 ? (
              <Select className="w-full" {...form.register('sku')}>
                {data.products.map((p) => (
                  <option key={p.sku} value={p.sku}>{p.sku} · {p.name}</option>
                ))}
              </Select>
            ) : (
              <Input {...form.register('sku')} placeholder="SKU-1001" />
            )}
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Quantity</label>
            <Input type="number" className="font-mono-num" {...form.register('qty')} />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Business Reason</label>
            <Input {...form.register('reason')} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Submit PR</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function VendorsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const [open, setOpen] = useState(false);
  const [editVendor, setEditVendor] = useState<{ id: string; name: string } | null>(null);
  const [editName, setEditName] = useState('');
  const [editLeadTime, setEditLeadTime] = useState('7');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [leadTime, setLeadTime] = useState('7');

  const updateVendorMut = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/master/vendors/${editVendor!.id}`, {
        method: 'PATCH',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ name: editName.trim(), lead_time_days: Number(editLeadTime) || 7 }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Vendor updated', 'Supplier details saved.', 'success');
      setEditVendor(null);
    },
    onError: (err: Error) => pushToast('Update failed', err.message, 'error'),
  });

  const archiveVendorMut = useMutation({
    mutationFn: (vendorId: string) =>
      apiRequest(`/api/v1/master/vendors/${vendorId}/archive`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Vendor archived', 'Supplier marked archived.', 'info');
    },
    onError: (err: Error) => pushToast('Archive failed', err.message, 'error'),
  });

  const addMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/master/vendors', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          vendor_code: code.trim(),
          name: name.trim(),
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          lead_time_days: Number(leadTime) || 7,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Vendor created', `${name} saved.`, 'success');
      setOpen(false);
      setCode('');
      setName('');
      setEmail('');
      setPhone('');
    },
    onError: (err: Error) => pushToast('Could not create vendor', err.message, 'error'),
  });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader
        title="Vendors"
        description={`${data.vendors.length} approved supplier(s).`}
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Add Vendor</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>Vendor</TableHead><TableHead>Terms</TableHead><TableHead>Open POs</TableHead><TableHead className="text-right">Payable</TableHead><TableHead>Actions</TableHead></tr>
          </TableHeader>
          <TableBody>
            {data.vendors.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-medium">{v.name}</TableCell>
                <TableCell>{v.terms}</TableCell>
                <TableCell className="font-mono-num">{v.openPOs}</TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(v.payable)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditVendor({ id: v.id, name: v.name });
                        setEditName(v.name);
                        setEditLeadTime('7');
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                    <Button size="sm" variant="ghost" disabled={archiveVendorMut.isPending} onClick={() => archiveVendorMut.mutate(v.id)}>
                      <Archive className="h-3.5 w-3.5" /> Archive
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {data.vendors.length === 0 && (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-ink-muted">No vendors yet. Click <strong>Add Vendor</strong> to create one.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={Boolean(editVendor)} onClose={() => setEditVendor(null)} title="Edit Vendor">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateVendorMut.mutate();
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Supplier Name</label>
            <Input required value={editName} onChange={(e) => setEditName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Lead Time (Days)</label>
            <Input type="number" min="0" value={editLeadTime} onChange={(e) => setEditLeadTime(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditVendor(null)}>Cancel</Button>
            <Button type="submit" disabled={updateVendorMut.isPending}>{updateVendorMut.isPending ? 'Saving...' : 'Save'}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={open} onClose={() => setOpen(false)} title="Add Vendor">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addMut.mutate();
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Vendor Code</label><Input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="VEND-001" /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Lead Time (Days)</label><Input type="number" min="0" value={leadTime} onChange={(e) => setLeadTime(e.target.value)} /></div>
          </div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Supplier Name</label><Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bharat Lighting Works" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Email</label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="sales@vendor.com" /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Phone</label><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91-..." /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={addMut.isPending}>{addMut.isPending ? 'Saving...' : 'Create Vendor'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function PurchaseOrdersPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { data: meta } = useWorkspaceMeta();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [form, setForm] = useState({ vendor_id: '', product_id: '', qty: '10', unit_price: '', expected: '' });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    const branchId = meta?.branches[0]?.id;
    const warehouseId = meta?.warehouses[0]?.id;
    if (!branchId || !warehouseId) {
      pushToast('Missing setup', 'Create a branch and warehouse before issuing a PO.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/v1/procurement/orders', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({
          branch_id: branchId,
          warehouse_id: warehouseId,
          vendor_id: form.vendor_id,
          po_number: `PO-${Date.now().toString().slice(-6)}`,
          expected_delivery_date: form.expected || null,
          items: [{ product_id: form.product_id, ordered_qty: Number(form.qty), unit_price: Number(form.unit_price) }],
        }),
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Purchase order submitted', 'PO saved and is ready for approval.', 'success');
      setOpen(false);
    } catch (err) {
      pushToast('PO blocked', err instanceof Error ? err.message : 'Check vendor, product, and permissions.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (poId: string, label: string) => {
    if (!activeTenantId) return;
    setActingId(poId);
    try {
      await apiRequest(`/api/v1/procurement/orders/${poId}/approve`, { method: 'POST', tenantId: activeTenantId });
      await qc.refetchQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('PO approved', `${label} is ready for goods receipt.`, 'success');
    } catch (err) {
      pushToast('Approval blocked', err instanceof Error ? err.message : 'Maker-checker or permission rule prevented approval.', 'error');
    } finally {
      setActingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Purchase Orders"
        description="Issued supplier orders, approval, and receipt status."
        actions={<Button onClick={() => {
          const firstVendor = data.vendors[0];
          const firstProduct = data.products[0];
          setForm({
            vendor_id: firstVendor?.id ?? '',
            product_id: firstProduct?.id ?? '',
            qty: '10',
            unit_price: String(firstProduct?.unitCost ?? 0),
            expected: '',
          });
          setOpen(true);
        }}><Plus className="h-3.5 w-3.5" /> New PO</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>PO ID</TableHead><TableHead>Vendor</TableHead><TableHead>Order Date</TableHead><TableHead>Expected</TableHead><TableHead className="text-right">Total</TableHead><TableHead>GRN</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr>
          </TableHeader>
          <TableBody>
            {data.purchaseOrders.map((p) => (
              <TableRow key={p.dbId || p.id}>
                <TableCell className="font-mono-num font-medium">{p.id}</TableCell>
                <TableCell>{p.vendor}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{p.date}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{p.expected}</TableCell>
                <TableCell className="text-right font-mono-num font-semibold">{formatINR(p.total)}</TableCell>
                <TableCell><StatusBadge status={p.grnStatus} /></TableCell>
                <TableCell><StatusBadge status={p.status} /></TableCell>
                <TableCell>
                  {['DRAFT', 'SUBMITTED'].includes(p.status) && p.dbId ? (
                    <Button size="sm" disabled={actingId === p.dbId} onClick={() => handleApprove(p.dbId!, p.id)}>Approve</Button>
                  ) : (
                    <span className="text-[11px] text-ink-muted">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {data.purchaseOrders.length === 0 && (
              <TableRow><TableCell colSpan={8} className="py-8 text-center text-ink-muted">No purchase orders issued yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Purchase Order">
        <form onSubmit={handleCreate} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Vendor</label>
            <Select className="w-full" required value={form.vendor_id} onChange={(e) => setForm({ ...form, vendor_id: e.target.value })}>
              <option value="">Select vendor...</option>
              {data.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Product</label>
            <Select className="w-full" required value={form.product_id} onChange={(e) => {
              const prod = data.products.find((p) => p.id === e.target.value);
              setForm({ ...form, product_id: e.target.value, unit_price: String(prod?.unitCost ?? form.unit_price) });
            }}>
              <option value="">Select SKU...</option>
              {data.products.filter((p) => p.id).map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Qty</label><Input type="number" min="1" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Unit Price</label><Input type="number" min="0" step="0.01" value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Expected</label><Input type="date" value={form.expected} onChange={(e) => setForm({ ...form, expected: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Submit PO'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function GoodsReceiptsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [poId, setPoId] = useState('');
  const [lines, setLines] = useState<Array<{ id: string; product_id: string; ordered_qty: number; received_qty: number; receive_now: string }>>([]);

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const receivable = data.purchaseOrders.filter((p) => p.dbId && (p.status === 'OPEN' || p.grnStatus === 'PARTIAL' || p.status === 'APPROVED'));

  const loadPo = async (id: string) => {
    setPoId(id);
    if (!activeTenantId || !id) {
      setLines([]);
      return;
    }
    try {
      const po = await apiRequest<{ purchase_order_items?: Array<{ id: string; product_id: string; ordered_qty: number | string; received_qty: number | string }> }>(`/api/v1/procurement/orders/${id}`, { tenantId: activeTenantId });
      setLines((po.purchase_order_items ?? []).map((item) => {
        const remaining = Math.max(0, Number(item.ordered_qty) - Number(item.received_qty || 0));
        return {
          id: item.id,
          product_id: item.product_id,
          ordered_qty: Number(item.ordered_qty),
          received_qty: Number(item.received_qty || 0),
          receive_now: String(remaining),
        };
      }));
    } catch (err) {
      pushToast('Could not load PO lines', err instanceof Error ? err.message : 'Select another purchase order.', 'error');
    }
  };

  const handlePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !poId) return;
    const items = lines
      .filter((ln) => Number(ln.receive_now) > 0)
      .map((ln) => ({ purchase_order_item_id: ln.id, received_qty: Number(ln.receive_now), accepted_qty: Number(ln.receive_now), rejected_qty: 0 }));
    if (items.length === 0) {
      pushToast('Nothing to receive', 'Enter a received quantity greater than zero.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/v1/procurement/goods-receipts', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({
          purchase_order_id: poId,
          grn_number: `GRN-${Date.now().toString().slice(-6)}`,
          items,
        }),
      });
      await qc.refetchQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('GRN posted', 'Accepted quantities were written to the stock ledger.', 'success');
      setOpen(false);
      setLines([]);
    } catch (err) {
      pushToast('GRN blocked', err instanceof Error ? err.message : 'PO must be approved and quantities must not exceed remaining.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Goods Receipts (GRN)"
        description="Inbound warehouse receipts matched against approved purchase orders."
        actions={<Button onClick={() => { setOpen(true); setPoId(''); setLines([]); }} disabled={receivable.length === 0}><Plus className="h-3.5 w-3.5" /> Post GRN</Button>}
      />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>GRN ID</TableHead><TableHead>PO Ref</TableHead><TableHead>Vendor</TableHead><TableHead>Warehouse</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Qty</TableHead><TableHead>Status</TableHead></tr>
          </TableHeader>
          <TableBody>
            {data.goodsReceipts.map((g) => (
              <TableRow key={g.dbId || g.id}>
                <TableCell className="font-mono-num font-medium">{g.id}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{g.poRef}</TableCell>
                <TableCell>{g.vendor}</TableCell>
                <TableCell className="font-mono-num">{g.warehouse}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{g.date}</TableCell>
                <TableCell className="text-right font-mono-num">{g.qtyReceived}</TableCell>
                <TableCell><StatusBadge status={g.status} /></TableCell>
              </TableRow>
            ))}
            {data.goodsReceipts.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-ink-muted">No goods receipts posted yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Post Goods Receipt">
        <form onSubmit={handlePost} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Approved Purchase Order</label>
            <Select className="w-full" value={poId} onChange={(e) => void loadPo(e.target.value)}>
              <option value="">Select PO...</option>
              {receivable.map((p) => <option key={p.dbId} value={p.dbId}>{p.id} · {p.vendor}</option>)}
            </Select>
          </div>
          {lines.map((ln, idx) => (
            <div key={ln.id} className="grid grid-cols-3 gap-2 rounded-md border border-border-subtle p-2">
              <div className="text-[11.5px] text-ink-muted">Ordered {ln.ordered_qty} · received {ln.received_qty}</div>
              <div className="font-mono-num text-[11.5px]">{data.products.find((p) => p.id === ln.product_id)?.sku ?? ln.product_id.slice(0, 8)}</div>
              <Input type="number" min="0" value={ln.receive_now} onChange={(e) => setLines((prev) => prev.map((row, i) => i === idx ? { ...row, receive_now: e.target.value } : row))} />
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving || !poId}>{saving ? 'Posting...' : 'Post GRN'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
