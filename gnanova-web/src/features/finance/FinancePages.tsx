import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RotateCcw } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { formatINR, formatINRFull } from '@/lib/utils';
import { KpiCard, LoadingSkeleton, PageHeader, liveQueryFallback, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface CoaAccount {
  id: string;
  code: string;
  name: string;
  account_type: string;
}

export function FinanceOverviewPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const ar = data.invoices.reduce((s, i) => s + i.balance, 0);
  const ap = data.vendors.reduce((s, v) => s + v.payable, 0);
  const exp = data.expenses.reduce((s, e) => s + e.amount, 0);
  const postedTotal = data.journals.filter((j) => j.status === 'POSTED').reduce((s, j) => s + j.debit, 0);
  return (
    <div className="space-y-5">
      <PageHeader title="Finance Overview" description="Double-entry ledger with Draft, Pending Approval, Posted, and Reversed entries." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Accounts Receivable" value={formatINR(ar)} sublabel="Open invoices" to="/sales/invoices" />
        <KpiCard label="Accounts Payable" value={formatINR(ap)} sublabel="Vendor liabilities" to="/finance/ap" />
        <KpiCard label="Posted Journal Volume" value={formatINR(postedTotal)} sublabel="Balanced debits = credits" to="/finance/journals" />
        <KpiCard label="Operating Expenses" value={formatINR(exp)} sublabel={`${data.expenses.length} recorded entries`} to="/finance/expenses" />
      </div>
      <JournalsPage />
    </div>
  );
}

interface ApItem {
  id: string;
  vendor_id: string;
  supplier_invoice_id: string;
  invoice_date: string;
  due_date: string;
  original_amount: number | string;
  settled_amount: number | string;
  outstanding_amount: number | string;
  status: string;
}

