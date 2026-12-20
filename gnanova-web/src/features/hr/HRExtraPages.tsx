import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, BookOpenCheck, Plus, Send } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBusinessData } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { formatINR } from '@/lib/utils';
import { LoadingSkeleton, PageHeader, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface ClaimRow {
  id: string;
  claim_number: string;
  employee_id: string;
  expense_date: string;
  category: string;
  description: string;
  amount: number | string;
  status: string;
  finance_handover_status: string;
}

export function EmployeeExpensesPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data } = useBusinessData();
  const [open, setOpen] = useState(false);
  const [empId, setEmpId] = useState('');
  const [claimNo, setClaimNo] = useState(`CLM-${Date.now().toString().slice(-5)}`);
  const [category, setCategory] = useState('Travel');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('0');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));

  const q = useQuery({
    queryKey: ['hr-expenses', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: ClaimRow[] }>('/api/v1/hr/expenses', { tenantId: activeTenantId ?? undefined }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/hr/expenses', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          employee_id: empId || data?.employees?.[0]?.dbId,
          claim_number: claimNo.trim(),
          expense_date: expDate,
          category,
          description: desc.trim(),
          amount: Number(amount),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-expenses', activeTenantId] });
      pushToast('Expense claim submitted', 'Awaiting manager approval.', 'success');
      setOpen(false);
      setClaimNo(`CLM-${Date.now().toString().slice(-5)}`);
      setDesc('');
      setAmount('0');
    },
    onError: (err: Error) => pushToast('Submission failed', err.message, 'error'),
  });

  const decideMut = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) =>
      apiRequest(`/api/v1/hr/expenses/${id}/decide`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ decision }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-expenses', activeTenantId] });
      pushToast('Claim updated', 'Decision recorded in audit log.', 'success');
    },
    onError: (err: Error) => pushToast('Decision failed', err.message, 'error'),
  });

  const handoverMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/hr/expenses/${id}/handover-to-finance`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-expenses', activeTenantId] });
      pushToast('Handed over to Finance', 'Linked draft expense created in Finance module.', 'success');
    },
    onError: (err: Error) => pushToast('Handover failed', err.message, 'error'),
  });

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <QueryError message={q.error instanceof Error ? q.error.message : "Live data failed to load."} onRetry={() => void q.refetch()} />;
  const items = q.data?.items ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employee Expenses"
        description="Submit claims, approve via Maker-Checker, and hand over approved claims into the Finance expenses ledger."
        actions={
          <Button onClick={() => setOpen(true)} disabled={!data?.employees?.length}>
            <Plus className="h-3.5 w-3.5" /> Submit Claim
          </Button>
        }
      />

      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Claim #</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Finance Handover</TableHead>
              <TableHead>Action</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {items.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-mono-num font-medium">{c.claim_number}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{c.expense_date}</TableCell>
                <TableCell>{c.category}</TableCell>
                <TableCell className="max-w-xs truncate text-ink-secondary">{c.description}</TableCell>
                <TableCell className="text-right font-mono-num font-semibold">{formatINR(Number(c.amount))}</TableCell>
                <TableCell><StatusBadge status={c.status.toUpperCase()} /></TableCell>
                <TableCell><StatusBadge status={c.finance_handover_status.toUpperCase()} /></TableCell>
                <TableCell>
                  {c.status === 'submitted' ? (
                    <div className="flex gap-1">
                      <Button size="sm" onClick={() => decideMut.mutate({ id: c.id, decision: 'approved' })}>Approve</Button>
                      <Button variant="secondary" size="sm" onClick={() => decideMut.mutate({ id: c.id, decision: 'rejected' })}>Reject</Button>
                    </div>
                  ) : c.status === 'approved' && c.finance_handover_status !== 'handed_over' ? (
                    <Button size="sm" onClick={() => handoverMut.mutate(c.id)}>
                      <ArrowRightLeft className="h-3 w-3" /> Send to Finance
                    </Button>
                  ) : (
                    <span className="text-[11px] text-ink-muted">{c.finance_handover_status === 'handed_over' ? 'Linked' : '—'}</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {items.length === 0 && (
              <TableRow><TableCell colSpan={8} className="py-8 text-center text-ink-muted">No employee expense claims submitted yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <HRPolicyAssistantCard />

      <Dialog open={open} onClose={() => setOpen(false)} title="Submit Employee Expense Claim">
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Claim #</label><Input required value={claimNo} onChange={(e) => setClaimNo(e.target.value)} /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Expense Date</label><Input required type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} /></div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Employee</label>
            <Select className="w-full" value={empId} onChange={(e) => setEmpId(e.target.value)}>
              {(data?.employees ?? []).filter((e) => e.dbId).map((e) => <option key={e.dbId} value={e.dbId}>{e.id} · {e.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Category</label><Input required value={category} onChange={(e) => setCategory(e.target.value)} /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Amount (INR)</label><Input required type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          </div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Description</label><Input required value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Client travel, supplies..." /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending}>Submit Claim</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function HRPolicyAssistantCard() {
  const { activeTenantId } = useAuth();
  const [question, setQuestion] = useState('What is our annual leave entitlement?');
  const [result, setResult] = useState<{ answer: string; citations: { source: string; section?: string }[] } | null>(null);
  const [loading, setLoading] = useState(false);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !question.trim()) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ answer: string; citations: { source: string; section?: string }[] }>('/api/v1/hr/policy/ask', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ question }),
      });
      setResult(res);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[14px]">
          <BookOpenCheck className="h-4 w-4 text-brand-accent" /> HR Policy &amp; Document Assistant
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-[12.5px]">
        <form onSubmit={ask} className="flex gap-2">
          <Input className="flex-1" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about leave, travel, or expense policies..." />
          <Button type="submit" disabled={loading}><Send className="h-3.5 w-3.5" /> {loading ? 'Searching...' : 'Ask'}</Button>
        </form>
        {result && (
          <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 space-y-2">
            <p className="whitespace-pre-line text-ink-primary">{result.answer}</p>
            {result.citations.length > 0 && (
              <div className="border-t border-border-subtle pt-2 text-[11px] text-ink-muted">
                Sources: {result.citations.map((c) => `${c.source}${c.section ? ` (${c.section})` : ''}`).join(' · ')}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
