import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Construction, ExternalLink, Upload } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData, useBusinessMutations } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { supabase } from '@/lib/supabase';
import type { ApprovalItem } from '@/types';
import { formatINR } from '@/lib/utils';
import { LoadingSkeleton, PageHeader, liveQueryFallback } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function ApprovalsPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { decideApproval } = useBusinessMutations();
  const [tab, setTab] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING');
  const [active, setActive] = useState<{ item: ApprovalItem; decision: 'APPROVED' | 'REJECTED' } | null>(null);
  const [comment, setComment] = useState('');

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const list = data.approvals.filter((a) => tab === 'ALL' || a.status === tab);

  return (
    <div>
      <PageHeader
        title="Approval Centre"
        description="Maker-checker queue. The requester cannot approve their own request."
        actions={
          <div className="inline-flex overflow-hidden rounded-lg border border-border-subtle bg-surface-subtle p-0.5">
            {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${tab === t ? 'bg-surface text-ink-primary shadow-sm' : 'text-ink-muted hover:text-ink-primary'}`}
              >
                {t}
              </button>
            ))}
          </div>
        }
      />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Ref</TableHead><TableHead>Type</TableHead><TableHead>Requester</TableHead><TableHead>Reason</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead><TableHead>Decision</TableHead></tr></TableHeader>
          <TableBody>
            {list.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-mono-num font-medium">{a.ref}</TableCell>
                <TableCell><div className="font-medium">{a.type}</div><div className="text-[11px] text-ink-muted">{a.sourceModule}</div></TableCell>
                <TableCell>{a.requester}</TableCell>
                <TableCell className="max-w-xs truncate text-ink-secondary">{a.reason}</TableCell>
                <TableCell className="text-right font-mono-num">{a.amount ? formatINR(a.amount) : '—'}</TableCell>
                <TableCell><StatusBadge status={a.status} /></TableCell>
                <TableCell>
                  {a.status === 'PENDING' ? (
                    <div className="flex gap-1">
                      <Button size="sm" onClick={() => { setActive({ item: a, decision: 'APPROVED' }); setComment(''); }}>Approve</Button>
                      <Button variant="secondary" size="sm" onClick={() => { setActive({ item: a, decision: 'REJECTED' }); setComment(''); }}>Reject</Button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-ink-muted">{a.decisionBy || 'Processed'}</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {list.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-ink-muted">No approvals in this view.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog
        open={Boolean(active)}
        onClose={() => setActive(null)}
        title={`${active?.decision === 'APPROVED' ? 'Approve' : 'Reject'} ${active?.item.ref ?? ''}`}
      >
        <div className="space-y-3 text-[12.5px]">
          <p className="text-ink-secondary">
            <strong>{active?.item.type}</strong> requested by <strong>{active?.item.requester}</strong>. This decision is written to the immutable audit trail.
          </p>
          <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional review comment..." />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setActive(null)}>Cancel</Button>
            <Button
              onClick={() => {
                if (!active) return;
                decideApproval.mutate({ id: active.item.id, decision: active.decision, comment });
                setActive(null);
              }}
            >
              Confirm {active?.decision === 'APPROVED' ? 'Approve' : 'Reject'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

export function DocumentsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const [uploading, setUploading] = useState(false);

  const handleDownload = async (bucketName: string, storageKey: string, title: string) => {
    if (!activeTenantId || !storageKey) return;
    try {
      const res = await apiRequest<{ signedURL?: string; signedUrl?: string; signed_url?: string }>('/api/v1/documents/signed-url', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ bucket_name: bucketName, storage_key: storageKey, expires_in: 120 }),
      });
      const url = res.signedURL || res.signedUrl || res.signed_url;
      if (!url) throw new Error('Signed URL missing in response');
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      pushToast('Download failed', err instanceof Error ? err.message : `Could not open ${title}.`, 'error');
    }
  };

  const handleUpload = async (file: File) => {
    if (!supabase || !activeTenantId) return;
    setUploading(true);
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storageKey = `${activeTenantId}/business/documents/${crypto.randomUUID()}_${safeName}`;
      const { error: upErr } = await supabase.storage
        .from('business-documents')
        .upload(storageKey, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (upErr) throw new Error(upErr.message);

      await apiRequest('/api/v1/documents/register', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({
          bucket_name: 'business-documents',
          storage_key: storageKey,
          title: file.name,
          original_filename: file.name,
          mime_type: file.type || 'application/octet-stream',
          file_size_bytes: file.size || 1,
          document_type: 'general',
          classification: 'internal',
        }),
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Document uploaded', `${file.name} stored privately for this company.`, 'success');
    } catch (err) {
      pushToast('Upload failed', err instanceof Error ? err.message : 'Check Storage bucket policies.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader
        title="Documents"
        description="Private company files with access limited to this workspace."
        actions={
          <label className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-3.5 text-[13px] font-medium text-white hover:bg-brand-hover ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
            <Upload className="h-3.5 w-3.5" /> {uploading ? 'Uploading...' : 'Upload Private File'}
            <input
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleUpload(file);
                e.target.value = '';
              }}
            />
          </label>
        }
      />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>ID</TableHead><TableHead>File Name</TableHead><TableHead>Category</TableHead><TableHead>Uploaded</TableHead><TableHead>Classification</TableHead><TableHead>Action</TableHead></tr></TableHeader>
          <TableBody>
            {data.documents.map((d) => (
              <TableRow key={d.dbId || d.id}>
                <TableCell className="font-mono-num text-ink-muted">{d.id}</TableCell>
                <TableCell className="font-medium">{d.name}</TableCell>
                <TableCell>{d.category}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{d.uploaded}</TableCell>
                <TableCell><StatusBadge status={d.extraction || d.flag} /></TableCell>
                <TableCell>
                  {d.storageKey ? (
                    <Button variant="secondary" size="sm" onClick={() => handleDownload(d.bucketName || 'business-documents', d.storageKey!, d.name)}>
                      <ExternalLink className="h-3 w-3" /> Open
                    </Button>
                  ) : (
                    <span className="text-[11px] text-ink-muted">No file</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {data.documents.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">No documents uploaded yet. Click <strong>Upload Private File</strong> to store a company file.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function WorkflowsPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader title="Workflows" description="Approval workflows configured for this company." />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>ID</TableHead><TableHead>Workflow</TableHead><TableHead>Entity</TableHead><TableHead>Updated</TableHead><TableHead>Status</TableHead></tr></TableHeader>
          <TableBody>
            {data.workflows.map((w) => (
              <TableRow key={w.id}>
                <TableCell className="font-mono-num text-ink-muted">{w.id}</TableCell>
                <TableCell className="font-medium">{w.name}</TableCell>
                <TableCell className="font-mono-num text-[12px] text-ink-secondary">{w.trigger}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{w.lastRun}</TableCell>
                <TableCell><StatusBadge status={w.status} /></TableCell>
              </TableRow>
            ))}
            {data.workflows.length === 0 && (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-ink-muted">No workflow definitions configured yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function TasksPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const navigate = useNavigate();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const pending = data.approvals.filter((a) => a.status === 'PENDING');
  const pendingLeave = data.leaveRequests.filter((lv) => lv.status === 'PENDING');
  const overdue = data.invoices.filter((i) => i.status === 'OVERDUE' && i.balance > 0);
  const lowStock = data.products.filter((p) => p.reorderPoint > 0 && p.available <= p.reorderPoint);
  const empty = pending.length + pendingLeave.length + overdue.length + lowStock.length === 0;
  return (
    <div>
      <PageHeader title="My Tasks" description="Action items aggregated from approvals, leave, overdue invoices, and low stock." />
      <div className="space-y-2.5">
        {pending.map((a) => (
          <Card key={a.id} className="flex items-center justify-between gap-3 p-4">
            <div><div className="text-[13px] font-medium">Review {a.type} ({a.ref})</div><div className="text-[11.5px] text-ink-muted">{a.reason}</div></div>
            <Button variant="secondary" size="sm" onClick={() => navigate('/approvals')}>Open</Button>
          </Card>
        ))}
        {pendingLeave.map((lv) => (
          <Card key={lv.id} className="flex items-center justify-between gap-3 p-4">
            <div><div className="text-[13px] font-medium">Leave · {lv.employee}</div><div className="text-[11.5px] text-ink-muted">{lv.from} to {lv.to} · {lv.days} day(s)</div></div>
            <Button variant="secondary" size="sm" onClick={() => navigate('/people/leave')}>Open</Button>
          </Card>
        ))}
        {overdue.map((inv) => (
          <Card key={inv.dbId || inv.id} className="flex items-center justify-between gap-3 p-4">
            <div><div className="text-[13px] font-medium">Overdue invoice {inv.id}</div><div className="text-[11.5px] text-ink-muted">{inv.customer} · {formatINR(inv.balance)}</div></div>
            <Button variant="secondary" size="sm" onClick={() => navigate('/sales/invoices')}>Open</Button>
          </Card>
        ))}
        {lowStock.slice(0, 8).map((p) => (
          <Card key={p.sku} className="flex items-center justify-between gap-3 p-4">
            <div><div className="text-[13px] font-medium">Low stock · {p.sku}</div><div className="text-[11.5px] text-ink-muted">{p.name} available {p.available}</div></div>
            <Button variant="secondary" size="sm" onClick={() => navigate('/inventory/products')}>Open</Button>
          </Card>
        ))}
        {empty && (
          <Card className="p-8 text-center text-[12.5px] text-ink-muted">All caught up — no pending tasks.</Card>
        )}
      </div>
    </div>
  );
}

export function NotificationsPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { markAllRead } = useBusinessMutations();
  const navigate = useNavigate();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader
        title="Notifications"
        description="Live operational alerts for your active tenant."
        actions={<Button variant="secondary" onClick={() => markAllRead.mutate()}>Mark all read</Button>}
      />
      <div className="space-y-2.5">
        {data.notifications.map((n) => (
          <Card
            key={n.id}
            onClick={() => navigate(n.target)}
            className={`cursor-pointer p-4 flex items-start justify-between gap-3 ${!n.read ? 'border-l-[3px] border-l-brand-accent' : ''}`}
          >
            <div><div className="text-[13px] font-semibold">{n.title}</div><div className="mt-0.5 text-[12px] text-ink-secondary">{n.detail}</div></div>
            <span className="shrink-0 text-[11px] text-ink-muted">{n.time}</span>
          </Card>
        ))}
        {data.notifications.length === 0 && (
          <Card className="p-8 text-center text-[12.5px] text-ink-muted">No notifications right now.</Card>
        )}
      </div>
    </div>
  );
}

export function PlannedModulePage({ title }: { title: string }) {
  const navigate = useNavigate();
  return (
    <div>
      <PageHeader title={title} description="Planned enterprise module — scheduled for a subsequent phase." actions={<StatusBadge status="PLANNED" />} />
      <Card className="mx-auto mt-8 max-w-lg p-10 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-surface-subtle">
          <Construction className="h-5 w-5 text-ink-muted" />
        </div>
        <h3 className="text-[15px] font-semibold">{title} is not yet active</h3>
        <p className="mt-1.5 text-[12.5px] text-ink-muted">
          This route is explicitly labeled as planned rather than displaying fake functionality.
        </p>
        <Button className="mt-4" onClick={() => navigate('/')}>Return to Command Centre</Button>
      </Card>
    </div>
  );
}