export function AccountsPayablePage() {
  const { activeTenantId, user } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const [paying, setPaying] = useState<ApItem | null>(null);
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const apQ = useQuery({
    queryKey: ['finance-ap', activeTenantId],
    enabled: Boolean(user && activeTenantId),
    queryFn: () => apiRequest<{ items: ApItem[] }>('/api/v1/finance/ap', { tenantId: activeTenantId ?? undefined }),
  });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  if (apQ.isLoading) return <LoadingSkeleton />;
  if (apQ.isError) return <QueryError message={apQ.error instanceof Error ? apQ.error.message : 'Unable to load accounts payable.'} onRetry={() => void apQ.refetch()} />;

  const vendorName = (id: string) => data.vendors.find((v) => v.id === id)?.name ?? id.slice(0, 8);
  const items = apQ.data?.items ?? [];
  const openTotal = items.reduce((s, row) => s + Number(row.outstanding_amount || 0), 0);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !paying) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/procurement/ap/${paying.id}/payments`, {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ amount: Number(amount), payment_method: 'bank_transfer' }),
      });
      await qc.refetchQueries({ queryKey: ['finance-ap', activeTenantId] });
      await qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Supplier payment recorded', `Settled ${formatINR(Number(amount))} against AP.`, 'success');
      setPaying(null);
    } catch (err) {
      pushToast('Payment blocked', err instanceof Error ? err.message : 'Check outstanding balance and permissions.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Accounts Payable" description="Open supplier liabilities from accounts_payable, with settlement against live outstanding balances." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <KpiCard label="Open AP" value={formatINR(openTotal)} sublabel={`${items.length} payable records`} to="/finance/ap" />
        <KpiCard label="Vendor Payables" value={formatINR(data.vendors.reduce((s, v) => s + v.payable, 0))} sublabel={`${data.vendors.length} suppliers`} to="/procurement/vendors" />
        <KpiCard label="Supplier Bills" value={String(data.supplierBills.length)} sublabel="3-way match documents" to="/procurement" />
      </div>
      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Vendor</TableHead>
              <TableHead>Invoice Date</TableHead>
              <TableHead>Due</TableHead>
              <TableHead className="text-right">Original</TableHead>
              <TableHead className="text-right">Outstanding</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Action</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {items.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{vendorName(row.vendor_id)}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{String(row.invoice_date).slice(0, 10)}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{String(row.due_date).slice(0, 10)}</TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(Number(row.original_amount || 0))}</TableCell>
                <TableCell className="text-right font-mono-num font-semibold">{formatINR(Number(row.outstanding_amount || 0))}</TableCell>
                <TableCell><StatusBadge status={String(row.status).toUpperCase()} /></TableCell>
                <TableCell>
                  {Number(row.outstanding_amount || 0) > 0 ? (
                    <Button variant="secondary" size="sm" onClick={() => { setPaying(row); setAmount(String(row.outstanding_amount)); }}>
                      Record Payment
                    </Button>
                  ) : (
                    <span className="text-[11px] text-ink-muted">Settled</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {items.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-ink-muted">No accounts payable records yet. Supplier bills create AP after 3-way match.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={Boolean(paying)} onClose={() => setPaying(null)} title="Record Supplier Payment">
        <form onSubmit={handlePay} className="space-y-3 text-[12.5px]">
          <p className="text-ink-muted">Outstanding <strong className="font-mono-num text-ink-primary">{formatINR(Number(paying?.outstanding_amount || 0))}</strong>.</p>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Amount (INR)</label>
            <Input type="number" min="0.01" step="0.01" className="font-mono-num" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPaying(null)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Confirm Payment'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function ExpensesPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader title="Expenses & Claims" description="Operational expenses and employee claims for this company." />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>ID</TableHead><TableHead>Category</TableHead><TableHead>Vendor / Payee</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead></tr>
          </TableHeader>
          <TableBody>
            {data.expenses.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="font-mono-num font-medium">{e.id}</TableCell>
                <TableCell>{e.category}</TableCell>
                <TableCell>{e.vendor}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{e.date}</TableCell>
                <TableCell className="text-right font-mono-num font-semibold">{formatINR(e.amount)}</TableCell>
                <TableCell><StatusBadge status={e.status} /></TableCell>
              </TableRow>
            ))}
            {data.expenses.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">No operating expenses recorded yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function CashBankPage() {
  const { activeTenantId, user } = useAuth();
  const cashQ = useQuery({
    queryKey: ['cash-balances', activeTenantId],
    enabled: Boolean(user && activeTenantId),
    queryFn: () => apiRequest<{ items: Array<CoaAccount & { balance: number }> }>('/api/v1/finance/cash-balances', { tenantId: activeTenantId ?? undefined }),
  });

  if (cashQ.isLoading) return <LoadingSkeleton />;
  if (cashQ.isError) return <QueryError message={cashQ.error instanceof Error ? cashQ.error.message : 'Unable to load cash balances.'} onRetry={() => void cashQ.refetch()} />;
  const bankAccounts = cashQ.data?.items ?? [];

  return (
    <div>
      <PageHeader title="Cash & Bank" description="Cash and bank balances derived from posted journal lines. External bank feed sync is not connected yet." />
      {bankAccounts.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {bankAccounts.map((acct) => (
            <Card key={acct.id} className="p-5">
              <div className="font-mono-num text-[11px] text-ink-muted">GL {acct.code} · {String(acct.account_type || '').toUpperCase()}</div>
              <div className="mt-0.5 text-[15px] font-semibold">{acct.name}</div>
              <div className="mt-3 font-mono-num text-[20px] font-semibold">{formatINR(Number(acct.balance || 0))}</div>
              <div className="mt-2 text-[12px] text-ink-muted">
                Posted ledger balance. Connect a bank feed integration to reconcile live statements.
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="p-8 text-center text-[12.5px] text-ink-muted">
          No cash or bank ledger accounts found in the Chart of Accounts yet.
        </Card>
      )}
    </div>
  );
}

export function JournalsPage() {
  const { activeTenantId, user } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const [journalNumber, setJournalNumber] = useState('');
  const [postingDate, setPostingDate] = useState(today);
  const [description, setDescription] = useState('');
  const [debitAccountId, setDebitAccountId] = useState('');
  const [creditAccountId, setCreditAccountId] = useState('');
  const [amount, setAmount] = useState('');

  const { data: coa } = useQuery({
    queryKey: ['coa-accounts', activeTenantId],
    enabled: Boolean(user && activeTenantId && open),
    queryFn: () => apiRequest<{ items: CoaAccount[] }>('/api/v1/finance/accounts', { tenantId: activeTenantId ?? undefined }),
  });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const accounts = coa?.items ?? [];
  const amtNum = Number(amount || 0);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !debitAccountId || !creditAccountId || amtNum <= 0) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/finance/journals', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({
          journal_number: journalNumber.trim().toUpperCase(),
          posting_date: postingDate,
          description: description.trim(),
          lines: [
            { account_id: debitAccountId, description: description.trim(), debit: amtNum, credit: 0 },
            { account_id: creditAccountId, description: description.trim(), debit: 0, credit: amtNum },
          ],
        }),
      });
      await qc.refetchQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Draft journal saved', `${journalNumber.toUpperCase()} balanced at ${formatINR(amtNum)}.`, 'success');
      setOpen(false);
      setJournalNumber('');
      setDescription('');
      setAmount('');
      setDebitAccountId('');
      setCreditAccountId('');
    } catch (err) {
      pushToast('Journal blocked', err instanceof Error ? err.message : 'Check balanced debit/credit and open period.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleJournalAction = async (dbId: string, action: 'submit' | 'approve' | 'post', label: string) => {
    if (!activeTenantId) return;
    setActingId(dbId);
    try {
      await apiRequest(`/api/v1/finance/journals/${dbId}/${action}`, {
        method: 'POST',
        tenantId: activeTenantId,
      });
      await qc.refetchQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast(`Journal ${action}`, `${label} moved through the maker-checker workflow.`, 'success');
    } catch (err) {
      pushToast('Journal action blocked', err instanceof Error ? err.message : 'Check status, period, and permissions.', 'error');
    } finally {
      setActingId(null);
    }
  };

  const handleReverse = async (dbId: string, label: string) => {
    if (!activeTenantId) return;
    setReversingId(dbId);
    try {
      await apiRequest(`/api/v1/finance/journals/${dbId}/reverse`, {
        method: 'POST',
        tenantId: activeTenantId,
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Journal reversed', `Created compensating reversal entry for ${label}.`, 'success');
    } catch (err) {
      pushToast('Reversal blocked', err instanceof Error ? err.message : 'Only posted journals can be reversed.', 'error');
    } finally {
      setReversingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Double-Entry Journals"
        description="Balanced debit/credit records with Draft, Pending Approval, Posted, and Reversed states."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Create Draft Journal
          </Button>
        }
      />
      <div className="space-y-3">
        {data.journals.map((j) => (
          <Card key={j.dbId || j.id} className="p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[13px]">
                <span className="font-mono-num font-semibold">{j.id}</span> · {j.memo}{' '}
                <span className="font-mono-num text-[11px] text-ink-muted">({j.date} · Ref: {j.ref})</span>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={j.status} />
                {j.status === 'DRAFT' && j.dbId && (
                  <Button variant="secondary" size="sm" disabled={actingId === j.dbId} onClick={() => handleJournalAction(j.dbId!, 'submit', j.id)}>
                    Submit
                  </Button>
                )}
                {(j.status === 'DRAFT' || j.status === 'PENDING_APPROVAL') && j.dbId && (
                  <Button variant="secondary" size="sm" disabled={actingId === j.dbId} onClick={() => handleJournalAction(j.dbId!, 'approve', j.id)}>
                    Approve
                  </Button>
                )}
                {j.status === 'APPROVED' && j.dbId && (
                  <Button size="sm" disabled={actingId === j.dbId} onClick={() => handleJournalAction(j.dbId!, 'post', j.id)}>
                    Post
                  </Button>
                )}
                {j.status === 'POSTED' && j.dbId && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={reversingId === j.dbId}
                    onClick={() => handleReverse(j.dbId!, j.id)}
                  >
                    <RotateCcw className="h-3 w-3" /> {reversingId === j.dbId ? 'Reversing...' : 'Reverse'}
                  </Button>
                )}
              </div>
            </div>
            <Table className="text-[12px]">
              <TableHeader>
                <tr><TableHead>Account</TableHead><TableHead className="text-right">Debit (INR)</TableHead><TableHead className="text-right">Credit (INR)</TableHead></tr>
              </TableHeader>
              <TableBody>
                {j.lines.map((ln, idx) => (
                  <TableRow key={`${ln.acct}-${idx}`}>
                    <TableCell>{ln.acct}</TableCell>
                    <TableCell className="text-right font-mono-num">{ln.dr ? formatINRFull(ln.dr) : '—'}</TableCell>
                    <TableCell className="text-right font-mono-num">{ln.cr ? formatINRFull(ln.cr) : '—'}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-surface-subtle font-semibold">
                  <TableCell>Total ({Math.abs(j.debit - j.credit) < 0.01 ? 'Balanced' : 'Unbalanced'})</TableCell>
                  <TableCell className="text-right font-mono-num">{formatINRFull(j.debit)}</TableCell>
                  <TableCell className="text-right font-mono-num">{formatINRFull(j.credit)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Card>
        ))}
        {data.journals.length === 0 && (
          <Card className="p-8 text-center text-[12.5px] text-ink-muted">
            No journal entries yet. Click <strong>Create Draft Journal</strong> to record your first balanced double-entry.
          </Card>
        )}
      </div>

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Balanced Draft Journal">
        <form onSubmit={handleCreate} className="space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Journal Number *</label>
              <Input required value={journalNumber} onChange={(e) => setJournalNumber(e.target.value)} placeholder="JE-2026-001" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Posting Date *</label>
              <Input required type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Memo / Description *</label>
            <Input required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Monthly office rent accrual" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Debit Account *</label>
              <Select required className="w-full" value={debitAccountId} onChange={(e) => setDebitAccountId(e.target.value)}>
                <option value="">Select debit GL...</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Credit Account *</label>
              <Select required className="w-full" value={creditAccountId} onChange={(e) => setCreditAccountId(e.target.value)}>
                <option value="">Select credit GL...</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </Select>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Amount (INR) *</label>
            <Input required type="number" min="0.01" step="0.01" className="font-mono-num" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25000" />
          </div>
          <div className="rounded-md border border-border-subtle bg-surface-subtle px-3 py-2 text-[11.5px] text-ink-secondary">
            Balance Check: <strong className="font-mono-num text-ink-primary">DR {formatINRFull(amtNum)} = CR {formatINRFull(amtNum)}</strong>
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving || accounts.length === 0}>{saving ? 'Saving...' : 'Save Draft Journal'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function FinancialReportsPage() {
  const { activeTenantId } = useAuth();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const summaryQ = useQuery({
    queryKey: ['finance-reports-summary', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () =>
      apiRequest<{
        ar_ageing: Record<string, string>;
        ap_ageing: Record<string, string>;
        trial_balance: { account_code: string; account_name: string; account_type: string; total_debit: string; total_credit: string }[];
        pnl: { revenue: string; expenses: string; net_profit: string };
        posted_journal_count: number;
      }>('/api/v1/finance/reports/summary', { tenantId: activeTenantId ?? undefined }),
  });

  if (summaryQ.isLoading) return <LoadingSkeleton />;
  const liveFallback = liveQueryFallback({ isLoading, isError: isError || summaryQ.isError, data, error: error || summaryQ.error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const postedDebit = data.journals.filter((j) => j.status === 'POSTED').reduce((s, j) => s + j.debit, 0);
  const postedCredit = data.journals.filter((j) => j.status === 'POSTED').reduce((s, j) => s + j.credit, 0);
  const balanced = Math.abs(postedDebit - postedCredit) < 0.01;
  const ar = data.invoices.reduce((s, i) => s + i.balance, 0);
  const payroll = data.employees.filter((e) => e.status !== 'Inactive').reduce((s, e) => s + e.monthlyCtc, 0);
  const s = summaryQ.data;
  const bucketLabels: [string, string][] = [
    ['current', 'Current'],
    ['1_30', '1–30d'],
    ['31_60', '31–60d'],
    ['61_90', '61–90d'],
    ['90_plus', '90+d'],
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Financial & Operational Reports" description="Reconciled AR/AP ageing, Trial Balance, and basic P&L from posted ledger records (not statutory filings)." />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="p-5">
          <h3 className="text-[14px] font-semibold">Trial Balance Summary</h3>
          <p className="mt-1 text-[12px] text-ink-muted">{s?.posted_journal_count ?? 0} posted journal(s) in active ledger.</p>
          <div className="mt-3 font-mono-num text-[18px] font-semibold">{formatINR(postedDebit)}</div>
          <div className={`mt-1 text-[11px] ${balanced ? 'text-emerald-600' : 'text-red-600'}`}>
            {balanced ? 'Debits == Credits' : 'Variance Detected'}
          </div>
        </Card>
        <Card className="p-5">
          <h3 className="text-[14px] font-semibold">Basic P&amp;L (Posted)</h3>
          <div className="mt-2 space-y-1 text-[12px]">
            <div className="flex justify-between"><span className="text-ink-muted">Revenue</span><span className="font-mono-num">{formatINR(Number(s?.pnl.revenue ?? 0))}</span></div>
            <div className="flex justify-between"><span className="text-ink-muted">Expenses</span><span className="font-mono-num">{formatINR(Number(s?.pnl.expenses ?? 0))}</span></div>
            <div className="flex justify-between border-t border-border-subtle pt-1 font-semibold"><span>Net Profit</span><span className="font-mono-num">{formatINR(Number(s?.pnl.net_profit ?? 0))}</span></div>
          </div>
        </Card>
        <Card className="p-5">
          <h3 className="text-[14px] font-semibold">Receivables &amp; Workforce</h3>
          <div className="mt-2 space-y-1 text-[12px]">
            <div className="flex justify-between"><span className="text-ink-muted">Open AR</span><span className="font-mono-num font-semibold">{formatINR(ar)}</span></div>
            <div className="flex justify-between"><span className="text-ink-muted">Active Employees</span><span className="font-mono-num">{data.employees.filter((e) => e.status !== 'Inactive').length}</span></div>
            <div className="flex justify-between"><span className="text-ink-muted">Payroll</span><span className="font-mono-num">{payroll > 0 ? formatINR(payroll) : 'Restricted'}</span></div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-3 text-[13.5px] font-semibold">AR Ageing Buckets</h3>
          <div className="grid grid-cols-5 gap-2 text-center text-[11.5px]">
            {bucketLabels.map(([k, lbl]) => (
              <div key={k} className="rounded-md border border-border-subtle bg-surface-subtle p-2">
                <div className="text-ink-muted">{lbl}</div>
                <div className="mt-0.5 font-mono-num font-semibold">{formatINR(Number(s?.ar_ageing[k] ?? 0))}</div>
              </div>
            ))}
          </div>
        </Card>
        <Card className="p-4">
          <h3 className="mb-3 text-[13.5px] font-semibold">AP Ageing Buckets</h3>
          <div className="grid grid-cols-5 gap-2 text-center text-[11.5px]">
            {bucketLabels.map(([k, lbl]) => (
              <div key={k} className="rounded-md border border-border-subtle bg-surface-subtle p-2">
                <div className="text-ink-muted">{lbl}</div>
                <div className="mt-0.5 font-mono-num font-semibold">{formatINR(Number(s?.ap_ageing[k] ?? 0))}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Code</TableHead><TableHead>Account</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Credit</TableHead></tr></TableHeader>
          <TableBody>
            {(s?.trial_balance ?? []).map((tb) => (
              <TableRow key={tb.account_code}>
                <TableCell className="font-mono-num text-ink-muted">{tb.account_code}</TableCell>
                <TableCell className="font-medium">{tb.account_name}</TableCell>
                <TableCell className="capitalize">{tb.account_type}</TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(Number(tb.total_debit))}</TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(Number(tb.total_credit))}</TableCell>
              </TableRow>
            ))}
            {(s?.trial_balance.length ?? 0) === 0 && (
              <TableRow><TableCell colSpan={5} className="py-6 text-center text-ink-muted">No posted journal lines yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
