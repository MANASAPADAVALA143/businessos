import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FileSpreadsheet, Lock, Plus, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DB_QUERY_KEY, useBusinessData, useBusinessMutations, useWorkspaceMeta } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import type { Employee } from '@/types';
import { formatINR, formatNumber } from '@/lib/utils';
import { KpiCard, LoadingSkeleton, PageHeader, liveQueryFallback } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { EmployeeEditSection, EmployeeExportImportButtons } from './HRWorkflows';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, Drawer } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface PayrollValidationReport {
  period_label: string;
  row_count: number;
  exception_count: number;
  total_gross?: number | string;
  total_deductions?: number | string;
  total_net?: number | string;
  summary?: {
    total_gross?: number | string;
    total_deductions?: number | string;
    total_net?: number | string;
    department_costs?: Record<string, number | string>;
  };
  exceptions: Array<{
    row: number;
    employee_code: string;
    issue?: string;
    message?: string;
    severity: string;
    amount: number | string;
  }>;
  department_totals?: Record<string, number | string>;
  journal_draft?: {
    total_debit?: number | string;
    total_credit?: number | string;
    balanced?: boolean;
    lines?: Array<{ account_code?: string; description?: string; debit?: number | string; credit?: number | string }>;
  };
}

export function HRDashboardPage() {
  const { activeTenantId } = useAuth();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const expensesQ = useQuery({
    queryKey: ['hr-expenses-live', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: Array<{ status?: string }> }>('/api/v1/hr/expenses', { tenantId: activeTenantId ?? undefined }),
  });
  const navigate = useNavigate();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const activeCount = data.employees.filter((e) => e.status !== 'Inactive').length;
  const inactiveCount = data.employees.length - activeCount;
  const present = data.employees.filter((e) => e.todayStatus === 'Present' || e.todayStatus === 'Late').length;
  const onLeave = data.employees.filter((e) => e.todayStatus === 'Leave').length;
  const pendingLv = data.leaveRequests.filter((l) => l.status === 'PENDING').length;
  const pendingExpenses = (expensesQ.data?.items ?? []).filter((ex) => String(ex.status ?? '').toLowerCase() === 'submitted' || String(ex.status ?? '').toLowerCase() === 'pending').length;
  const cutoff30 = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  const newJoiners = data.employees.filter((e) => (e.joiningDate ?? '') >= cutoff30).length;
  const payrollCost = data.employees.filter((e) => e.status !== 'Inactive').reduce((s, e) => s + e.monthlyCtc, 0);
  const attendancePct = data.employees.length > 0 ? Math.round((present / data.employees.length) * 100) : 0;

  const deptCounts = Object.entries(
    data.employees.reduce<Record<string, number>>((acc, e) => {
      acc[e.department] = (acc[e.department] || 0) + 1;
      return acc;
    }, {}),
  ).map(([department, count]) => ({ department, count }));

  const deptCosts = Object.entries(
    data.employees
      .filter((e) => e.status !== 'Inactive')
      .reduce<Record<string, number>>((acc, e) => {
        acc[e.department] = (acc[e.department] || 0) + e.monthlyCtc;
        return acc;
      }, {}),
  ).map(([department, cost]) => ({ department, cost }));

  return (
    <div>
      <PageHeader
        title="HR Dashboard"
        description={`Workforce health, attendance, leaves, and payroll validation across ${data.employees.length} employees.`}
        actions={<Button onClick={() => navigate('/ai/hr-assistant')}><Sparkles className="h-3.5 w-3.5" /> Ask HR Assistant</Button>}
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-8">
        <KpiCard label="Total Employees" value={formatNumber(data.employees.length)} sublabel={`${activeCount} active / ${inactiveCount} inactive`} to="/people/employees" />
        <KpiCard label="New Joiners (30d)" value={formatNumber(newJoiners)} sublabel="Recent onboarding" to="/people/employees" />
        <KpiCard label="Present Today" value={formatNumber(present)} sublabel={`${attendancePct}% attendance`} to="/people/attendance" />
        <KpiCard label="On Leave Today" value={formatNumber(onLeave)} sublabel="Approved absences" to="/people/leave" />
        <KpiCard label="Pending Leaves" value={formatNumber(pendingLv)} sublabel="Awaiting review" trend={pendingLv > 0 ? 'Action' : 'Clear'} trendPositive={pendingLv === 0} to="/people/leave" />
        <KpiCard label="Pending Expenses" value={formatNumber(pendingExpenses)} sublabel="Claims awaiting review" trend={pendingExpenses > 0 ? 'Action' : 'Clear'} trendPositive={pendingExpenses === 0} to="/people/expenses" />
        <KpiCard label="Open Positions" value={formatNumber(data.jobs.length)} sublabel={`${deptCounts.length} departments`} to="/people/recruitment" />
        <KpiCard label="Monthly Payroll" value={payrollCost > 0 ? formatINR(payrollCost) : 'Restricted'} sublabel="Draft only (no payout)" to="/people/payroll" />
      </div>
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Department Distribution</CardTitle></CardHeader>
          <CardContent className="h-64">
            {deptCounts.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deptCounts}>
                  <XAxis dataKey="department" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-[12.5px] text-ink-muted">
                No employees added yet. Add employees from the Employee Directory.
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Department-wise Employee Cost (Monthly)</CardTitle></CardHeader>
          <CardContent className="h-64">
            {deptCosts.some((d) => d.cost > 0) ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deptCosts}>
                  <XAxis dataKey="department" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                  <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}K`} />
                  <Tooltip formatter={(val: unknown) => formatINR(Number(val ?? 0))} />
                  <Bar dataKey="cost" fill="var(--chart-2, #10b981)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-[12.5px] text-ink-muted">
                Compensation data restricted or not configured for departments.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Recent Leave Requests</CardTitle></CardHeader>
          <CardContent className="space-y-2.5">
            {data.leaveRequests.slice(0, 8).map((lv) => (
              <div key={lv.id} className="flex items-center justify-between border-b border-border-subtle pb-2 last:border-0">
                <div>
                  <div className="text-[12.5px] font-medium">{lv.employee} · {lv.type}</div>
                  <div className="font-mono-num text-[11px] text-ink-muted">{lv.from} to {lv.to} ({lv.days}d)</div>
                </div>
                <StatusBadge status={lv.status} />
              </div>
            ))}
            {data.leaveRequests.length === 0 && (
              <div className="py-8 text-center text-[12.5px] text-ink-muted">No leave requests recorded yet.</div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function EmployeesPage() {
  const { activeTenantId, activeMembership } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { data: meta } = useWorkspaceMeta();
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('ALL');
  const [selected, setSelected] = useState<Employee | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    employee_code: '',
    first_name: '',
    last_name: '',
    work_email: '',
    designation: '',
    department_id: '',
    branch_id: '',
    joining_date: new Date().toISOString().slice(0, 10),
    employment_type: 'full_time' as 'full_time' | 'part_time' | 'contract' | 'intern',
  });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const depts = ['ALL', ...Array.from(new Set(data.employees.map((e) => e.department)))];
  const list = data.employees
    .filter((e) => dept === 'ALL' || e.department === dept)
    .filter((e) => !search || `${e.id} ${e.name} ${e.designation}`.toLowerCase().includes(search.toLowerCase()));
  const canSeeComp = Boolean(activeMembership?.is_owner);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/hr/employees', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({
          employee_code: form.employee_code.trim().toUpperCase(),
          first_name: form.first_name.trim(),
          last_name: form.last_name.trim(),
          work_email: form.work_email.trim() || null,
          designation: form.designation.trim(),
          department_id: form.department_id || null,
          branch_id: form.branch_id || null,
          joining_date: form.joining_date,
          employment_type: form.employment_type,
        }),
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      pushToast('Employee added', `${form.first_name} ${form.last_name} saved.`, 'success');
      setAddOpen(false);
      setForm({
        employee_code: '',
        first_name: '',
        last_name: '',
        work_email: '',
        designation: '',
        department_id: '',
        branch_id: '',
        joining_date: new Date().toISOString().slice(0, 10),
        employment_type: 'full_time',
      });
    } catch (err) {
      pushToast('Failed to add employee', err instanceof Error ? err.message : 'Unknown error', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Employee Directory"
        description={`${data.employees.length} employees. Compensation is strictly separated behind hr.compensation.read.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <EmployeeExportImportButtons />
            <Button onClick={() => setAddOpen(true)}><Plus className="h-3.5 w-3.5" /> Add Employee</Button>
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employee, ID, role..." className="w-64" />
        <Select value={dept} onChange={(e) => setDept(e.target.value)}>
          {depts.map((d) => <option key={d} value={d}>{d === 'ALL' ? 'All Departments' : d}</option>)}
        </Select>
      </div>
      <TableContainer>
        <Table>
          <TableHeader>
            <tr><TableHead>ID</TableHead><TableHead>Name</TableHead><TableHead>Department</TableHead><TableHead>Designation</TableHead><TableHead>Manager</TableHead><TableHead>Location</TableHead><TableHead>Status</TableHead></tr>
          </TableHeader>
          <TableBody>
            {list.map((e) => (
              <TableRow key={e.dbId || e.id} className="cursor-pointer" onClick={() => setSelected(e)}>
                <TableCell className="font-mono-num text-ink-muted">{e.id}</TableCell>
                <TableCell className="font-medium">{e.name}</TableCell>
                <TableCell>{e.department}</TableCell>
                <TableCell>{e.designation}</TableCell>
                <TableCell className="text-ink-secondary">{e.manager}</TableCell>
                <TableCell className="text-ink-muted">{e.location}</TableCell>
                <TableCell><StatusBadge status={e.status} /></TableCell>
              </TableRow>
            ))}
            {list.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-ink-muted">No employees found. Click <strong>Add Employee</strong> to create your first record.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} subtitle={selected?.id} title={selected?.name ?? ''}>
        {selected && (
          <div className="space-y-4 text-[12.5px]">
            <div className="flex gap-2"><StatusBadge status={selected.status} /><StatusBadge status={selected.todayStatus} /></div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border-subtle bg-surface-subtle p-3.5">
              <div><span className="block text-[11px] text-ink-muted">Department</span><span className="font-medium">{selected.department}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Designation</span><span className="font-medium">{selected.designation}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Manager</span><span>{selected.manager}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Joining Date</span><span className="font-mono-num">{selected.joiningDate}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Work Email</span><span className="break-all">{selected.email || '—'}</span></div>
              <div><span className="block text-[11px] text-ink-muted">Location</span><span>{selected.location}</span></div>
            </div>
            {selected.dbId && (
              <EmployeeEditSection
                key={selected.dbId}
                employeeId={selected.dbId}
                currentDesignation={selected.designation}
                currentStatus={selected.status}
                currentEmail={selected.email}
                onSaved={() => setSelected(null)}
              />
            )}
            <div className="rounded-lg border border-border-strong bg-surface-subtle p-3.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold"><Lock className="h-3.5 w-3.5" /> Compensation (Restricted)</span>
                <StatusBadge status={canSeeComp ? 'AUTHORIZED' : 'RESTRICTED'} />
              </div>
              {canSeeComp ? (
                <p className="mt-1.5 text-[12px] text-ink-muted">
                  Monthly CTC {selected.monthlyCtc > 0 ? formatINR(selected.monthlyCtc) : 'not recorded'} · leave balance {selected.leaveBalance} day(s).
                </p>
              ) : (
                <p className="mt-1.5 text-[12px] text-ink-muted">Requires workspace owner or <code>hr.compensation.read</code> permission.</p>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Add Employee">
        <form onSubmit={handleAdd} className="space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Employee Code *</label>
              <Input required value={form.employee_code} onChange={(e) => setForm({ ...form, employee_code: e.target.value })} placeholder="EMP-001" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Joining Date *</label>
              <Input required type="date" value={form.joining_date} onChange={(e) => setForm({ ...form, joining_date: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">First Name *</label>
              <Input required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} placeholder="Ananya" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Last Name *</label>
              <Input required value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} placeholder="Verma" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Designation *</label>
              <Input required value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} placeholder="Operations Analyst" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Work Email</label>
              <Input type="email" value={form.work_email} onChange={(e) => setForm({ ...form, work_email: e.target.value })} placeholder="ananya@company.com" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Department</label>
              <Select className="w-full" value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })}>
                <option value="">Unassigned</option>
                {(meta?.departments ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Branch</label>
              <Select className="w-full" value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })}>
                <option value="">Default HQ</option>
                {(meta?.branches ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Type</label>
              <Select className="w-full" value={form.employment_type} onChange={(e) => setForm({ ...form, employment_type: e.target.value as typeof form.employment_type })}>
                <option value="full_time">Full-Time</option>
                <option value="part_time">Part-Time</option>
                <option value="contract">Contract</option>
                <option value="intern">Intern</option>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Employee'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function RecruitmentPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader title="Recruitment" description="Open positions and candidate hiring pipeline." />
      {data.jobs.length > 0 ? (
        <div className="mb-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.jobs.map((j) => (
            <Card key={j.id} className="flex items-start justify-between p-4">
              <div>
                <div className="font-mono-num text-[11px] text-ink-muted">{j.id} · {j.dept}</div>
                <div className="mt-0.5 text-[14px] font-semibold">{j.title}</div>
                <div className="mt-0.5 text-[12px] text-ink-muted">{j.location} · {j.applicants} applicants · Open {j.openDays}d</div>
              </div>
              <StatusBadge status={j.stage} />
            </Card>
          ))}
        </div>
      ) : (
        <Card className="mb-5 p-6 text-center text-[12.5px] text-ink-muted">No open job requisitions yet.</Card>
      )}
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Candidate</TableHead><TableHead>Role</TableHead><TableHead>Source</TableHead><TableHead>Stage</TableHead><TableHead>Feedback</TableHead></tr></TableHeader>
          <TableBody>
            {data.candidates.map((c) => (
              <TableRow key={c.name}>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell>{c.role}</TableCell>
                <TableCell>{c.source}</TableCell>
                <TableCell><StatusBadge status={c.stage} /></TableCell>
                <TableCell className="font-mono-num">{c.rating}</TableCell>
              </TableRow>
            ))}
            {data.candidates.length === 0 && (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-ink-muted">No candidates in the pipeline yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function AttendancePage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div>
      <PageHeader title="Attendance" description={`Daily attendance register (${today}).`} />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>ID</TableHead><TableHead>Employee</TableHead><TableHead>Department</TableHead><TableHead>Location</TableHead><TableHead>Today Status</TableHead></tr></TableHeader>
          <TableBody>
            {data.employees.map((e) => (
              <TableRow key={e.dbId || e.id}>
                <TableCell className="font-mono-num text-ink-muted">{e.id}</TableCell>
                <TableCell className="font-medium">{e.name}</TableCell>
                <TableCell>{e.department}</TableCell>
                <TableCell className="text-ink-muted">{e.location}</TableCell>
                <TableCell><StatusBadge status={e.todayStatus} /></TableCell>
              </TableRow>
            ))}
            {data.employees.length === 0 && (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-ink-muted">No employees available for attendance tracking yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function LeavesPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { data: meta } = useWorkspaceMeta();
  const { decideLeave } = useBusinessMutations();
  const [open, setOpen] = useState(false);
  const [leaveView, setLeaveView] = useState<'list' | 'calendar'>('list');
  const [saving, setSaving] = useState(false);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ employee_id: '', leave_type_id: '', start_date: today, end_date: today, reason: '' });

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  const deptLeaveCounts = Object.entries(
    data.leaveRequests.reduce<Record<string, { pending: number; approved: number }>>((acc, lv) => {
      const dept = lv.department || 'Unassigned';
      acc[dept] = acc[dept] ?? { pending: 0, approved: 0 };
      if (lv.status === 'PENDING') acc[dept].pending += 1;
      if (lv.status === 'APPROVED') acc[dept].approved += 1;
      return acc;
    }, {}),
  );
  const selectedBalance = (meta?.leaveBalances ?? []).find(
    (row) => row.employee_id === form.employee_id && row.leave_type_id === form.leave_type_id,
  );

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !form.employee_id || !form.leave_type_id) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/hr/leave-requests', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify(form),
      });
      qc.invalidateQueries({ queryKey: [DB_QUERY_KEY, activeTenantId] });
      qc.invalidateQueries({ queryKey: ['business-os-meta', activeTenantId] });
      pushToast('Leave submitted', 'Leave request recorded and balance reserved.', 'success');
      setOpen(false);
      setForm({ employee_id: '', leave_type_id: '', start_date: today, end_date: today, reason: '' });
    } catch (err) {
      pushToast('Submission failed', err instanceof Error ? err.message : 'Check employee selection and dates.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Leave Management"
        description="Submit and review employee leave requests with department summary, calendar view, and rejection reasons."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setLeaveView(leaveView === 'list' ? 'calendar' : 'list')}>
              {leaveView === 'list' ? 'Calendar View' : 'Table View'}
            </Button>
            <Button disabled={data.employees.length === 0} onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Submit Leave</Button>
          </div>
        }
      />
      {deptLeaveCounts.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {deptLeaveCounts.map(([dept, counts]) => (
            <div key={dept} className="rounded-md border border-border-subtle bg-surface px-3 py-1.5 text-[11.5px]">
              <span className="font-semibold text-ink-primary">{dept}</span>
              <span className="ml-2 text-amber-600">{counts.pending} pending</span>
              <span className="ml-2 text-emerald-600">{counts.approved} approved</span>
            </div>
          ))}
        </div>
      )}
      {leaveView === 'calendar' && (
        <Card className="mb-4">
          <CardHeader><CardTitle className="text-[13.5px]">Leave Calendar (Timeline)</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3 text-[12px]">
            {data.leaveRequests
              .filter((lv) => lv.status !== 'REJECTED')
              .sort((a, b) => a.from.localeCompare(b.from))
              .map((lv) => (
                <div key={`cal-${lv.id}`} className="flex items-center justify-between rounded-md border border-border-subtle bg-surface-subtle px-3 py-2">
                  <div>
                    <div className="font-medium text-ink-primary">{lv.employee}</div>
                    <div className="font-mono-num text-[11px] text-ink-muted">{lv.from} → {lv.to} ({lv.days}d · {lv.type})</div>
                  </div>
                  <StatusBadge status={lv.status} />
                </div>
              ))}
            {data.leaveRequests.filter((lv) => lv.status !== 'REJECTED').length === 0 && (
              <div className="col-span-full py-6 text-center text-ink-muted">No scheduled or pending leaves.</div>
            )}
          </CardContent>
        </Card>
      )}
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>ID</TableHead><TableHead>Employee</TableHead><TableHead>Type</TableHead><TableHead>Dates</TableHead><TableHead>Days</TableHead><TableHead>Balance</TableHead><TableHead>Reason</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></tr></TableHeader>
          <TableBody>
            {data.leaveRequests.map((lv) => (
              <TableRow key={lv.id}>
                <TableCell className="font-mono-num text-ink-muted">{lv.id.slice(0, 8)}</TableCell>
                <TableCell><div className="font-medium">{lv.employee}</div><div className="text-[11px] text-ink-muted">{lv.department}</div></TableCell>
                <TableCell>{lv.type}</TableCell>
                <TableCell className="font-mono-num text-ink-muted">{lv.from} → {lv.to}</TableCell>
                <TableCell className="font-mono-num">{lv.days}</TableCell>
                <TableCell className="font-mono-num">{lv.availableDays ?? '—'}</TableCell>
                <TableCell className="max-w-xs truncate text-ink-secondary">{lv.reason}</TableCell>
                <TableCell><StatusBadge status={lv.status} /></TableCell>
                <TableCell>
                  {lv.status === 'PENDING' ? (
                    <div className="flex gap-1">
                      <Button size="sm" onClick={() => decideLeave.mutate({ id: lv.id, decision: 'APPROVED' })}>Approve</Button>
                      <Button variant="secondary" size="sm" onClick={() => { setRejectId(lv.id); setRejectReason(''); }}>Reject</Button>
                    </div>
                  ) : '—'}
                </TableCell>
              </TableRow>
            ))}
            {data.leaveRequests.length === 0 && (
              <TableRow><TableCell colSpan={9} className="py-8 text-center text-ink-muted">No leave requests yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} title="Submit Leave Request">
        <form onSubmit={handleSubmitLeave} className="space-y-3 text-[12.5px]">
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Employee *</label>
            <Select required className="w-full" value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
              <option value="">Select employee...</option>
              {data.employees.filter((emp) => Boolean(emp.dbId)).map((emp) => (
                <option key={emp.dbId} value={emp.dbId}>{emp.id} · {emp.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Leave Type *</label>
            <Select required className="w-full" value={form.leave_type_id} onChange={(e) => setForm({ ...form, leave_type_id: e.target.value })}>
              <option value="">Select leave type...</option>
              {(meta?.leaveTypes ?? []).map((lt) => (
                <option key={lt.id} value={lt.id}>{lt.name || lt.code}</option>
              ))}
            </Select>
          </div>
          {form.employee_id && form.leave_type_id && (
            <div className="rounded-md border border-border-subtle bg-surface-subtle px-3 py-2 text-[12px] text-ink-secondary">
              Available balance: <span className="font-mono-num font-medium text-ink-primary">{selectedBalance ? Number(selectedBalance.available_days) : 0}</span> day(s)
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">Start Date *</label>
              <Input required type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-ink-secondary">End Date *</label>
              <Input required type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Reason *</label>
            <Textarea required rows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason for leave..." />
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Submitting...' : 'Submit Leave'}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={Boolean(rejectId)} onClose={() => setRejectId(null)} title="Reject Leave Request">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!rejectId || !rejectReason.trim()) return;
            decideLeave.mutate({ id: rejectId, decision: 'REJECTED', rejectionReason: rejectReason.trim() });
            setRejectId(null);
            setRejectReason('');
          }}
          className="space-y-3 text-[12.5px]"
        >
          <div>
            <label className="mb-1 block font-medium text-ink-secondary">Rejection Reason *</label>
            <Textarea required rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Explain why this leave request is being rejected..." />
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button type="button" variant="secondary" onClick={() => setRejectId(null)}>Cancel</Button>
            <Button type="submit" disabled={!rejectReason.trim() || decideLeave.isPending}>Confirm Reject</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

function parsePayrollCsv(raw: string): Array<{ employee_code: string; gross_amount: number; deductions_amount: number }> {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const start = /employee/i.test(lines[0]) ? 1 : 0;
  const rows: Array<{ employee_code: string; gross_amount: number; deductions_amount: number }> = [];
  for (let i = start; i < lines.length; i++) {
    const parts = lines[i].split(',').map((p) => p.trim());
    if (!parts[0]) continue;
    rows.push({
      employee_code: parts[0],
      gross_amount: Number(parts[1] ?? 0) || 0,
      deductions_amount: Number(parts[2] ?? 0) || 0,
    });
  }
  return rows;
}

export function PayrollIntelligencePage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const [periodLabel, setPeriodLabel] = useState('2026-12');
  const [csvInput, setCsvInput] = useState('employee_code,gross_amount,deductions_amount\n');
  const [running, setRunning] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
  const [report, setReport] = useState<PayrollValidationReport | null>(null);
  const [lastRows, setLastRows] = useState<Array<{ employee_code: string; gross_amount: number; deductions_amount: number }>>([]);

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;

  const handleFile = async (file: File) => {
    const text = await file.text();
    setCsvInput(text);
    pushToast('CSV loaded', `${file.name} ready to validate.`, 'info');
  };

  const handleValidate = async () => {
    if (!activeTenantId) return;
    let rows: Array<{ employee_code: string; gross_amount: number; deductions_amount: number }> = [];
    const trimmed = csvInput.trim();
    try {
      if (trimmed.startsWith('[')) {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) rows = parsed;
      } else {
        rows = parsePayrollCsv(trimmed);
      }
    } catch {
      pushToast('Invalid input', 'Provide valid CSV lines or a JSON array of payroll rows.', 'error');
      return;
    }
    if (rows.length === 0) {
      pushToast('No rows found', 'Add at least one payroll row: employee_code,gross_amount,deductions_amount', 'warning');
      return;
    }

    setRunning(true);
    try {
      const period = periodLabel.trim() || '2026-12';
      const res = await apiRequest<PayrollValidationReport>('/api/v1/hr/payroll/import', {
        method: 'POST',
        tenantId: activeTenantId,
        headers: { 'Idempotency-Key': `payroll-import-${period}-${rows.length}-${JSON.stringify(rows).length}` },
        body: JSON.stringify({ period_label: period, rows }),
      });
      setReport(res);
      setLastRows(rows);
      pushToast('Payroll imported', `Stored and checked ${res.row_count} rows, flagged ${res.exception_count} exceptions.`, res.exception_count > 0 ? 'warning' : 'success');
    } catch (err) {
      pushToast('Validation failed', err instanceof Error ? err.message : 'Check employee records and permissions.', 'error');
    } finally {
      setRunning(false);
    }
  };

  const exceptions = report?.exceptions ?? [];
  const deptCost = report?.summary?.department_costs ?? report?.department_totals ?? {};
  const netPayrollPreview = Number(report?.summary?.total_net ?? report?.total_net ?? 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payroll Intelligence"
        description="Live CSV/JSON validation against the employee directory with balanced journal draft preview. Payout execution is disabled."
        actions={<StatusBadge status="NO PAYOUT EXECUTION" />}
      />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <KpiCard label="Validated Register Rows" value={String(report?.row_count ?? 0)} sublabel={report ? `Period ${report.period_label}` : 'Run validation below'} to="/people/payroll" />
        <KpiCard label="Exceptions Flagged" value={String(report?.exception_count ?? 0)} sublabel={report ? 'Checked against live directory' : 'Pending upload'} trend={report && report.exception_count > 0 ? 'Review' : 'Clear'} trendPositive={!report || report.exception_count === 0} to="/people/payroll" />
        <KpiCard label="Net Payroll Preview" value={formatINR(netPayrollPreview)} sublabel="Draft only (no disbursement)" to="/finance/journals" />
      </div>

      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold">
            <FileSpreadsheet className="h-4 w-4 text-brand-accent" /> Upload or Paste Payroll Register (CSV / JSON)
          </div>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-3 text-[12px] font-medium hover:bg-surface-subtle">
            <Upload className="h-3.5 w-3.5" /> Load CSV File
            <input
              type="file"
              accept=".csv,.json,.txt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-ink-secondary">Period Label</label>
            <Input value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} placeholder="2026-12" />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-[11.5px] font-medium text-ink-secondary">Rows (employee_code,gross_amount,deductions_amount)</label>
            <Textarea
              rows={4}
              className="font-mono-num text-[12px]"
              value={csvInput}
              onChange={(e) => setCsvInput(e.target.value)}
              placeholder={'employee_code,gross_amount,deductions_amount\nEMP-001,85000,12000'}
            />
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-border-subtle pt-3">
          <span className="flex items-center gap-1.5 text-[11.5px] text-ink-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Import persists the register, then validates against live <code>employees</code>. Zero payout or statutory filing executed.
          </span>
          <div className="flex gap-2">
            {report && report.exception_count === 0 && lastRows.length > 0 && (
              <Button
                variant="secondary"
                disabled={handingOff}
                onClick={async () => {
                  if (!activeTenantId) return;
                  setHandingOff(true);
                  try {
                    const handoverPeriod = periodLabel.trim() || '2026-12';
                    const out = await apiRequest<{ journal_draft: { journal_number: string } }>('/api/v1/hr/payroll/handover', {
                      method: 'POST',
                      tenantId: activeTenantId,
                      headers: { 'Idempotency-Key': `payroll-handover-${handoverPeriod}` },
                      body: JSON.stringify({ period_label: handoverPeriod, rows: lastRows }),
                    });
                    pushToast('Sent to Finance', `Draft journal ${out.journal_draft.journal_number} created (no payout executed).`, 'success');
                  } catch (err) {
                    pushToast('Handover failed', err instanceof Error ? err.message : 'Unable to create draft journal.', 'error');
                  } finally {
                    setHandingOff(false);
                  }
                }}
              >
                {handingOff ? 'Sending...' : 'Send Journal Draft to Finance'}
              </Button>
            )}
            <Button onClick={handleValidate} disabled={running}>
              {running ? 'Importing...' : 'Import & Validate'}
            </Button>
          </div>
        </div>
      </Card>

      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Row</TableHead><TableHead>Emp Code</TableHead><TableHead>Issue</TableHead><TableHead>Severity</TableHead><TableHead className="text-right">Amount</TableHead></tr></TableHeader>
          <TableBody>
            {exceptions.map((ex, idx) => (
              <TableRow key={`${ex.row}-${ex.employee_code}-${idx}`}>
                <TableCell className="font-mono-num text-ink-muted">#{ex.row}</TableCell>
                <TableCell className="font-mono-num font-medium">{ex.employee_code}</TableCell>
                <TableCell className="text-ink-secondary">{ex.message || ex.issue}</TableCell>
                <TableCell><StatusBadge status={ex.severity} /></TableCell>
                <TableCell className="text-right font-mono-num">{formatINR(Number(ex.amount ?? 0))}</TableCell>
              </TableRow>
            ))}
            {exceptions.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-ink-muted">
                  {report ? 'No exceptions detected across validated rows.' : 'Run payroll validation above to inspect exceptions and variances.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {Object.keys(deptCost).length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 text-[13.5px] font-semibold">Validated Department-wise Gross Cost</h3>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Object.entries(deptCost).map(([d, v]) => (
              <div key={d} className="rounded-md border border-border-subtle bg-surface-subtle p-3">
                <div className="text-[11px] text-ink-muted">{d}</div>
                <div className="mt-0.5 font-mono-num text-[15px] font-semibold">{formatINR(Number(v ?? 0))}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
