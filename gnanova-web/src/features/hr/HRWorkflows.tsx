import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Clock, Download, Edit3, Plus, Upload, UserPlus } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData, useWorkspaceMeta } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { API_BASE_URL, apiRequest } from '@/lib/apiClient';
import { supabase } from '@/lib/supabase';
import { KpiCard, LoadingSkeleton, PageHeader, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface CsvImportPreview {
  total: number;
  valid_count: number;
  duplicate_count: number;
  invalid_count: number;
  inserted_count?: number;
  committed?: boolean;
  duplicate_rows?: { row: number; reason: string }[];
  invalid_rows?: { row: number; reason: string }[];
}

function parseGenericCsv(raw: string): Record<string, string>[] {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  return lines.slice(1).map((line) => {
    const vals = line.split(',').map((v) => v.trim());
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = vals[i] ?? '';
    });
    return obj;
  });
}

export function EmployeeExportImportButtons() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('employee_code,first_name,last_name,work_email,designation,joining_date\n');
  const [preview, setPreview] = useState<CsvImportPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const handleExport = async () => {
    if (!activeTenantId) return;
    try {
      const sessionRes = supabase ? await supabase.auth.getSession() : null;
      const token = sessionRes?.data.session?.access_token;
      const resp = await fetch(`${API_BASE_URL}/api/v1/hr/employees/export`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'X-Tenant-ID': activeTenantId,
        },
      });
      if (!resp.ok) throw new Error(`Export failed (${resp.status})`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'gnanova-employees.csv';
      a.click();
      URL.revokeObjectURL(url);
      pushToast('CSV Exported', 'Formula-safe employee directory downloaded.', 'success');
    } catch (err) {
      pushToast('Export failed', err instanceof Error ? err.message : 'Unable to export.', 'error');
    }
  };

  const runImport = async (commit: boolean) => {
    if (!activeTenantId) return;
    const rows = parseGenericCsv(csvText);
    if (rows.length === 0) {
      pushToast('No rows found', 'Paste a CSV header + at least one data row.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<CsvImportPreview>('/api/v1/hr/employees/import', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ rows, commit }),
      });
      setPreview(res);
      if (commit) {
        qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
        pushToast('Import complete', `Inserted ${res.inserted_count ?? 0} employee(s).`, 'success');
        setImportOpen(false);
        setPreview(null);
      }
    } catch (err) {
      pushToast('Import error', err instanceof Error ? err.message : 'Check CSV format.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="secondary" onClick={handleExport}>
        <Download className="h-3.5 w-3.5" /> Export CSV
      </Button>
      <Button variant="secondary" onClick={() => { setPreview(null); setImportOpen(true); }}>
        <Upload className="h-3.5 w-3.5" /> Import CSV
      </Button>
      <Dialog open={importOpen} onClose={() => setImportOpen(false)} title="Import Employees (CSV)">
        <div className="space-y-3 text-[12.5px]">
          <div className="flex items-center justify-between">
            <span className="text-ink-muted">Duplicate codes &amp; missing fields are flagged before commit.</span>
            <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-border-subtle bg-surface px-2.5 text-[11.5px] font-medium hover:bg-surface-subtle">
              <Upload className="h-3 w-3" /> Load File
              <input
                type="file"
                accept=".csv,.txt"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setCsvText(await f.text());
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <Textarea rows={6} className="font-mono-num text-[11.5px]" value={csvText} onChange={(e) => setCsvText(e.target.value)} />
          {preview && (
            <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 text-[12px] space-y-1">
              <div className="flex gap-4 font-medium">
                <span className="text-emerald-600">Valid: {preview.valid_count}</span>
                <span className="text-amber-600">Duplicates: {preview.duplicate_count}</span>
                <span className="text-red-600">Invalid: {preview.invalid_count}</span>
              </div>
              {(preview.invalid_rows ?? []).slice(0, 3).map((r) => (
                <div key={`inv-${r.row}`} className="text-[11px] text-red-600">Row {r.row}: {r.reason}</div>
              ))}
              {(preview.duplicate_rows ?? []).slice(0, 3).map((r) => (
                <div key={`dup-${r.row}`} className="text-[11px] text-amber-600">Row {r.row}: {r.reason}</div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button variant="secondary" disabled={busy} onClick={() => runImport(false)}>Preview</Button>
            <Button disabled={busy || !preview || preview.valid_count === 0} onClick={() => runImport(true)}>
              Commit {preview?.valid_count ?? 0} Valid
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

export function EmployeeEditSection({
  employeeId,
  currentDesignation,
  currentStatus,
  currentEmail,
  onSaved,
}: {
  employeeId: string;
  currentDesignation: string;
  currentStatus: string;
  currentEmail?: string;
  onSaved: () => void;
}) {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const { data: meta } = useWorkspaceMeta();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [designation, setDesignation] = useState(currentDesignation);
  const [email, setEmail] = useState(currentEmail ?? '');
  const [phone, setPhone] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [managerId, setManagerId] = useState('');
  const [status, setStatus] = useState(currentStatus.toLowerCase().replace(' ', '_'));
  const { data: businessData } = useBusinessData();

  const mut = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/hr/employees/${employeeId}`, {
        method: 'PATCH',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          designation: designation.trim() || undefined,
          work_email: email.trim() || undefined,
          work_phone: phone.trim() || undefined,
          department_id: departmentId || undefined,
          manager_id: managerId || undefined,
          status: ['active', 'probation', 'on_leave', 'suspended', 'exited'].includes(status) ? status : undefined,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Employee updated', 'Changes saved and audited.', 'success');
      setEditing(false);
      onSaved();
    },
    onError: (err: Error) => pushToast('Update failed', err.message, 'error'),
  });

  if (!editing) {
    return (
      <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
        <Edit3 className="h-3.5 w-3.5" /> Edit Employee
      </Button>
    );
  }

  return (
    <div className="space-y-2.5 rounded-lg border border-border-strong bg-surface p-3 text-[12px]">
      <div className="font-semibold text-ink-primary">Edit Employee Details</div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="mb-1 block text-[11px] text-ink-muted">Designation</label>
          <Input value={designation} onChange={(e) => setDesignation(e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-ink-muted">Work Email</label>
          <Input value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="mb-1 block text-[11px] text-ink-muted">Department</label>
          <Select className="w-full" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">Keep current</option>
            {(meta?.departments ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-ink-muted">Status</label>
          <Select className="w-full" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option>
            <option value="probation">Probation</option>
            <option value="on_leave">On Leave</option>
            <option value="suspended">Suspended</option>
            <option value="exited">Exited</option>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="mb-1 block text-[11px] text-ink-muted">Work Phone</label>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98..." />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-ink-muted">Manager</label>
          <Select className="w-full" value={managerId} onChange={(e) => setManagerId(e.target.value)}>
            <option value="">Keep current</option>
            {(businessData?.employees ?? [])
              .filter((e) => Boolean(e.dbId) && e.dbId !== employeeId)
              .map((e) => <option key={e.dbId} value={e.dbId}>{e.name} ({e.id})</option>)}
          </Select>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
        <Button size="sm" disabled={mut.isPending} onClick={() => mut.mutate()}>{mut.isPending ? 'Saving...' : 'Save Changes'}</Button>
      </div>
    </div>
  );
}

interface JobRow {
  id: string;
  code: string;
  title: string;
  openings_count: number;
  status: string;
  opened_at?: string;
}

interface CandidateRow {
  id: string;
  full_name: string;
  email: string;
  source: string;
}

interface AppRow {
  id: string;
  job_opening_id: string;
  candidate_id: string;
  stage: string;
  offer_status?: string | null;
}

interface InterviewRow {
  id: string;
  job_application_id: string;
  round_name: string;
  interviewer_id?: string | null;
  scheduled_at: string;
  duration_minutes: number;
  recommendation?: string | null;
  feedback?: string | null;
  status: string;
}

export function RecruitmentFullPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const { data: meta } = useWorkspaceMeta();
  const qc = useQueryClient();

  const [jobOpen, setJobOpen] = useState(false);
  const [candOpen, setCandOpen] = useState(false);
  const [jobCode, setJobCode] = useState(`JOB-${Date.now().toString().slice(-4)}`);
  const [jobTitle, setJobTitle] = useState('');
  const [jobDept, setJobDept] = useState('');
  const [jobCount, setJobCount] = useState('1');

  const [candName, setCandName] = useState('');
  const [candEmail, setCandEmail] = useState('');
  const [candSource, setCandSource] = useState('LinkedIn');
  const [candJobId, setCandJobId] = useState('');

  const [intOpen, setIntOpen] = useState(false);
  const [intAppId, setIntAppId] = useState('');
  const [intRound, setIntRound] = useState('Technical Round 1');
  const [intDate, setIntDate] = useState(new Date(Date.now() + 86400_000).toISOString().slice(0, 16));
  const [intInterviewer, setIntInterviewer] = useState('');
  const [fbRow, setFbRow] = useState<InterviewRow | null>(null);
  const [fbRec, setFbRec] = useState<'strong_hire' | 'hire' | 'hold' | 'no_hire'>('hire');
  const [fbNotes, setFbNotes] = useState('');
  const { data: businessData } = useBusinessData();

  const jobsQ = useQuery({
    queryKey: ['hr-jobs-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: JobRow[] }>('/api/v1/hr/jobs', { tenantId: activeTenantId ?? undefined }),
  });

  const candsQ = useQuery({
    queryKey: ['hr-cands-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: CandidateRow[]; applications: AppRow[] }>('/api/v1/hr/candidates', { tenantId: activeTenantId ?? undefined }),
  });

  const interviewsQ = useQuery({
    queryKey: ['hr-interviews-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: InterviewRow[] }>('/api/v1/hr/interviews', { tenantId: activeTenantId ?? undefined }),
  });

  const scheduleMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/hr/interviews', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          job_application_id: intAppId,
          round_name: intRound.trim(),
          interviewer_id: intInterviewer || null,
          scheduled_at: new Date(intDate).toISOString(),
          duration_minutes: 45,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-interviews-live', activeTenantId] });
      pushToast('Interview scheduled', intRound, 'success');
      setIntOpen(false);
    },
    onError: (err: Error) => pushToast('Schedule failed', err.message, 'error'),
  });

  const feedbackMut = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/hr/interviews/${fbRow?.id}`, {
        method: 'PATCH',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          status: 'completed',
          recommendation: fbRec,
          feedback: fbNotes.trim() || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-interviews-live', activeTenantId] });
      pushToast('Feedback saved', 'Interview marked completed.', 'success');
      setFbRow(null);
      setFbNotes('');
    },
    onError: (err: Error) => pushToast('Save failed', err.message, 'error'),
  });

  const createJobMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/hr/jobs', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ code: jobCode.trim(), title: jobTitle.trim(), department_id: jobDept || null, openings_count: Number(jobCount) || 1 }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-jobs-live', activeTenantId] });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Job opening created', jobTitle, 'success');
      setJobOpen(false);
      setJobCode(`JOB-${Date.now().toString().slice(-4)}`);
      setJobTitle('');
    },
    onError: (err: Error) => pushToast('Create job failed', err.message, 'error'),
  });

  const createCandMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/hr/candidates', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          full_name: candName.trim(),
          email: candEmail.trim(),
          source: candSource,
          job_opening_id: candJobId || jobsQ.data?.items?.[0]?.id || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-cands-live', activeTenantId] });
      pushToast('Candidate added', candName, 'success');
      setCandOpen(false);
      setCandName('');
      setCandEmail('');
    },
    onError: (err: Error) => pushToast('Add candidate failed', err.message, 'error'),
  });

  const stageMut = useMutation({
    mutationFn: ({ appId, stage }: { appId: string; stage: string }) =>
      apiRequest(`/api/v1/hr/applications/${appId}/stage`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ stage, offer_status: stage === 'offer' ? 'extended' : stage === 'hired' ? 'accepted' : undefined }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-cands-live', activeTenantId] });
      pushToast('Stage updated', 'Application pipeline moved.', 'success');
    },
    onError: (err: Error) => pushToast('Stage update failed', err.message, 'error'),
  });

  if (jobsQ.isLoading || candsQ.isLoading) return <LoadingSkeleton />;
  if (jobsQ.isError || candsQ.isError) return <QueryError message="Unable to load recruitment data." onRetry={() => { void jobsQ.refetch(); void candsQ.refetch(); }} />;
  const jobs = jobsQ.data?.items ?? [];
  const cands = candsQ.data?.items ?? [];
  const apps = candsQ.data?.applications ?? [];
  const candMap = new Map(cands.map((c) => [c.id, c]));
  const jobMap = new Map(jobs.map((j) => [j.id, j]));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Recruitment & Hiring Pipeline"
        description="Manage open requisitions, candidates, and live hiring stages."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setJobOpen(true)}><Plus className="h-3.5 w-3.5" /> New Job</Button>
            <Button onClick={() => setCandOpen(true)} disabled={jobs.length === 0}><UserPlus className="h-3.5 w-3.5" /> Add Candidate</Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {jobs.map((j) => (
          <Card key={j.id} className="flex items-start justify-between p-4">
            <div>
              <div className="font-mono-num text-[11px] text-ink-muted">{j.code}</div>
              <div className="mt-0.5 text-[14px] font-semibold text-ink-primary">{j.title}</div>
              <div className="mt-0.5 text-[12px] text-ink-muted">{j.openings_count} opening(s) · {apps.filter((a) => a.job_opening_id === j.id).length} applicant(s)</div>
            </div>
            <StatusBadge status={j.status.toUpperCase()} />
          </Card>
        ))}
        {jobs.length === 0 && <Card className="p-6 text-center text-ink-muted md:col-span-3">No job openings yet.</Card>}
      </div>

      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>Candidate</TableHead><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Source</TableHead><TableHead>Stage</TableHead><TableHead>Move Stage</TableHead></tr>
          </TableHeader>
          <TableBody>
            {apps.map((a) => {
              const cand = candMap.get(a.candidate_id);
              const job = jobMap.get(a.job_opening_id);
              return (
                <TableRow key={a.id}>
                  <TableCell className="font-medium">{cand?.full_name ?? a.candidate_id.slice(0, 8)}</TableCell>
                  <TableCell className="text-ink-muted">{cand?.email ?? '—'}</TableCell>
                  <TableCell>{job?.title ?? '—'}</TableCell>
                  <TableCell>{cand?.source ?? 'Direct'}</TableCell>
                  <TableCell><StatusBadge status={a.stage.toUpperCase()} /></TableCell>
                  <TableCell>
                    <Select
                      value={a.stage}
                      onChange={(e) => stageMut.mutate({ appId: a.id, stage: e.target.value })}
                    >
                      {['applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'].map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </Select>
                  </TableCell>
                </TableRow>
              );
            })}
            {apps.length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-ink-muted">No applications yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={jobOpen} onClose={() => setJobOpen(false)} title="Create Job Opening">
        <form onSubmit={(e) => { e.preventDefault(); createJobMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Code</label><Input required value={jobCode} onChange={(e) => setJobCode(e.target.value)} /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Openings</label><Input type="number" min="1" value={jobCount} onChange={(e) => setJobCount(e.target.value)} /></div>
          </div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Role Title</label><Input required value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="e.g. Territory Sales Manager" /></div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Department</label>
            <Select className="w-full" value={jobDept} onChange={(e) => setJobDept(e.target.value)}>
              <option value="">Unassigned</option>
              {(meta?.departments ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setJobOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createJobMut.isPending}>Create Job</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={candOpen} onClose={() => setCandOpen(false)} title="Add Candidate">
        <form onSubmit={(e) => { e.preventDefault(); createCandMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div><label className="mb-1 block font-medium text-ink-secondary">Full Name</label><Input required value={candName} onChange={(e) => setCandName(e.target.value)} /></div>
          <div><label className="mb-1 block font-medium text-ink-secondary">Email</label><Input required type="email" value={candEmail} onChange={(e) => setCandEmail(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Source</label><Input value={candSource} onChange={(e) => setCandSource(e.target.value)} /></div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Job Opening</label>
              <Select className="w-full" value={candJobId} onChange={(e) => setCandJobId(e.target.value)}>
                {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCandOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createCandMut.isPending}>Add Candidate</Button>
          </div>
        </form>
      </Dialog>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-[13.5px]">Interviews &amp; Feedback</CardTitle>
          <Button
            size="sm"
            variant="secondary"
            disabled={apps.length === 0}
            onClick={() => { setIntAppId(apps[0]?.id ?? ''); setIntOpen(true); }}
          >
            <Plus className="h-3.5 w-3.5" /> Schedule Interview
          </Button>
        </CardHeader>
        <CardContent>
          <div className="space-y-2 text-[12.5px]">
            {(interviewsQ.data?.items ?? []).map((iv) => {
              const app = apps.find((a) => a.id === iv.job_application_id);
              const cand = app ? candMap.get(app.candidate_id) : undefined;
              const job = app ? jobMap.get(app.job_opening_id) : undefined;
              return (
                <div key={iv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle px-3 py-2">
                  <div>
                    <div className="font-medium text-ink-primary">{iv.round_name} · {cand?.full_name ?? 'Candidate'} {job ? `(${job.title})` : ''}</div>
                    <div className="font-mono-num text-[11px] text-ink-muted">
                      {new Date(iv.scheduled_at).toLocaleString()} · {iv.duration_minutes}m
                      {iv.recommendation ? ` · ${iv.recommendation.replace('_', ' ')}` : ''}
                    </div>
                    {iv.feedback && <div className="mt-0.5 text-[11.5px] text-ink-secondary">{iv.feedback}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={iv.status.toUpperCase()} />
                    <Button size="sm" variant="secondary" onClick={() => { setFbRow(iv); setFbRec((iv.recommendation as 'strong_hire' | 'hire' | 'hold' | 'no_hire') || 'hire'); setFbNotes(iv.feedback ?? ''); }}>
                      Feedback
                    </Button>
                  </div>
                </div>
              );
            })}
            {(interviewsQ.data?.items ?? []).length === 0 && (
              <div className="py-4 text-center text-ink-muted">No interviews scheduled yet.</div>
            )}
          </div>
        </CardContent>
      </Card>

      <Dialog open={intOpen} onClose={() => setIntOpen(false)} title="Schedule Interview">
        <form onSubmit={(e) => { e.preventDefault(); scheduleMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Application *</label>
            <Select required className="w-full" value={intAppId} onChange={(e) => setIntAppId(e.target.value)}>
              {apps.map((a) => {
                const c = candMap.get(a.candidate_id);
                const j = jobMap.get(a.job_opening_id);
                return <option key={a.id} value={a.id}>{c?.full_name ?? a.id.slice(0, 8)} · {j?.title ?? 'Role'}</option>;
              })}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Round Name *</label><Input required value={intRound} onChange={(e) => setIntRound(e.target.value)} /></div>
            <div><label className="mb-1 block font-medium text-ink-secondary">Scheduled At *</label><Input required type="datetime-local" value={intDate} onChange={(e) => setIntDate(e.target.value)} /></div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Interviewer</label>
            <Select className="w-full" value={intInterviewer} onChange={(e) => setIntInterviewer(e.target.value)}>
              <option value="">Unassigned</option>
              {(businessData?.employees ?? []).filter((e) => Boolean(e.dbId)).map((e) => (
                <option key={e.dbId} value={e.dbId}>{e.name} ({e.id})</option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setIntOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={scheduleMut.isPending}>{scheduleMut.isPending ? 'Scheduling...' : 'Schedule'}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={Boolean(fbRow)} onClose={() => setFbRow(null)} title={`Interview Feedback · ${fbRow?.round_name ?? ''}`}>
        <form onSubmit={(e) => { e.preventDefault(); feedbackMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Recommendation</label>
            <Select className="w-full" value={fbRec} onChange={(e) => setFbRec(e.target.value as 'strong_hire' | 'hire' | 'hold' | 'no_hire')}>
              <option value="strong_hire">Strong Hire</option>
              <option value="hire">Hire</option>
              <option value="hold">Hold</option>
              <option value="no_hire">No Hire</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Feedback Notes</label>
            <Textarea rows={3} value={fbNotes} onChange={(e) => setFbNotes(e.target.value)} placeholder="Strengths, concerns, hiring recommendation..." />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setFbRow(null)}>Cancel</Button>
            <Button type="submit" disabled={feedbackMut.isPending}>{feedbackMut.isPending ? 'Saving...' : 'Save Feedback'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

interface AttSummary {
  total_records: number;
  by_status: Record<string, number>;
  department_absenteeism: Record<string, number>;
  missing_attendance_today: { employee_id: string; employee_code: string; name: string }[];
  repeated_late_employees: { employee_id: string; employee_code: string; name: string; late_count: number }[];
}

export function AttendanceFullPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const { data } = useBusinessData();
  const qc = useQueryClient();

  const today = new Date().toISOString().slice(0, 10);
  const [markOpen, setMarkOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [empId, setEmpId] = useState('');
  const [attDate, setAttDate] = useState(today);
  const [attStatus, setAttStatus] = useState('present');
  const [csvText, setCsvText] = useState(`employee_code,attendance_date,status\n`);
  const [preview, setPreview] = useState<CsvImportPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const sumQ = useQuery({
    queryKey: ['hr-att-summary', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<AttSummary>('/api/v1/hr/attendance/summary', { tenantId: activeTenantId ?? undefined }),
  });

  const listQ = useQuery({
    queryKey: ['hr-att-list', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: { id: string; employee_id: string; attendance_date: string; status: string; source: string }[] }>('/api/v1/hr/attendance', { tenantId: activeTenantId ?? undefined }),
  });

  const markMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/hr/attendance', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          employee_id: empId || data?.employees?.[0]?.dbId,
          attendance_date: attDate,
          status: attStatus,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-att-summary', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['hr-att-list', activeTenantId] });
      pushToast('Attendance recorded', `${attDate} saved.`, 'success');
      setMarkOpen(false);
    },
    onError: (err: Error) => pushToast('Mark failed', err.message, 'error'),
  });

  const runImport = async (commit: boolean) => {
    if (!activeTenantId) return;
    const rows = parseGenericCsv(csvText);
    if (rows.length === 0) {
      pushToast('No rows', 'Provide CSV header + rows.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<CsvImportPreview>('/api/v1/hr/attendance/import', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ rows, commit }),
      });
      setPreview(res);
      if (commit) {
        qc.invalidateQueries({ queryKey: ['hr-att-summary', activeTenantId] });
        qc.invalidateQueries({ queryKey: ['hr-att-list', activeTenantId] });
        pushToast('Attendance imported', `Inserted ${res.inserted_count ?? 0} row(s).`, 'success');
        setImportOpen(false);
        setPreview(null);
      }
    } catch (err) {
      pushToast('Import failed', err instanceof Error ? err.message : 'Invalid CSV.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (sumQ.isLoading || listQ.isLoading) return <LoadingSkeleton />;
  if (sumQ.isError || listQ.isError) return <QueryError message="Unable to load attendance." onRetry={() => { void sumQ.refetch(); void listQ.refetch(); }} />;
  const s = sumQ.data;
  const empMap = new Map((data?.employees ?? []).filter((e) => e.dbId).map((e) => [e.dbId as string, e]));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Attendance & Exceptions"
        description={`Daily register, CSV import, missing attendance alerts, and absenteeism analytics (${today}).`}
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => { setPreview(null); setImportOpen(true); }}><Upload className="h-3.5 w-3.5" /> Import CSV</Button>
            <Button onClick={() => setMarkOpen(true)} disabled={!data?.employees?.length}><Plus className="h-3.5 w-3.5" /> Mark Attendance</Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Total Records" value={String(s?.total_records ?? 0)} sublabel={`${s?.by_status?.present ?? 0} present · ${s?.by_status?.late ?? 0} late`} to="/people/attendance" />
        <KpiCard label="Missing Today" value={String(s?.missing_attendance_today.length ?? 0)} sublabel="Active employees unmarked" trend={(s?.missing_attendance_today.length ?? 0) > 0 ? 'Alert' : 'Clear'} trendPositive={(s?.missing_attendance_today.length ?? 0) === 0} to="/people/attendance" />
        <KpiCard label="Repeated Late (2+)" value={String(s?.repeated_late_employees.length ?? 0)} sublabel="Flagged for HR review" to="/people/attendance" />
        <KpiCard label="Absent Entries" value={String(s?.by_status?.absent ?? 0)} sublabel={`${Object.keys(s?.department_absenteeism ?? {}).length} departments`} to="/people/attendance" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-1.5 text-[13.5px]"><AlertTriangle className="h-4 w-4 text-amber-500" /> Missing Attendance Today</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-[12px]">
            {(s?.missing_attendance_today ?? []).slice(0, 8).map((e) => (
              <div key={e.employee_id} className="flex items-center justify-between border-b border-border-subtle pb-1.5 last:border-0">
                <span className="font-medium">{e.name}</span>
                <span className="font-mono-num text-ink-muted">{e.employee_code}</span>
              </div>
            ))}
            {(s?.missing_attendance_today.length ?? 0) === 0 && <div className="py-4 text-center text-ink-muted">All active employees marked today.</div>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-1.5 text-[13.5px]"><Clock className="h-4 w-4 text-red-500" /> Repeated Late &amp; Dept Absenteeism</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-[12px]">
            {(s?.repeated_late_employees ?? []).slice(0, 5).map((e) => (
              <div key={e.employee_id} className="flex items-center justify-between border-b border-border-subtle pb-1.5 last:border-0">
                <span><strong>{e.name}</strong> <span className="font-mono-num text-ink-muted">({e.employee_code})</span></span>
                <StatusBadge status={`${e.late_count}x LATE`} />
              </div>
            ))}
            {Object.entries(s?.department_absenteeism ?? {}).length > 0 && (
              <div className="flex flex-wrap gap-2 pt-2">
                {Object.entries(s?.department_absenteeism ?? {}).map(([d, c]) => (
                  <span key={d} className="rounded-md border border-border-subtle bg-surface-subtle px-2 py-1 text-[11px]">{d}: <strong>{c}</strong> absent</span>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Date</TableHead><TableHead>Employee</TableHead><TableHead>Status</TableHead><TableHead>Source</TableHead></tr></TableHeader>
          <TableBody>
            {(listQ.data?.items ?? []).slice(0, 60).map((r) => {
              const emp = empMap.get(r.employee_id);
              return (
                <TableRow key={r.id}>
                  <TableCell className="font-mono-num text-ink-muted">{r.attendance_date}</TableCell>
                  <TableCell className="font-medium">{emp ? `${emp.name} (${emp.id})` : r.employee_id.slice(0, 8)}</TableCell>
                  <TableCell><StatusBadge status={r.status.toUpperCase()} /></TableCell>
                  <TableCell className="font-mono-num text-[11px] text-ink-muted">{r.source}</TableCell>
                </TableRow>
              );
            })}
            {(listQ.data?.items.length ?? 0) === 0 && <TableRow><TableCell colSpan={4} className="py-8 text-center text-ink-muted">No attendance records yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={markOpen} onClose={() => setMarkOpen(false)} title="Mark / Record Attendance">
        <form onSubmit={(e) => { e.preventDefault(); markMut.mutate(); }} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Employee</label>
            <Select className="w-full" value={empId} onChange={(e) => setEmpId(e.target.value)}>
              {(data?.employees ?? []).filter((e) => e.dbId).map((e) => <option key={e.dbId} value={e.dbId}>{e.id} · {e.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block font-medium text-ink-secondary">Date</label><Input required type="date" value={attDate} onChange={(e) => setAttDate(e.target.value)} /></div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Status</label>
              <Select className="w-full" value={attStatus} onChange={(e) => setAttStatus(e.target.value)}>
                {['present', 'absent', 'late', 'leave', 'half_day', 'holiday', 'weekend'].map((st) => <option key={st} value={st}>{st}</option>)}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMarkOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={markMut.isPending}>Save</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={importOpen} onClose={() => setImportOpen(false)} title="Import Attendance CSV">
        <div className="space-y-3 text-[12.5px]">
          <Textarea rows={6} className="font-mono-num text-[11.5px]" value={csvText} onChange={(e) => setCsvText(e.target.value)} placeholder="employee_code,attendance_date,status&#10;T-EMP-001,2026-12-20,present" />
          {preview && (
            <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 text-[12px]">
              <span className="text-emerald-600 font-medium">Valid: {preview.valid_count}</span> ·{' '}
              <span className="text-amber-600 font-medium">Duplicates: {preview.duplicate_count}</span> ·{' '}
              <span className="text-red-600 font-medium">Invalid: {preview.invalid_count}</span>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button variant="secondary" disabled={busy} onClick={() => runImport(false)}>Preview</Button>
            <Button disabled={busy || !preview || preview.valid_count === 0} onClick={() => runImport(true)}>Commit {preview?.valid_count ?? 0}</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
