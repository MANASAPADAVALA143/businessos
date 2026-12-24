import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Archive, Download, Pencil, Plus, Upload, UserCheck } from 'lucide-react';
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
const STAGE_WEIGHTS: Record<LeadStage, number> = {
  NEW: 0.1,
  CONTACTED: 0.25,
  QUALIFIED: 0.5,
  PROPOSAL: 0.75,
  WON: 1,
  LOST: 0,
};

interface LeadPreviewReport {
  total: number;
  valid_count: number;
  duplicate_count: number;
  invalid_count: number;
  valid_rows: Array<{ row: number; data: Record<string, unknown> }>;
  duplicate_rows: Array<{ row: number; reason: string; data: Record<string, unknown> }>;
  invalid_rows: Array<{ row: number; reason: string; data: Record<string, unknown> }>;
}

function splitCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseLeadCsv(raw: string): Array<{
  company_name: string;
  contact_name: string;
  email: string;
  phone: string;
  estimated_value: number;
  address_line1?: string;
  city?: string;
  state_region?: string;
  postal_code?: string;
}> {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const firstParts = splitCsvRow(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
  const hasHeader = firstParts.some((h) => /company|contact|email|address|city/.test(h));
  const dataLines = hasHeader ? lines.slice(1) : lines;

  const findCol = (parts: string[], aliases: string[], fallbackIdx?: number) => {
    if (hasHeader) {
      const idx = firstParts.findIndex((h) => aliases.includes(h));
      if (idx >= 0) return parts[idx] ?? '';
      return '';
    }
    return fallbackIdx !== undefined ? (parts[fallbackIdx] ?? '') : '';
  };

  return dataLines.map((line) => {
    const parts = splitCsvRow(line);
    const valStr = findCol(parts, ['estimated_value', 'value', 'amount', 'deal_value'], 4);
    return {
      company_name: findCol(parts, ['company_name', 'company', 'account'], 0),
      contact_name: findCol(parts, ['contact_name', 'contact', 'name'], 1),
      email: findCol(parts, ['email', 'work_email'], 2),
      phone: findCol(parts, ['phone', 'mobile', 'contact_number'], 3),
      estimated_value: Number(valStr.replace(/[^0-9.-]/g, '')) || 0,
      address_line1: findCol(parts, ['address_line1', 'address', 'shipping_address', 'street'], 5) || undefined,
      city: findCol(parts, ['city', 'town'], 6) || undefined,
      state_region: findCol(parts, ['state_region', 'state', 'region'], 7) || undefined,
      postal_code: findCol(parts, ['postal_code', 'pincode', 'pin', 'zip', 'zip_code'], 8) || undefined,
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
  const monthPrefix = new Date().toISOString().slice(0, 7);
  const monthlyRevenue = data.invoices
    .filter((i) => (i.date ?? '').startsWith(monthPrefix))
    .reduce((s, i) => s + i.total, 0);
  const overdueInvoices = data.invoices.filter((i) => i.status === 'OVERDUE').length;
  const revenueByCustomer = data.invoices.reduce<Record<string, number>>((acc, inv) => {
    acc[inv.customer] = (acc[inv.customer] || 0) + inv.total;
    return acc;
  }, {});
  const funnelData = STAGES.map((stage) => ({
    stage,
    count: data.leads.filter((l) => l.status === stage).length,
  }));

  return (
    <div>
      <PageHeader title="Sales Dashboard" description="Live pipeline velocity, revenue performance, conversion metrics, and customer accounts." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-6">
        <KpiCard label="Total Leads" value={formatNumber(data.leads.length)} sublabel={`${qualified} qualified`} to="/sales/leads" />
        <KpiCard label="Active Pipeline" value={formatINR(activePipeline)} sublabel="Open deal value" to="/sales/opportunities" />
        <KpiCard label="Monthly Revenue" value={formatINR(monthlyRevenue)} sublabel="Invoiced this month" to="/sales/invoices" />
        <KpiCard label="Conversion Rate" value={`${Math.round((won / Math.max(1, data.leads.length)) * 100)}%`} sublabel={`${won} won deals`} to="/sales/opportunities" />
        <KpiCard label="Open Quotations" value={formatNumber(data.quotations.filter((q) => q.status !== 'CONVERTED').length)} sublabel="Pending conversion" to="/sales/quotations" />
        <KpiCard label="Overdue Invoices" value={formatNumber(overdueInvoices)} sublabel="Follow-up required" trend={overdueInvoices > 0 ? 'Action' : 'Clear'} trendPositive={overdueInvoices === 0} to="/sales/invoices" />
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
          <CardHeader><CardTitle>Top Customers by Revenue</CardTitle></CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Customer</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead className="text-right">Invoiced Revenue</TableHead>
                  <TableHead className="text-right">Credit Limit</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {[...data.customers]
                  .sort((a, b) => (revenueByCustomer[b.name] || 0) - (revenueByCustomer[a.name] || 0) || b.creditLimit - a.creditLimit)
                  .slice(0, 6)
                  .map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell><StatusBadge status={c.classification} /></TableCell>
                      <TableCell className="text-right font-mono-num font-medium">{formatINR(revenueByCustomer[c.name] || 0)}</TableCell>
                      <TableCell className="text-right font-mono-num text-ink-muted">{formatINR(c.creditLimit)}</TableCell>
                    </TableRow>
                  ))}
                {data.customers.length === 0 && (
                  <TableRow><TableCell colSpan={4} className="py-8 text-center text-ink-muted">No customers yet. Add one from the Customer Directory.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function LeadsPage({ defaultMode = 'table', view = 'leads' }: { defaultMode?: 'table' | 'board'; view?: 'leads' | 'pipeline' }) {
  const navigate = useNavigate();
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { createLead, updateLeadStage } = useBusinessMutations();
  const [mode, setMode] = useState<'table' | 'board'>(defaultMode);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [leadFocus, setLeadFocus] = useState<'ALL' | 'NEW' | 'PRIORITY' | 'UNQUALIFIED'>('ALL');
  const [showLost, setShowLost] = useState(false);
  const [sortMode, setSortMode] = useState<'newest' | 'value-desc' | 'value-asc'>('newest');
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [editingLead, setEditingLead] = useState(false);
  const [leadPatch, setLeadPatch] = useState({ company: '', contact: '', email: '', phone: '', value: '0', notes: '' });
  const [savingLeadEdit, setSavingLeadEdit] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const leadSourcesQ = useQuery({
    queryKey: ['sales-lead-sources', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: Array<{ id: string; name: string }> }>('/api/v1/sales/lead-sources', { tenantId: activeTenantId ?? undefined }),
  });

  const handleSaveLeadEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !selectedLead) return;
    setSavingLeadEdit(true);
    try {
      await apiRequest(`/api/v1/sales/leads/${selectedLead.id}`, {
        method: 'PATCH',
        tenantId: activeTenantId,
        body: JSON.stringify({
          company_name: leadPatch.company.trim() || undefined,
          contact_name: leadPatch.contact.trim() || undefined,
          email: leadPatch.email.trim() || null,
          phone: leadPatch.phone.trim() || null,
          estimated_value: Number(leadPatch.value) || 0,
          notes: leadPatch.notes.trim() || null,
        }),
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      setSelectedLead({
        ...selectedLead,
        company: leadPatch.company.trim() || selectedLead.company,
        contact: leadPatch.contact.trim() || selectedLead.contact,
        email: leadPatch.email.trim(),
        phone: leadPatch.phone.trim(),
        value: Number(leadPatch.value) || 0,
        notes: leadPatch.notes.trim(),
      });
      setEditingLead(false);
      pushToast('Lead updated', 'Changes saved and audited.', 'success');
    } catch (err) {
      pushToast('Update failed', err instanceof Error ? err.message : 'Unable to save lead changes.', 'error');
    } finally {
      setSavingLeadEdit(false);
    }
  };
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('company_name,contact_name,email,phone,estimated_value,address_line1,city,state_region,postal_code\n');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<LeadPreviewReport | null>(null);
  const [commitLoading, setCommitLoading] = useState(false);
  const [convertingLead, setConvertingLead] = useState(false);
  const qc = useQueryClient();

  const isPipeline = view === 'pipeline';

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode, view]);

  const handleConvertLead = async (leadId: string) => {
    if (!activeTenantId) return;
    setConvertingLead(true);
    try {
      const res = await apiRequest<{ customer?: { name?: string }; reused_existing?: boolean }>(
        `/api/v1/sales/leads/${leadId}/convert`,
        { method: 'POST', tenantId: activeTenantId },
      );
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast(
        res.reused_existing ? 'Linked to existing customer' : 'Converted to customer',
        `${res.customer?.name || 'Customer'} ready in Customer Directory.`,
        'success',
      );
      if (selectedLead) setSelectedLead({ ...selectedLead, status: 'WON' });
    } catch (err) {
      pushToast('Conversion failed', err instanceof Error ? err.message : 'Unable to convert lead.', 'error');
    } finally {
      setConvertingLead(false);
    }
  };

  const form = useForm<CreateLeadInput>({
    resolver: zodResolver(createLeadSchema),
    defaultValues: { company: '', contact: '', email: '', phone: '', city: 'Hyderabad', source: 'Inbound Web', priority: 'Medium', value: 150000, notes: '' },
  });

  const filtered = useMemo(() => {
    if (!data) return [];
    const list = data.leads
      .filter((l) => statusFilter === 'ALL' || l.status === statusFilter)
      .filter((l) => {
        if (isPipeline || leadFocus === 'ALL') return true;
        if (leadFocus === 'NEW') return l.status === 'NEW';
        if (leadFocus === 'PRIORITY') return l.priority === 'High' || String(l.priority) === 'Urgent';
        return l.status === 'NEW' || l.status === 'CONTACTED';
      })
      .filter((l) => !search || `${l.id} ${l.company} ${l.contact} ${l.owner}`.toLowerCase().includes(search.toLowerCase()));

    if (sortMode === 'value-desc') return [...list].sort((a, b) => b.value - a.value);
    if (sortMode === 'value-asc') return [...list].sort((a, b) => a.value - b.value);
    return list;
  }, [data, isPipeline, leadFocus, search, statusFilter, sortMode]);

  const metrics = useMemo(() => {
    const all = data?.leads ?? [];
    const newLeads = all.filter((l) => l.status === 'NEW');
    const contactedLeads = all.filter((l) => l.status === 'CONTACTED');
    const priorityLeads = all.filter((l) => l.priority === 'High' || String(l.priority) === 'Urgent');
    const openDeals = all.filter((l) => l.status !== 'WON' && l.status !== 'LOST');
    const wonDeals = all.filter((l) => l.status === 'WON');
    const lostDeals = all.filter((l) => l.status === 'LOST');
    const weightedForecast = all.reduce((sum, l) => sum + l.value * (STAGE_WEIGHTS[l.status] ?? 0), 0);
    const closedTotal = wonDeals.length + lostDeals.length;
    const winRate = closedTotal > 0 ? Math.round((wonDeals.length / closedTotal) * 100) : Math.round((wonDeals.length / Math.max(1, all.length)) * 100);
    return {
      totalCount: all.length,
      newCount: newLeads.length,
      newValue: newLeads.reduce((s, l) => s + l.value, 0),
      contactedCount: contactedLeads.length,
      contactedValue: contactedLeads.reduce((s, l) => s + l.value, 0),
      priorityCount: priorityLeads.length,
      openValue: openDeals.reduce((s, l) => s + l.value, 0),
      openCount: openDeals.length,
      weightedForecast,
      winRate,
      wonCount: wonDeals.length,
      wonValue: wonDeals.reduce((s, l) => s + l.value, 0),
    };
  }, [data]);

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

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

  const boardStages = showLost ? STAGES : STAGES.slice(0, 5);

  return (
    <div>
      <PageHeader
        title={isPipeline ? 'Opportunities Pipeline' : 'Lead Management'}
        description={
          isPipeline
            ? `Stage-by-stage deal board & weighted revenue forecast (${filtered.length} deals).`
            : `Capture, import, qualify and schedule follow-ups (${filtered.length} of ${data.leads.length} leads).`
        }
        actions={
          <>
            {isPipeline ? (
              <>
                <div className="inline-flex overflow-hidden rounded-md border border-border-subtle">
                  <button
                    onClick={() => setMode('board')}
                    className={`px-2.5 py-1.5 text-[12px] font-medium ${mode === 'board' ? 'bg-[var(--bg-sidebar-active)] text-brand-accent' : 'text-ink-muted'}`}
                  >
                    Stage Board
                  </button>
                  <button
                    onClick={() => setMode('table')}
                    className={`px-2.5 py-1.5 text-[12px] font-medium ${mode === 'table' ? 'bg-[var(--bg-sidebar-active)] text-brand-accent' : 'text-ink-muted'}`}
                  >
                    List
                  </button>
                </div>
                <Button variant={showLost ? 'default' : 'secondary'} onClick={() => setShowLost((v) => !v)}>
                  {showLost ? 'Hide Lost' : 'Show Lost'}
                </Button>
              </>
            ) : (
              <Button variant="secondary" onClick={() => { setPreview(null); setImportOpen(true); }}>
                <Upload className="h-3.5 w-3.5" /> Import Preview
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() =>
                downloadCSV(
                  isPipeline ? 'gnanova-pipeline.csv' : 'gnanova-leads.csv',
                  ['ID', 'Company', 'Contact', 'City', 'Source', 'Owner', 'Status', 'Priority', 'ValueINR'],
                  filtered.map((l) => [l.id, l.company, l.contact, l.city, l.source, l.owner, l.status, l.priority, l.value]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> {isPipeline ? 'New Opportunity' : 'Create Lead'}
            </Button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isPipeline ? (
          <>
            <KpiCard label="Open Pipeline" value={formatINR(metrics.openValue)} sublabel={`${metrics.openCount} active deals`} />
            <KpiCard label="Weighted Forecast" value={formatINR(Math.round(metrics.weightedForecast))} sublabel="Stage-probability weighted" />
            <KpiCard label="Win Rate" value={`${metrics.winRate}%`} sublabel={`${metrics.wonCount} won deals`} />
            <KpiCard label="Closed Won" value={formatINR(metrics.wonValue)} sublabel="Ready for quotation & orders" />
          </>
        ) : (
          <>
            <KpiCard label="Total Leads" value={formatNumber(metrics.totalCount)} sublabel="All captured inquiries" />
            <KpiCard label="New / Uncontacted" value={formatNumber(metrics.newCount)} sublabel={formatINR(metrics.newValue)} />
            <KpiCard label="In Contact" value={formatNumber(metrics.contactedCount)} sublabel={formatINR(metrics.contactedValue)} />
            <KpiCard label="High / Urgent" value={formatNumber(metrics.priorityCount)} sublabel="Needs immediate follow-up" />
          </>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search company, contact, ID..."
          className="w-64"
        />
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="ALL">All Stages</option>
          {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
        {!isPipeline && (
          <div className="flex flex-wrap gap-1.5">
            {([
              ['ALL', 'All Leads'],
              ['NEW', 'New Only'],
              ['UNQUALIFIED', 'Needs Qualification'],
              ['PRIORITY', 'High / Urgent'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLeadFocus(key)}
                className={`rounded-md border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${leadFocus === key
                    ? 'border-brand-accent bg-brand-soft text-brand-accent'
                    : 'border-border-subtle bg-surface text-ink-secondary hover:bg-surface-subtle'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {isPipeline && mode === 'board' ? (
        <div className={`grid grid-cols-1 gap-3 md:grid-cols-3 ${showLost ? 'xl:grid-cols-6' : 'xl:grid-cols-5'}`}>
          {boardStages.map((stage) => {
            const items = filtered.filter((l) => l.status === stage);
            const sum = items.reduce((s, l) => s + l.value, 0);
            const pct = Math.round((STAGE_WEIGHTS[stage] ?? 0) * 100);
            return (
              <div key={stage} className="flex min-h-[400px] flex-col gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-2.5">
                <div className="flex items-center justify-between gap-1 border-b border-border-subtle px-1 pb-1.5">
                  <span className="truncate text-[11.5px] font-semibold text-ink-primary">
                    {stage} <span className="font-normal text-ink-muted">({items.length} · {pct}%)</span>
                  </span>
                  <span className="shrink-0 font-mono-num text-[10.5px] text-ink-muted">{formatINR(sum)}</span>
                </div>
                {items.map((l) => (
                  <Card key={l.id} onClick={() => setSelectedLead(l)} className="cursor-pointer p-2.5 hover:border-border-strong">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono-num text-[10.5px] text-ink-muted">{l.id.slice(0, 8)}</span>
                      <StatusBadge status={l.priority} />
                    </div>
                    <div className="mt-1 text-[12.5px] font-semibold text-ink-primary">{l.company}</div>
                    <div className="text-[11px] text-ink-muted">{l.contact} · {l.owner}</div>
                    <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-border-subtle pt-2">
                      <span className="shrink-0 font-mono-num text-[12px] font-semibold">{formatINR(l.value)}</span>
                      <Select
                        className="h-7 min-w-0 max-w-[116px] py-0 px-1.5 text-[11px] leading-tight"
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
          <div className="max-h-[600px] overflow-y-auto">
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>ID</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead
                    className="cursor-pointer text-right"
                    onClick={() => setSortMode((m) => (m === 'newest' ? 'value-desc' : m === 'value-desc' ? 'value-asc' : 'newest'))}
                    title="Click to toggle sort by Est. Value or Newest"
                  >
                    Est. Value {sortMode === 'value-desc' ? '↓' : sortMode === 'value-asc' ? '↑' : ''}
                  </TableHead>
                  <TableHead>Follow-up</TableHead>
                  {!isPipeline && <TableHead className="text-right">Action</TableHead>}
                </tr>
              </TableHeader>
              <TableBody>
                {filtered.map((l) => (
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
                    {!isPipeline && (
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        {(l.status === 'NEW' || l.status === 'CONTACTED') ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => updateLeadStage.mutate({ id: l.id, stage: 'QUALIFIED' })}
                          >
                            Qualify →
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => navigate('/sales/opportunities')}
                          >
                            In Pipeline
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
                {filtered.length === 0 && (
                  <TableRow><TableCell colSpan={isPipeline ? 8 : 9} className="py-8 text-center text-ink-muted">No leads match your filters. Click <strong>Create Lead</strong> to add one.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between border-t border-border-subtle px-4 py-2.5 text-[12px] text-ink-muted">
            <span>{filtered.length} records (scroll to view all)</span>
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
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-ink-secondary">Discovery Notes</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setLeadPatch({
                      company: selectedLead.company,
                      contact: selectedLead.contact,
                      email: selectedLead.email || '',
                      phone: selectedLead.phone || '',
                      value: String(selectedLead.value ?? 0),
                      notes: selectedLead.notes || '',
                    });
                    setEditingLead((v) => !v);
                  }}
                >
                  <Pencil className="h-3 w-3" /> {editingLead ? 'Close Edit' : 'Edit Lead'}
                </Button>
              </div>
              {editingLead ? (
                <form onSubmit={handleSaveLeadEdit} className="space-y-2 rounded-lg border border-border-strong bg-surface p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-0.5 block text-[11px] text-ink-muted">Company</label>
                      <Input value={leadPatch.company} onChange={(e) => setLeadPatch({ ...leadPatch, company: e.target.value })} />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[11px] text-ink-muted">Contact</label>
                      <Input value={leadPatch.contact} onChange={(e) => setLeadPatch({ ...leadPatch, contact: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-0.5 block text-[11px] text-ink-muted">Email</label>
                      <Input type="email" value={leadPatch.email} onChange={(e) => setLeadPatch({ ...leadPatch, email: e.target.value })} />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[11px] text-ink-muted">Phone</label>
                      <Input value={leadPatch.phone} onChange={(e) => setLeadPatch({ ...leadPatch, phone: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[11px] text-ink-muted">Est. Value (INR)</label>
                    <Input type="number" min="0" value={leadPatch.value} onChange={(e) => setLeadPatch({ ...leadPatch, value: e.target.value })} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[11px] text-ink-muted">Notes</label>
                    <Textarea rows={2} value={leadPatch.notes} onChange={(e) => setLeadPatch({ ...leadPatch, notes: e.target.value })} />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <Button type="button" size="sm" variant="secondary" onClick={() => setEditingLead(false)}>Cancel</Button>
                    <Button type="submit" size="sm" disabled={savingLeadEdit}>{savingLeadEdit ? 'Saving...' : 'Save Lead'}</Button>
                  </div>
                </form>
              ) : (
                <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 text-ink-secondary">{selectedLead.notes || 'No notes recorded yet.'}</div>
              )}
            </div>
            {(leadSourcesQ.data?.items?.length ?? 0) > 0 && (
              <div className="text-[11px] text-ink-muted">
                Tenant lead sources active: {leadSourcesQ.data?.items.map((s) => s.name).join(', ')}
              </div>
            )}
            <div className="space-y-2 border-t border-border-subtle pt-3">
              <Button
                className="w-full"
                variant="secondary"
                disabled={convertingLead || selectedLead.status === 'WON'}
                onClick={() => handleConvertLead(selectedLead.id)}
              >
                <UserCheck className="h-3.5 w-3.5" />
                {selectedLead.status === 'WON' ? 'Already Converted' : convertingLead ? 'Converting...' : 'Convert to Customer (No Duplicates)'}
              </Button>
              {(selectedLead.status === 'QUALIFIED' || selectedLead.status === 'PROPOSAL' || selectedLead.status === 'WON') && (
                <Button className="w-full" variant="ghost" onClick={() => navigate('/sales/quotations')}>
                  Create Quotation →
                </Button>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Create Lead / Opportunity Modal */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title={isPipeline ? 'New Opportunity' : 'Create Lead'}>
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
            placeholder="company_name,contact_name,email,phone,estimated_value,address_line1,city,state_region,postal_code"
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
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', credit_limit: '0', tax_id: '', address_line1: '', city: '', state_region: '', postal_code: '' });
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    customer_code: '',
    name: '',
    email: '',
    phone: '',
    tax_id: '',
    credit_limit: '250000',
    payment_terms_days: '30',
    address_line1: '',
    city: '',
    state_region: '',
    postal_code: '',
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
          address_line1: form.address_line1.trim() || null,
          city: form.city.trim() || null,
          state_region: form.state_region.trim() || null,
          postal_code: form.postal_code.trim() || null,
        }),
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Customer added', `${form.name} saved.`, 'success');
      setAddOpen(false);
      setForm({ customer_code: '', name: '', email: '', phone: '', tax_id: '', credit_limit: '250000', payment_terms_days: '30', address_line1: '', city: '', state_region: '', postal_code: '' });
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
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                downloadCSV(
                  'customers-export.csv',
                  ['ID', 'Name', 'GSTIN', 'Contact', 'Credit Limit', 'Outstanding', 'Status'],
                  list.map((c) => [
                    c.id,
                    c.name,
                    c.gstin,
                    c.contact,
                    c.creditLimit,
                    c.outstanding,
                    c.status,
                  ]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button onClick={() => setAddOpen(true)}><Plus className="h-3.5 w-3.5" /> Add Customer</Button>
          </div>
        }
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
            <div className="flex items-center gap-2 border-t border-border-subtle pt-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditForm({
                    name: selected.name,
                    credit_limit: String(selected.creditLimit),
                    tax_id: selected.gstin === '—' ? '' : selected.gstin,
                    address_line1: '',
                    city: selected.city || '',
                    state_region: '',
                    postal_code: '',
                  });
                  setEditOpen(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" /> Edit Customer
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  if (!activeTenantId) return;
                  try {
                    await apiRequest(`/api/v1/master/customers/${selected.id}/archive`, { method: 'POST', tenantId: activeTenantId });
                    qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
                    pushToast('Customer archived', `${selected.name} archived.`, 'info');
                    setSelected(null);
                  } catch (err) {
                    pushToast('Archive failed', err instanceof Error ? err.message : 'Unable to archive.', 'error');
                  }
                }}
              >
                <Archive className="h-3.5 w-3.5" /> Archive
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      <Dialog open={editOpen} onClose={() => setEditOpen(false)} title="Edit Customer">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeTenantId || !selected) return;
            setSaving(true);
            try {
              await apiRequest(`/api/v1/master/customers/${selected.id}`, {
                method: 'PATCH',
                tenantId: activeTenantId,
                body: JSON.stringify({
                  name: editForm.name.trim(),
                  credit_limit: Number(editForm.credit_limit || 0),
                  tax_id: editForm.tax_id.trim() || null,
                  address_line1: editForm.address_line1.trim() || null,
                  city: editForm.city.trim() || null,
                  state_region: editForm.state_region.trim() || null,
                  postal_code: editForm.postal_code.trim() || null,
                }),
              });
              qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
              pushToast('Customer updated', 'Customer changes saved.', 'success');
              setEditOpen(false);
              setSelected(null);
            } catch (err) {
              pushToast('Update failed', err instanceof Error ? err.message : 'Unable to update.', 'error');
            } finally {
              setSaving(false);
            }
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Company Name</label>
            <Input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Credit Limit (INR)</label>
              <Input type="number" min="0" value={editForm.credit_limit} onChange={(e) => setEditForm({ ...editForm, credit_limit: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">GSTIN / Tax ID</label>
              <Input value={editForm.tax_id} onChange={(e) => setEditForm({ ...editForm, tax_id: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Shipping Address</label>
            <Input value={editForm.address_line1} onChange={(e) => setEditForm({ ...editForm, address_line1: e.target.value })} placeholder="Plot 14, Industrial Estate" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">City</label>
              <Input value={editForm.city} onChange={(e) => setEditForm({ ...editForm, city: e.target.value })} placeholder="Hyderabad" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">State</label>
              <Input value={editForm.state_region} onChange={(e) => setEditForm({ ...editForm, state_region: e.target.value })} placeholder="Telangana" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">PIN Code</label>
              <Input value={editForm.postal_code} onChange={(e) => setEditForm({ ...editForm, postal_code: e.target.value })} placeholder="500001" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</Button>
          </div>
        </form>
      </Dialog>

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
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Shipping Address *</label>
            <Input required value={form.address_line1} onChange={(e) => setForm({ ...form, address_line1: e.target.value })} placeholder="Plot 14, Industrial Estate, Phase II" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">City *</label>
              <Input required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Mumbai" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">State</label>
              <Input value={form.state_region} onChange={(e) => setForm({ ...form, state_region: e.target.value })} placeholder="Maharashtra" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">PIN Code</label>
              <Input value={form.postal_code} onChange={(e) => setForm({ ...form, postal_code: e.target.value })} placeholder="400001" />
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
