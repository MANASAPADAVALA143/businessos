import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Construction, ExternalLink, Forward, Pencil, Plus, Sparkles, Upload, XCircle } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData, useBusinessMutations } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { liveApi } from '@/lib/liveApi';
import { supabase } from '@/lib/supabase';
import type { ApprovalItem } from '@/types';
import { formatINR } from '@/lib/utils';
import { LoadingSkeleton, PageHeader, liveQueryFallback } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function ApprovalsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { decideApproval } = useBusinessMutations();
  const [tab, setTab] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING');
  const [active, setActive] = useState<{ item: ApprovalItem; decision: 'APPROVED' | 'REJECTED' } | null>(null);
  const [delegateItem, setDelegateItem] = useState<ApprovalItem | null>(null);
  const [delegateUserId, setDelegateUserId] = useState('');
  const [comment, setComment] = useState('');

  const membersQ = useQuery({
    queryKey: ['team-members-delegate', activeTenantId],
    enabled: Boolean(activeTenantId) && Boolean(delegateItem),
    queryFn: () => apiRequest<{ items: { user_id: string; full_name: string; email: string }[] }>('/api/v1/team/members', { tenantId: activeTenantId ?? undefined }),
  });

  const delegateMut = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/approvals/${delegateItem!.id}/delegate`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ delegate_to_user_id: delegateUserId, comment }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Approval delegated', 'Assigned reviewer updated.', 'success');
      setDelegateItem(null);
      setComment('');
    },
    onError: (err: Error) => pushToast('Delegation blocked', err.message, 'error'),
  });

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
                      <Button variant="ghost" size="sm" onClick={() => { setDelegateItem(a); setDelegateUserId(''); setComment(''); }} title="Delegate">
                        <Forward className="h-3.5 w-3.5" />
                      </Button>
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

      <Dialog open={Boolean(delegateItem)} onClose={() => setDelegateItem(null)} title={`Delegate ${delegateItem?.ref ?? ''}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            delegateMut.mutate();
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Delegate To Team Member *</label>
            <Select className="w-full" required value={delegateUserId} onChange={(e) => setDelegateUserId(e.target.value)}>
              <option value="">Select reviewer...</option>
              {(membersQ.data?.items ?? []).map((m) => (
                <option key={m.user_id} value={m.user_id}>{m.full_name} ({m.email})</option>
              ))}
            </Select>
          </div>
          <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Delegation note..." />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setDelegateItem(null)}>Cancel</Button>
            <Button type="submit" disabled={!delegateUserId || delegateMut.isPending}>Delegate</Button>
          </div>
        </form>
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
  const [extractingDocId, setExtractingDocId] = useState<string | null>(null);
  const [editingJob, setEditingJob] = useState<{
    id: string;
    vendor_name: string;
    document_number: string;
    po_number: string;
    total_amount: string;
  } | null>(null);

  const extractionsQ = useQuery({
    queryKey: ['document-extractions', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => liveApi.listDocumentExtractions(activeTenantId ?? undefined),
  });

  const extractMut = useMutation({
    mutationFn: (docId: string) => liveApi.extractDocument(docId, undefined, activeTenantId ?? undefined),
    onMutate: (docId) => setExtractingDocId(docId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['document-extractions', activeTenantId] });
      pushToast('Extraction complete', 'Extracted fields queued for human review below.', 'success');
    },
    onError: (err: Error) => pushToast('Extraction failed', err.message, 'error'),
    onSettled: () => setExtractingDocId(null),
  });

  const reviewMut = useMutation({
    mutationFn: ({ jobId, decision, editsJson }: { jobId: string; decision: 'approved' | 'rejected' | 'corrected'; editsJson?: Record<string, unknown> }) =>
      liveApi.reviewExtractionJob(jobId, decision, editsJson ?? {}, activeTenantId ?? undefined),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['document-extractions', activeTenantId] });
      pushToast(`Extraction ${vars.decision}`, 'Review status saved to audit log.', 'success');
      setEditingJob(null);
    },
    onError: (err: Error) => pushToast('Review failed', err.message, 'error'),
  });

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
                  <div className="flex items-center gap-1.5">
                    {d.storageKey ? (
                      <>
                        <Button variant="secondary" size="sm" onClick={() => handleDownload(d.bucketName || 'business-documents', d.storageKey!, d.name)}>
                          <ExternalLink className="h-3 w-3" /> Open
                        </Button>
                        {d.dbId && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={extractingDocId === d.dbId}
                            onClick={() => extractMut.mutate(d.dbId!)}
                          >
                            <Sparkles className="h-3 w-3 text-brand-teal" />
                            {extractingDocId === d.dbId ? 'Extracting...' : 'Extract (AI)'}
                          </Button>
                        )}
                      </>
                    ) : (
                      <span className="text-[11px] text-ink-muted">No file</span>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {data.documents.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">No documents uploaded yet. Click <strong>Upload Private File</strong> to store a company file.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <div className="mt-8">
        <h3 className="mb-2 text-[14px] font-semibold text-ink-primary">
          Extraction Review Queue ({(extractionsQ.data?.items ?? []).filter((j) => j.review_status === 'pending_review').length} pending)
        </h3>
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Document</TableHead>
                <TableHead>Extracted Summary</TableHead>
                <TableHead>Confidence</TableHead>
                <TableHead>Exceptions</TableHead>
                <TableHead>Review Status</TableHead>
                <TableHead>Action</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {(extractionsQ.data?.items ?? []).map((job) => {
                const ext = job.extracted_json ?? {};
                const confNum = job.confidence_score !== null ? Number(job.confidence_score) : null;
                return (
                  <TableRow key={job.id}>
                    <TableCell>
                      <div className="font-medium">{job.document_title || job.document_id.slice(0, 8)}</div>
                      <div className="font-mono-num text-[10.5px] text-ink-muted">{job.extractor_type}</div>
                    </TableCell>
                    <TableCell className="max-w-xs text-[12px] text-ink-secondary">
                      <div>
                        {typeof ext.vendor_name === 'string' && ext.vendor_name ? `Vendor: ${ext.vendor_name} · ` : ''}
                        {typeof ext.document_number === 'string' && ext.document_number ? `Doc #: ${ext.document_number} · ` : ''}
                        {ext.total_amount !== undefined && ext.total_amount !== null ? `Total: ${ext.currency ?? 'INR'} ${ext.total_amount}` : ''}
                      </div>
                      {typeof ext.notes === 'string' && ext.notes && <div className="mt-0.5 truncate text-[11px] text-ink-muted">{ext.notes}</div>}
                    </TableCell>
                    <TableCell className="font-mono-num text-[12px]">
                      {confNum !== null ? `${Math.round(confNum * 100)}%` : '—'}
                    </TableCell>
                    <TableCell className="max-w-xs text-[11px]">
                      {(job.exceptions ?? []).length > 0 ? (
                        <ul className="space-y-0.5 text-amber-700">
                          {job.exceptions.map((ex, idx) => (
                            <li key={idx}>• {ex.code}: {ex.message}</li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-emerald-600">None</span>
                      )}
                    </TableCell>
                    <TableCell><StatusBadge status={job.review_status.toUpperCase()} /></TableCell>
                    <TableCell>
                      {job.review_status === 'pending_review' ? (
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setEditingJob({
                                id: job.id,
                                vendor_name: typeof ext.vendor_name === 'string' ? ext.vendor_name : '',
                                document_number: typeof ext.document_number === 'string' ? ext.document_number : '',
                                po_number: typeof ext.po_number === 'string' ? ext.po_number : '',
                                total_amount: ext.total_amount !== undefined && ext.total_amount !== null ? String(ext.total_amount) : '',
                              })
                            }
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </Button>
                          <Button size="sm" variant="secondary" disabled={reviewMut.isPending} onClick={() => reviewMut.mutate({ jobId: job.id, decision: 'approved' })}>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Approve
                          </Button>
                          <Button size="sm" variant="ghost" disabled={reviewMut.isPending} onClick={() => reviewMut.mutate({ jobId: job.id, decision: 'rejected' })}>
                            <XCircle className="h-3.5 w-3.5 text-red-500" /> Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-ink-muted">Reviewed</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {(extractionsQ.data?.items ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-ink-muted">
                    No document extractions yet. Click <strong>Extract (AI)</strong> on any uploaded document above.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </div>

      <Dialog open={Boolean(editingJob)} onClose={() => setEditingJob(null)} title="Correct &amp; Approve Extraction">
        {editingJob && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              reviewMut.mutate({
                jobId: editingJob.id,
                decision: 'corrected',
                editsJson: {
                  vendor_name: editingJob.vendor_name.trim() || null,
                  document_number: editingJob.document_number.trim() || null,
                  po_number: editingJob.po_number.trim() || null,
                  total_amount: editingJob.total_amount ? Number(editingJob.total_amount) : null,
                },
              });
            }}
            className="space-y-3 text-[12.5px]"
          >
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Vendor Name</label>
              <Input value={editingJob.vendor_name} onChange={(e) => setEditingJob({ ...editingJob, vendor_name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium text-ink-secondary">Document #</label>
                <Input value={editingJob.document_number} onChange={(e) => setEditingJob({ ...editingJob, document_number: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block font-medium text-ink-secondary">PO #</label>
                <Input value={editingJob.po_number} onChange={(e) => setEditingJob({ ...editingJob, po_number: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Total Amount</label>
              <Input type="number" step="0.01" value={editingJob.total_amount} onChange={(e) => setEditingJob({ ...editingJob, total_amount: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditingJob(null)}>Cancel</Button>
              <Button type="submit" disabled={reviewMut.isPending}>Save Corrections</Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

export function WorkflowsPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const [open, setOpen] = useState(false);
  const [wfKey, setWfKey] = useState('');
  const [wfName, setWfName] = useState('');
  const [entityType, setEntityType] = useState('purchase_requisition');
  const [threshold, setThreshold] = useState('50000');
  const [approverRole, setApproverRole] = useState('finance_manager');
  const [escalationHours, setEscalationHours] = useState('24');

  const createWfMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/workflows', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          workflow_key: wfKey.trim(),
          name: wfName.trim(),
          entity_type: entityType,
          threshold_amount: Number(threshold || 0),
          approver_role: approverRole,
          escalation_hours: Number(escalationHours || 24),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Workflow rule saved', 'Approval threshold & escalation rule created.', 'success');
      setOpen(false);
      setWfKey('');
      setWfName('');
    },
    onError: (err: Error) => pushToast('Save failed', err.message, 'error'),
  });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader
        title="Workflows"
        description="Approval rules, amount thresholds, and escalation policies."
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> New Workflow Rule</Button>}
      />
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

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Workflow Rule">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createWfMut.mutate();
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Rule Key *</label>
              <Input required value={wfKey} onChange={(e) => setWfKey(e.target.value)} placeholder="high_value_pr" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Entity Type</label>
              <Select className="w-full" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
                <option value="purchase_requisition">purchase_requisition</option>
                <option value="purchase_order">purchase_order</option>
                <option value="quotation">quotation</option>
                <option value="journal_entry">journal_entry</option>
                <option value="leave_request">leave_request</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Rule Name *</label>
            <Input required value={wfName} onChange={(e) => setWfName(e.target.value)} placeholder="High Value PR Approval" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Threshold (INR)</label>
              <Input type="number" min="0" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Approver Role</label>
              <Select className="w-full" value={approverRole} onChange={(e) => setApproverRole(e.target.value)}>
                <option value="finance_manager">finance_manager</option>
                <option value="sales_manager">sales_manager</option>
                <option value="procurement_manager">procurement_manager</option>
                <option value="hr_manager">hr_manager</option>
                <option value="approver">approver</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Escalation (hrs)</label>
              <Input type="number" min="1" value={escalationHours} onChange={(e) => setEscalationHours(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createWfMut.isPending}>{createWfMut.isPending ? 'Saving...' : 'Create Rule'}</Button>
          </div>
        </form>
      </Dialog>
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
