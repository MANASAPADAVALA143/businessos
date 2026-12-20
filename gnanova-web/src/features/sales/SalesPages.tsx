import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Plus, Upload } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData, useBusinessMutations } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { createLeadSchema, recordReceiptSchema, type CreateLeadInput, type RecordReceiptInput } from '@/schemas';
import type { Customer, Invoice, Lead, LeadStage } from '@/types';
import { downloadCSV, formatINR, formatNumber } from '@/lib/utils';
import { KpiCard, LoadingSkeleton, PageHeader, liveQueryFallback } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, Drawer } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const STAGES: LeadStage[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'];

interface LeadPreviewReport {
  total: number;
  valid_count: number;
  duplicate_count: number;
  invalid_count: number;
  valid_rows: Array<{ row: number; data: Record<string, unknown> }>;
  duplicate_rows: Array<{ row: number; reason: string; data: Record<string, unknown> }>;
  invalid_rows: Array<{ row: number; reason: string; data: Record<string, unknown> }>;
}

function parseLeadCsv(raw: string): Array<{ company_name: string; contact_name: string; email: string; phone: string; estimated_value: number }> {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const start = /company|contact|email/i.test(lines[0]) ? 1 : 0;
  return lines.slice(start).map((line) => {
    const parts = line.split(',').map((p) => p.trim());
    return {
      company_name: parts[0] ?? '',
      contact_name: parts[1] ?? '',
      email: parts[2] ?? '',
      phone: parts[3] ?? '',
      estimated_value: Number(parts[4] ?? 0) || 0,
    };
  });
}

export function SalesDashboardPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const activePipeline = data.leads.filter((l) => l.status !== 'LOST').reduce((s, l) => s + l.value, 0);
  const qualified = data.leads.filter((l) => ['QUALIFIED', 'PROPOSAL', 'WON'].includes(l.status)).length;
  const won = data.leads.filter((l) => l.status === 'WON').length;
  const funnelData = STAGES.map((stage) => ({
    stage,
    count: data.leads.filter((l) => l.status === stage).length,
  }));

  return (
    <div>
      <PageHeader title="Sales Dashboard" description="Live pipeline velocity, conversion metrics, and customer accounts." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Active Pipeline" value={formatINR(activePipeline)} sublabel={`${data.leads.length} leads`} to="/sales/leads" />
        <KpiCard label="Qualified Leads" value={formatNumber(qualified)} sublabel="Qualified, Proposal & Won" to="/sales/leads" />
        <KpiCard label="Conversion Rate" value={`${Math.round((won / Math.max(1, data.leads.length)) * 100)}%`} sublabel={`${won} won deals`} to="/sales/opportunities" />
        <KpiCard label="Open Quotations" value={formatNumber(data.quotations.filter((q) => q.status !== 'CONVERTED').length)} sublabel="Pending conversion" to="/sales/quotations" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Pipeline Funnel by Stage</CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funnelData} layout="vertical" margin={{ left: 16 }}>
                <XAxis type="number" allowDecimals={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                <YAxis type="category" dataKey="stage" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} width={84} />
                <Tooltip />
                <Bar dataKey="count" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Top Customers</CardTitle></CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Customer</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead className="text-right">Credit Limit</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {[...data.customers]
                  .sort((a, b) => b.creditLimit - a.creditLimit)
                  .slice(0, 6)
                  .map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell><StatusBadge status={c.classification} /></TableCell>
                      <TableCell className="text-right font-mono-num">{formatINR(c.creditLimit)}</TableCell>
                    </TableRow>
                  ))}
                {data.customers.length === 0 && (
                  <TableRow><TableCell colSpan={3} className="py-8 text-center text-ink-muted">No customers yet. Add one from the Customer Directory.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function LeadsPage({ defaultMode = 'table' }: { defaultMode?: 'table' | 'kanban' }) {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { createLead, updateLeadStage } = useBusinessMutations();
  const [mode, setMode] = useState<'table' | 'kanban'>(defaultMode);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [sortDesc, setSortDesc] = useState(true);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('company_name,contact_name,email,phone,estimated_value\n');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<LeadPreviewReport | null>(null);
  const [commitLoading, setCommitLoading] = useState(false);
  const qc = useQueryClient();

  const form = useForm<CreateLeadInput>({
    resolver: zodResolver(createLeadSchema),
    defaultValues: { company: '', contact: '', email: '', phone: '', city: 'Hyderabad', source: 'Inbound Web', priority: 'Medium', value: 150000, notes: '' },
  });

  const filtered = useMemo(() => {
    if (!data) return [];
    return data.leads
      .filter((l) => statusFilter === 'ALL' || l.status === statusFilter)
      .filter((l) => !search || `${l.id} ${l.company} ${l.contact} ${l.owner}`.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => (sortDesc ? b.value - a.value : a.value - b.value));
  }, [data, search, statusFilter, sortDesc]);

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const onSubmit = form.handleSubmit(async (values) => {
    await createLead.mutateAsync(values);
    form.reset();
    setCreateOpen(false);
  });

  const handlePreviewCsv = async () => {
    if (!activeTenantId) return;
    const parsed = parseLeadCsv(csvText);
    if (parsed.length === 0) {
      pushToast('No rows found', 'Paste at least one CSV row or load a CSV file.', 'warning');
      return;
    }
    setPreviewLoading(true);
    try {
      const res = await apiRequest<LeadPreviewReport>('/api/v1/imports/leads/preview', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ rows: parsed }),
      });
      setPreview(res);
      pushToast('Preview ready', `${res.valid_count} valid, ${res.duplicate_count} duplicate, ${res.invalid_count} invalid.`, 'info');
    } catch (err) {
      pushToast('Preview failed', err instanceof Error ? err.message : 'Unable to validate CSV rows.', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCommitCsv = async () => {
    if (!activeTenantId) return;
    const parsed = parseLeadCsv(csvText);
    if (parsed.length === 0) {
      pushToast('No rows found', 'Paste at least one CSV row or load a CSV file.', 'warning');
      return;
    }
    setCommitLoading(true);
    try {
      const res = await apiRequest<{ created_count: number; skipped_duplicates: number; skipped_invalid: number }>('/api/v1/imports/leads/commit', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ rows: parsed }),
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Leads imported', `${res.created_count} created, ${res.skipped_duplicates} duplicates skipped, ${res.skipped_invalid} invalid.`, 'success');
      setImportOpen(false);
      setPreview(null);
    } catch (err) {
      pushToast('Import failed', err instanceof Error ? err.message : 'Unable to commit CSV rows.', 'error');
    } finally {
      setCommitLoading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={mode === 'kanban' ? 'Opportunities Pipeline' : 'Lead Management'}
        description={`${filtered.length} matching records across ${data.leads.length} leads.`}
        actions={
          <>
            <div className="inline-flex overflow-hidden rounded-md border border-border-subtle">
              <button
                onClick={() => setMode('table')}
                className={`px-2.5 py-1.5 text-[12px] font-medium ${mode === 'table' ? 'bg-[var(--bg-sidebar-active)] text-brand-accent' : 'text-ink-muted'}`}
              >
                Table
              </button>
              <button
                onClick={() => setMode('kanban')}
                className={`px-2.5 py-1.5 text-[12px] font-medium ${mode === 'kanban' ? 'bg-[var(--bg-sidebar-active)] text-brand-accent' : 'text-ink-muted'}`}
              >
                Kanban
              </button>
            </div>
            <Button variant="secondary" onClick={() => { setPreview(null); setImportOpen(true); }}>
              <Upload className="h-3.5 w-3.5" /> Import Preview
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                downloadCSV(
                  'gnanova-leads.csv',
                  ['ID', 'Company', 'Contact', 'City', 'Source', 'Owner', 'Status', 'Priority', 'ValueINR'],
                  filtered.map((l) => [l.id, l.company, l.contact, l.city, l.source, l.owner, l.status, l.priority, l.value]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Create Lead
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <Input
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search company, contact, ID..."
          className="w-64"
        />
        <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="ALL">All Stages</option>
          {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      </div>

      {mode === 'kanban' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {STAGES.slice(0, 5).map((stage) => {
            const items = filtered.filter((l) => l.status === stage);
            const sum = items.reduce((s, l) => s + l.value, 0);
            return (
              <div key={stage} className="flex min-h-[400px] flex-col gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-2.5">
                <div className="flex items-center justify-between border-b border-border-subtle px-1 pb-1.5">
                  <span className="text-[11.5px] font-semibold text-ink-primary">
                    {stage} <span className="font-normal text-ink-muted">({items.length})</span>
                  </span>
                  <span className="font-mono-num text-[10.5px] text-ink-muted">{formatINR(sum)}</span>
                </div>
                {items.map((l) => (
                  <Card key={l.id} onClick={() => setSelectedLead(l)} className="cursor-pointer p-2.5 hover:border-border-strong">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono-num text-[10.5px] text-ink-muted">{l.id.slice(0, 8)}</span>
                      <StatusBadge status={l.priority} />
                    </div>
                    <div className="mt-1 text-[12.5px] font-semibold text-ink-primary">{l.company}</div>
                    <div className="text-[11px] text-ink-muted">{l.contact} · {l.owner}</div>
                    <div className="mt-2 flex items-center justify-between border-t border-border-subtle pt-2">
                      <span className="font-mono-num text-[12px] font-semibold">{formatINR(l.value)}</span>
                      <Select
                        className="h-6 px-1 text-[10.5px]"
                        value={l.status}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateLeadStage.mutate({ id: l.id, stage: e.target.value as LeadStage })}
                      >
                        {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </Select>
                    </div>
                  </Card>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>ID</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead className="cursor-pointer text-right" onClick={() => setSortDesc((v) => !v)}>
                  Est. Value {sortDesc ? '↓' : '↑'}
                </TableHead>
                <TableHead>Follow-up</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {rows.map((l) => (
                <TableRow key={l.id} className="cursor-pointer" onClick={() => setSelectedLead(l)}>
                  <TableCell className="font-mono-num text-ink-muted">{l.id.slice(0, 8)}</TableCell>
                  <TableCell>
                    <div className="font-medium text-ink-primary">{l.company}</div>
                    <div className="text-[11px] text-ink-muted">{l.contact}{l.city ? ` · ${l.city}` : ''}</div>
                  </TableCell>
                  <TableCell className="text-ink-secondary">{l.source}</TableCell>
                  <TableCell className="text-ink-secondary">{l.owner}</TableCell>
                  <TableCell><StatusBadge status={l.status} /></TableCell>
                  <TableCell><StatusBadge status={l.priority} /></TableCell>
                  <TableCell className="text-right font-mono-num font-medium">{formatINR(l.value)}</TableCell>
                  <TableCell className="font-mono-num text-[11.5px] text-ink-muted">{l.nextFollowUp}</TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={8} className="py-8 text-center text-ink-muted">No leads yet. Click <strong>Create Lead</strong> to add your first opportunity.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between border-t border-border-subtle px-4 py-2.5 text-[12px] text-ink-muted">
            <span>Page {safePage} of {totalPages} ({filtered.length} records)</span>
            <div className="flex gap-1.5">
              <Button variant="secondary" size="sm" disabled={safePage <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
              <Button variant="secondary" size="sm" disabled={safePage >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        </TableContainer>
      )}

      {/* Detail Drawer */}
      <Drawer
        open={Boolean(selectedLead)}
        onClose={() => setSelectedLead(null)}
        subtitle={selectedLead?.id}
        title={selectedLead?.company ?? ''}
      >
        {selectedLead && (
          <div className="space-y-4 text-[12.5px]">
            <div className="flex gap-2">
              <StatusBadge status={selectedLead.status} />
              <StatusBadge status={selectedLead.priority} />
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border-subtle bg-surface-subtle p-3.5">
              <div><span className="block text-[11px] text-ink-muted">Contact</span><span className="font-medium">{selectedLead.contact}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Est. Value</span><span className="font-mono-num font-semibold">{formatINR(selectedLead.value)}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Email</span><span className="break-all text-ink-secondary">{selectedLead.email || '—'}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Phone</span><span className="font-mono-num text-ink-secondary">{selectedLead.phone || '—'}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Owner</span><span>{selectedLead.owner}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Source</span><span>{selectedLead.source}</span></div>
            </div>
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold text-ink-secondary">Update Pipeline Stage</label>
              <Select
                className="w-full"
                value={selectedLead.status}
                onChange={(e) => {
                  const stage = e.target.value as LeadStage;
                  updateLeadStage.mutate({ id: selectedLead.id, stage });
                  setSelectedLead({ ...selectedLead, status: stage });
                }}
              >
                {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
            <div>
              <div className="mb-1 text-[11.5px] font-semibold text-ink-secondary">Discovery Notes</div>
              <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 text-ink-secondary">{selectedLead.notes || 'No notes recorded yet.'}</div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Create Lead Modal */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Lead">
        <form onSubmit={onSubmit} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Company Name *</label>
            <Input {...form.register('company')} placeholder="e.g. Horizon Cables Pvt Ltd" />
            {form.formState.errors.company && <p className="mt-1 text-[11px] text-red-600">{form.formState.errors.company.message}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Contact Name *</label>
              <Input {...form.register('contact')} />
              {form.formState.errors.contact && <p className="mt-1 text-[11px] text-red-600">{form.formState.errors.contact.message}</p>}
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">City *</label>
              <Input {...form.register('city')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Email</label>
              <Input type="email" {...form.register('email')} placeholder="buyer@company.com" />
              {form.formState.errors.email && <p className="mt-1 text-[11px] text-red-600">{form.formState.errors.email.message}</p>}
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Phone</label>
              <Input {...form.register('phone')} placeholder="+91 98765 43210" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Value (INR)</label>
              <Input type="number" className="font-mono-num" {...form.register('value')} />
              {form.formState.errors.value && <p className="mt-1 text-[11px] text-red-600">{form.formState.errors.value.message}</p>}
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Source</label>
              <Select className="w-full" {...form.register('source')}>
                <option>Inbound Web</option><option>Referral</option><option>Partner</option><option>LinkedIn</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Priority</label>
              <Select className="w-full" {...form.register('priority')}>
                <option value="High">High</option><option value="Medium">Medium</option><option value="Low">Low</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Notes</label>
            <Textarea rows={2} {...form.register('notes')} placeholder="Discovery context..." />
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createLead.isPending}>Save Lead</Button>
          </div>
        </form>
      </Dialog>

      {/* CSV Import Duplicate Preview Modal */}
      <Dialog open={importOpen} onClose={() => setImportOpen(false)} title="Lead CSV Duplicate Preview">
        <div className="space-y-3 text-[12.5px]">
          <div className="flex items-center justify-between">
            <span className="text-ink-muted">Checks email and company duplicates against existing leads.</span>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border-subtle px-2.5 text-[11.5px] font-medium hover:bg-surface-subtle">
              <Upload className="h-3 w-3" /> Load CSV
              <input
                type="file"
                accept=".csv,.txt"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) setCsvText(await file.text());
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <Textarea
            rows={4}
            className="font-mono-num text-[11.5px]"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="company_name,contact_name,email,phone,estimated_value"
          />
          {preview && (
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-3 text-center">
              <div><div className="text-[11px] text-ink-muted">Valid</div><div className="font-mono-num text-[16px] font-semibold text-emerald-600">{preview.valid_count}</div></div>
              <div><div className="text-[11px] text-ink-muted">Duplicate</div><div className="font-mono-num text-[16px] font-semibold text-amber-600">{preview.duplicate_count}</div></div>
              <div><div className="text-[11px] text-ink-muted">Invalid</div><div className="font-mono-num text-[16px] font-semibold text-red-600">{preview.invalid_count}</div></div>
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button type="button" variant="secondary" onClick={() => setImportOpen(false)}>Close</Button>
            <Button variant="secondary" onClick={handlePreviewCsv} disabled={previewLoading}>
              {previewLoading ? 'Checking...' : 'Run Duplicate Check'}
            </Button>
            <Button onClick={handleCommitCsv} disabled={commitLoading || !preview || preview.valid_count === 0}>
              {commitLoading ? 'Importing...' : 'Import Valid Rows'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

export function CustomersPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Customer | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    customer_code: '',
    name: '',
    email: '',
    phone: '',
    tax_id: '',
    credit_limit: '250000',
    payment_terms_days: '30',
  });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const list = data.customers.filter((c) => !search || `${c.id} ${c.name} ${c.city}`.toLowerCase().includes(search.toLowerCase()));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/master/customers', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({
          customer_code: form.customer_code.trim().toUpperCase(),
          name: form.name.trim(),
          email: form.email.trim() || null,
          phone: form.phone.trim() || null,
          tax_id: form.tax_id.trim() || null,
          credit_limit: Number(form.credit_limit || 0),
          payment_terms_days: Number(form.payment_terms_days || 30),
        }),
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Customer added', `${form.name} saved.`, 'success');
      setAddOpen(false);
      setForm({ customer_code: '', name: '', email: '', phone: '', tax_id: '', credit_limit: '250000', payment_terms_days: '30' });
    } catch (err) {
      pushToast('Failed to add customer', err instanceof Error ? err.message : 'Check permissions and unique code.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Customer Directory"
        description={`${data.customers.length} B2B accounts with credit limits and receivables tracking.`}
        actions={<Button onClick={() => setAddOpen(true)}><Plus className="h-3.5 w-3.5" /> Add Customer</Button>}
      />
      <div className="mb-4"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customer, city, ID..." className="w-72" /></div>
      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>ID</TableHead><TableHead>Customer</TableHead><TableHead>Tier</TableHead>
              <TableHead className="text-right">Credit Limit</TableHead><TableHead className="text-right">Outstanding</TableHead>
              <TableHead className="text-right">Total Value</TableHead><TableHead>Status</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {list.map((c) => (
              <TableRow key={c.id} className="cursor-pointer" onClick={() => setSelected(c)}>
                <TableCell className="font-mono-num text-ink-muted">{c.id.slice(0, 8)}</TableCell>
                <TableCell><div className="font-medium">{c.name}</div><div className="text-[11px] text-ink-muted">{c.gstin}</div></TableCell>
                <TableCell><StatusBadge status={c.classification} /></TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(c.creditLimit)}</TableCell>
                <TableCell className={`text-right font-mono-num ${c.outstanding > 0 ? 'font-medium text-amber-700' : ''}`}>{formatINR(c.outstanding)}</TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(c.totalPurchases)}</TableCell>
                <TableCell><StatusBadge status={c.status} /></TableCell>
              </TableRow>
            ))}
            {list.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-ink-muted">No customers yet. Click <strong>Add Customer</strong> to create your first account.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} subtitle={selected?.id} title={selected?.name ?? ''}>
        {selected && (
          <div className="space-y-4 text-[12.5px]">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border-subtle bg-surface-subtle p-3.5">
              <div><span className="block text-[11px] text-ink-muted">Contact</span><span className="font-medium">{selected.contact}</span></div>
              <div><span className="block text-[11px] text-ink-muted">GSTIN</span><span className="font-mono-num">{selected.gstin}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Credit Limit</span><span className="font-mono-num font-semibold">{formatINR(selected.creditLimit)}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Outstanding</span><span className="font-mono-num font-semibold text-amber-700">{formatINR(selected.outstanding)}</span></div>
            </div>
            <div>
              <div className="mb-2 font-semibold">Linked Invoices</div>
              {data.invoices.filter((i) => i.customer === selected.name).map((i) => (
                <div key={i.id} className="mb-2 flex items-center justify-between rounded border border-border-subtle bg-surface-subtle p-2.5">
                  <div><span className="font-mono-num font-medium">{i.id}</span> · <span className="text-ink-muted">Due {i.dueDate}</span></div>
                  <div className="flex items-center gap-2"><span className="font-mono-num">{formatINR(i.balance)}</span><StatusBadge status={i.status} /></div>
                </div>
              ))}
              {data.invoices.filter((i) => i.customer === selected.name).length === 0 && (
                <div className="text-[12px] text-ink-muted">No invoices linked to this customer yet.</div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Add Customer">
        <form onSubmit={handleAdd} className="space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Customer Code *</label>
              <Input required value={form.customer_code} onChange={(e) => setForm({ ...form, customer_code: e.target.value })} placeholder="CUST-001" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">GSTIN / Tax ID</label>
              <Input value={form.tax_id} onChange={(e) => setForm({ ...form, tax_id: e.target.value })} placeholder="27AABCU9603R1ZM" />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Company Name *</label>
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Meridian Electricals Pvt Ltd" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Email</label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="accounts@company.com" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Phone</label>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98765 43210" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Credit Limit (INR)</label>
              <Input type="number" min="0" className="font-mono-num" value={form.credit_limit} onChange={(e) => setForm({ ...form, credit_limit: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Payment Terms (Days)</label>
              <Input type="number" min="0" max="365" className="font-mono-num" value={form.payment_terms_days} onChange={(e) => setForm({ ...form, payment_terms_days: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Customer'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function QuotationsPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { convertQuote } = useBusinessMutations();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  return (
    <div>
      <PageHeader title="Quotations" description="Draft, submitted, approved, and converted sales quotes." />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Quote ID</TableHead><TableHead>Customer</TableHead><TableHead>Owner</TableHead>
              <TableHead>Valid Until</TableHead><TableHead className="text-right">Subtotal</TableHead>
              <TableHead className="text-right">GST (18%)</TableHead><TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead><TableHead>Action</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {data.quotations.map((q) => (
              <TableRow key={q.id}>
                <TableCell className="font-mono-num font-medium">{q.id}</TableCell>
                <TableCell>{q.customer}</TableCell>
                <TableCell className="text-ink-secondary">{q.owner}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{q.validUntil}</TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(q.subtotal)}</TableCell>
                <TableCell className="text-right font-mono-num text-ink-muted">{formatINR(q.tax)}</TableCell>
                <TableCell className="text-right font-mono-num font-semibold">{formatINR(q.total)}</TableCell>
                <TableCell><StatusBadge status={q.status} /></TableCell>
                <TableCell>
                  {q.status === 'APPROVED' ? (
                    <Button size="sm" onClick={() => convertQuote.mutate(q.dbId || q.id)}>Convert to SO</Button>
                  ) : (
                    <span className="text-[11px] text-ink-muted">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {data.quotations.length === 0 && (
              <TableRow><TableCell colSpan={9} className="py-8 text-center text-ink-muted">No quotations created yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function SalesOrdersPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  return (
    <div>
      <PageHeader title="Sales Orders" description="Stock reservation, fulfilment progress, and invoice linkage." />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Order ID</TableHead><TableHead>Quote Ref</TableHead><TableHead>Customer</TableHead>
              <TableHead>Warehouse</TableHead><TableHead>Stock</TableHead><TableHead>Fulfilment</TableHead>
              <TableHead className="text-right">Total</TableHead><TableHead>Status</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {data.salesOrders.map((o) => (
              <TableRow key={o.id}>
                <TableCell className="font-mono-num font-medium">{o.id}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{o.quoteRef}</TableCell>
                <TableCell>{o.customer}</TableCell>
                <TableCell className="font-mono-num text-ink-secondary">{o.warehouse}</TableCell>
                <TableCell><StatusBadge status={o.stockStatus} /></TableCell>
                <TableCell><StatusBadge status={o.fulfilment} /></TableCell>
                <TableCell className="text-right font-mono-num font-semibold">{formatINR(o.total)}</TableCell>
                <TableCell><StatusBadge status={o.status} /></TableCell>
              </TableRow>
            ))}
            {data.salesOrders.length === 0 && (
              <TableRow><TableCell colSpan={8} className="py-8 text-center text-ink-muted">No sales orders yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function InvoicesPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { recordReceipt } = useBusinessMutations();
  const [activeInv, setActiveInv] = useState<Invoice | null>(null);
  const form = useForm<RecordReceiptInput>({ resolver: zodResolver(recordReceiptSchema) });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const onSubmit = form.handleSubmit(async (values) => {
    if (!activeInv) return;
    await recordReceipt.mutateAsync({ invoiceId: activeInv.dbId || activeInv.id, amount: values.amount });
    setActiveInv(null);
  });

  return (
    <div>
      <PageHeader title="Invoices & Accounts Receivable" description="Customer invoice ageing and receipt recording against open balances." />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Invoice</TableHead><TableHead>Customer</TableHead><TableHead>Due Date</TableHead>
              <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Balance Due</TableHead>
              <TableHead>Status</TableHead><TableHead>Action</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {data.invoices.map((i) => (
              <TableRow key={i.id}>
                <TableCell className="font-mono-num font-medium">{i.id}</TableCell>
                <TableCell>{i.customer}</TableCell>
                <TableCell className={`font-mono-num ${i.status === 'OVERDUE' ? 'font-medium text-red-600' : 'text-ink-muted'}`}>{i.dueDate}</TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(i.total)}</TableCell>
                <TableCell className="text-right font-mono-num font-semibold">{formatINR(i.balance)}</TableCell>
                <TableCell><StatusBadge status={i.status} /></TableCell>
                <TableCell>
                  {i.balance > 0 ? (
                    <Button variant="secondary" size="sm" onClick={() => { setActiveInv(i); form.reset({ amount: i.balance }); }}>
                      Record Receipt
                    </Button>
                  ) : (
                    <span className="text-[11px] text-ink-muted">Settled</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {data.invoices.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-ink-muted">No customer invoices issued yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={Boolean(activeInv)} onClose={() => setActiveInv(null)} title={`Record Receipt · ${activeInv?.id ?? ''}`}>
        <form onSubmit={onSubmit} className="space-y-3 text-[12.5px]">
          <p className="text-ink-muted">Allocate receipt against open balance of <strong className="font-mono-num text-ink-primary">{formatINR(activeInv?.balance ?? 0)}</strong>.</p>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Amount (INR)</label>
            <Input type="number" className="font-mono-num" {...form.register('amount')} />
            {form.formState.errors.amount && <p className="mt-1 text-[11px] text-red-600">{form.formState.errors.amount.message}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setActiveInv(null)}>Cancel</Button>
            <Button type="submit">Confirm Receipt</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function FollowUpsPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const openLeads = data.leads.filter((l) => !['WON', 'LOST'].includes(l.status)).slice(0, 20);
  return (
    <div>
      <PageHeader title="Follow-ups" description="Upcoming customer and lead activities." />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>Lead</TableHead><TableHead>Company</TableHead><TableHead>Owner</TableHead><TableHead>Next Follow-up</TableHead><TableHead>Stage</TableHead><TableHead>Priority</TableHead></tr>
          </TableHeader>
          <TableBody>
            {openLeads.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="font-mono-num text-ink-muted">{l.id.slice(0, 8)}</TableCell>
                <TableCell className="font-medium">{l.company}</TableCell>
                <TableCell>{l.owner}</TableCell>
                <TableCell className="font-mono-num">{l.nextFollowUp}</TableCell>
                <TableCell><StatusBadge status={l.status} /></TableCell>
                <TableCell><StatusBadge status={l.priority} /></TableCell>
              </TableRow>
            ))}
            {openLeads.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">No open follow-ups scheduled.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
