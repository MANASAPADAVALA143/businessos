import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Send, Trash2, UserPlus } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBusinessData, useWorkspaceMeta } from '@/hooks/useBusinessData';
import { useWorkspace } from '@/hooks/useWorkspace';
import { apiRequest } from '@/lib/apiClient';
import { LoadingSkeleton, PageHeader, liveQueryFallback, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface TeamMember {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  is_owner: boolean;
  all_branches: boolean;
  status: string;
  roles: { id: string; code: string; name: string }[];
  created_at: string;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

interface InvitationItem {
  id: string;
  email: string;
  status: string;
  expires_at: string;
  created_at: string;
}

export function CompanySettingsPage() {
  const { activeMembership, activeTenantId, refreshMemberships } = useAuth();
  const { pushToast } = useWorkspace();
  const tenant = activeMembership?.tenants;
  const [displayName, setDisplayName] = useState(tenant?.display_name ?? '');
  const [legalName, setLegalName] = useState(tenant?.legal_name ?? tenant?.display_name ?? '');
  const [timezone, setTimezone] = useState(tenant?.timezone ?? 'Asia/Kolkata');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/admin/tenant', {
        method: 'PATCH',
        tenantId: activeTenantId,
        body: JSON.stringify({
          display_name: displayName.trim(),
          legal_name: legalName.trim(),
          timezone: timezone.trim(),
        }),
      });
      await refreshMemberships();
      pushToast('Company settings saved', 'Company profile updated.', 'success');
    } catch (err) {
      pushToast('Save blocked', err instanceof Error ? err.message : 'Owner permission is required.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="Company Settings" description="Live company configuration for this workspace." />
      <Card className="max-w-2xl space-y-4 p-5">
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-ink-secondary">Display Name</label>
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-ink-secondary">Legal Name</label>
            <Input value={legalName} onChange={(e) => setLegalName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-ink-secondary">Base Currency</label>
            <Input readOnly value={tenant?.base_currency ?? 'INR'} className="font-mono-num" />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-ink-secondary">Timezone</label>
            <Input value={timezone} onChange={(e) => setTimezone(e.target.value)} className="font-mono-num" />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-ink-secondary">Industry Pack</label>
            <Input readOnly value={tenant?.industry_pack ?? 'trading_distribution'} className="font-mono-num" />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-ink-secondary">Tenant ID</label>
            <Input readOnly value={tenant?.id ?? '—'} className="font-mono-num text-[11.5px]" />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Settings'}</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function BranchesPage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const { data: meta, isLoading, isError, error, refetch } = useWorkspaceMeta();
  const [branchOpen, setBranchOpen] = useState(false);
  const [whOpen, setWhOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [branchForm, setBranchForm] = useState({ code: '', name: '' });
  const [whForm, setWhForm] = useState({ branch_id: '', code: '', name: '' });
  const liveFallback = liveQueryFallback({ isLoading, isError, data: meta, error, refetch });
  if (liveFallback) return liveFallback;
  if (!meta) return <LoadingSkeleton />;

  const createBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/admin/branches', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ code: branchForm.code, name: branchForm.name }),
      });
      qc.invalidateQueries({ queryKey: ['business-os-meta', activeTenantId] });
      pushToast('Branch created', `${branchForm.name} saved.`, 'success');
      setBranchOpen(false);
    } catch (err) {
      pushToast('Branch blocked', err instanceof Error ? err.message : 'Check unique code and permissions.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const createWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/admin/warehouses', {
        method: 'POST',
        tenantId: activeTenantId,
        body: JSON.stringify({ branch_id: whForm.branch_id || meta.branches[0]?.id, code: whForm.code, name: whForm.name }),
      });
      qc.invalidateQueries({ queryKey: ['business-os-meta', activeTenantId] });
      pushToast('Warehouse created', `${whForm.name} saved.`, 'success');
      setWhOpen(false);
    } catch (err) {
      pushToast('Warehouse blocked', err instanceof Error ? err.message : 'Check unique code and permissions.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Branches & Warehouses"
        description="Live organizational units for this company."
        actions={
          <>
            <Button variant="secondary" onClick={() => setBranchOpen(true)}>Add Branch</Button>
            <Button onClick={() => { setWhForm({ branch_id: meta.branches[0]?.id ?? '', code: '', name: '' }); setWhOpen(true); }}>Add Warehouse</Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {meta.branches.map((b) => (
          <Card key={b.id} className="p-4">
            <div className="flex items-center justify-between">
              <span className="font-mono-num text-[11px] text-ink-muted">{b.code}</span>
              {b.is_headquarters && <StatusBadge status="ACTIVE" />}
            </div>
            <h3 className="mt-1 text-[14.5px] font-semibold text-ink-primary">{b.name}</h3>
            <div className="mt-2 text-[11.5px] text-ink-muted">
              Warehouses: {meta.warehouses.filter((w) => w.branch_id === b.id).map((w) => `${w.code} (${w.name})`).join(', ') || 'None'}
            </div>
          </Card>
        ))}
        {meta.branches.length === 0 && (
          <Card className="p-6 text-center text-[12.5px] text-ink-muted md:col-span-2">No branches found.</Card>
        )}
      </div>
      <Dialog open={branchOpen} onClose={() => setBranchOpen(false)} title="Add Branch">
        <form onSubmit={createBranch} className="space-y-3 text-[12.5px]">
          <Input required placeholder="BR-02" value={branchForm.code} onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value })} />
          <Input required placeholder="Pune Branch" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} />
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setBranchOpen(false)}>Cancel</Button><Button type="submit" disabled={saving}>Save Branch</Button></div>
        </form>
      </Dialog>
      <Dialog open={whOpen} onClose={() => setWhOpen(false)} title="Add Warehouse">
        <form onSubmit={createWarehouse} className="space-y-3 text-[12.5px]">
          <select className="flex h-9 w-full rounded-md border border-border-subtle bg-[var(--bg-input)] px-2.5 text-[13px]" value={whForm.branch_id} onChange={(e) => setWhForm({ ...whForm, branch_id: e.target.value })}>
            {meta.branches.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
          </select>
          <Input required placeholder="WH-02" value={whForm.code} onChange={(e) => setWhForm({ ...whForm, code: e.target.value })} />
          <Input required placeholder="Overflow Warehouse" value={whForm.name} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} />
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setWhOpen(false)}>Cancel</Button><Button type="submit" disabled={saving}>Save Warehouse</Button></div>
        </form>
      </Dialog>
    </div>
  );
}

export function UsersRolesPage() {
  const { activeTenantId, user } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [inviteNote, setInviteNote] = useState<string>('');
  const [inviteEmailSent, setInviteEmailSent] = useState<boolean>(false);

  const membersQ = useQuery({
    queryKey: ['team-members', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: TeamMember[] }>('/api/v1/team/members', { tenantId: activeTenantId ?? undefined }),
  });

  const rolesQ = useQuery({
    queryKey: ['team-roles', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: RoleItem[] }>('/api/v1/team/roles', { tenantId: activeTenantId ?? undefined }),
  });

  const invitesQ = useQuery({
    queryKey: ['team-invites', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ items: InvitationItem[] }>('/api/v1/team/invitations', { tenantId: activeTenantId ?? undefined }),
  });

  const inviteMut = useMutation({
    mutationFn: () =>
      apiRequest<{
        invite_url: string;
        note: string;
        email_sent?: boolean;
        email_error?: string | null;
        delivery_mode?: string;
      }>('/api/v1/team/invitations', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role_ids: selectedRoleId ? [selectedRoleId] : [],
          all_branches: true,
        }),
      }),
    onSuccess: (res) => {
      setGeneratedUrl(res.invite_url);
      setInviteEmailSent(Boolean(res.email_sent));
      setInviteNote(res.note || '');
      qc.invalidateQueries({ queryKey: ['team-invites', activeTenantId] });
      if (res.email_sent) {
        pushToast('Invitation emailed', `Sent via Resend to ${inviteEmail.trim()}.`, 'success');
      } else if (res.email_error) {
        pushToast('Email delivery failed', res.email_error, 'warning');
      } else {
        pushToast('Invitation created', 'Copy and share the one-time invite link securely.', 'success');
      }
    },
    onError: (err: Error) => pushToast('Invite failed', err.message, 'error'),
  });

  const resendMut = useMutation({
    mutationFn: (inv: InvitationItem) =>
      apiRequest<{
        invite_url: string;
        note: string;
        email_sent?: boolean;
        email_error?: string | null;
      }>(`/api/v1/team/invitations/${inv.id}/resend`, {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
      }).then((res) => ({ ...res, email: inv.email })),
    onSuccess: (res) => {
      setInviteEmail(res.email);
      setGeneratedUrl(res.invite_url);
      setInviteEmailSent(Boolean(res.email_sent));
      setInviteNote(res.note || '');
      setInviteOpen(true);
      qc.invalidateQueries({ queryKey: ['team-invites', activeTenantId] });
      if (res.email_sent) {
        pushToast('Invitation resent', `Fresh invite email sent via Resend to ${res.email}.`, 'success');
      } else {
        pushToast('Email delivery failed', res.email_error || res.note, 'warning');
      }
    },
    onError: (err: Error) => pushToast('Resend failed', err.message, 'error'),
  });

  const revokeMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/team/invitations/${id}`, { method: 'DELETE', tenantId: activeTenantId ?? undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team-invites', activeTenantId] });
      pushToast('Invitation revoked', 'Link can no longer be redeemed.', 'info');
    },
    onError: (err: Error) => pushToast('Revoke failed', err.message, 'error'),
  });

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'suspended' }) =>
      apiRequest(`/api/v1/team/members/${id}/status`, {
        method: 'PATCH',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team-members', activeTenantId] });
      pushToast('Member status updated', 'Access permissions updated immediately.', 'success');
    },
    onError: (err: Error) => pushToast('Update blocked', err.message, 'error'),
  });

  if (membersQ.isLoading) return <LoadingSkeleton />;
  if (membersQ.isError) return <QueryError message={membersQ.error instanceof Error ? membersQ.error.message : "Unable to load team members."} onRetry={() => void membersQ.refetch()} />;

  const members = membersQ.data?.items ?? [];
  const roles = rolesQ.data?.items ?? [];
  const invites = invitesQ.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & Team Access"
        description="Invite teammates with secure hashed one-time links, assign RBAC roles, and revoke access instantly."
        actions={
          <Button onClick={() => { setGeneratedUrl(null); setInviteEmail(''); setInviteNote(''); setInviteEmailSent(false); setInviteOpen(true); }}>
            <UserPlus className="h-3.5 w-3.5" /> Invite Member
          </Button>
        }
      />

      <div>
        <h3 className="mb-2 text-[13px] font-semibold text-ink-primary">Active &amp; Suspended Members ({members.length})</h3>
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>User</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Action</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.full_name}</TableCell>
                  <TableCell className="text-ink-secondary">{m.email}</TableCell>
                  <TableCell>
                    {m.is_owner ? (
                      'Owner / Admin'
                    ) : (
                      <select
                        className="h-8 rounded-md border border-border-subtle bg-[var(--bg-input)] px-2 text-[12px]"
                        value={m.roles[0]?.id ?? ''}
                        onChange={(e) => {
                          const roleId = e.target.value;
                          if (!roleId) return;
                          void apiRequest(`/api/v1/team/members/${m.id}/roles`, {
                            method: 'PATCH',
                            tenantId: activeTenantId ?? undefined,
                            body: JSON.stringify({ role_ids: [roleId] }),
                          }).then(() => {
                            qc.invalidateQueries({ queryKey: ['team-members', activeTenantId] });
                            pushToast('Role updated', `${m.full_name} reassigned.`, 'success');
                          }).catch((err: Error) => pushToast('Role update blocked', err.message, 'error'));
                        }}
                      >
                        <option value="">Member</option>
                        {roles.filter((r) => r.code !== 'owner').map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </select>
                    )}
                  </TableCell>
                  <TableCell><StatusBadge status={m.status.toUpperCase()} /></TableCell>
                  <TableCell>
                    {m.user_id === user?.id && m.is_owner ? (
                      <span className="text-[11px] text-ink-muted">You</span>
                    ) : m.status === 'active' ? (
                      <Button variant="secondary" size="sm" onClick={() => statusMut.mutate({ id: m.id, status: 'suspended' })}>
                        Suspend
                      </Button>
                    ) : (
                      <Button variant="secondary" size="sm" onClick={() => statusMut.mutate({ id: m.id, status: 'active' })}>
                        Reactivate
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {members.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-center text-ink-muted py-6">No members found.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </div>

      <div>
        <h3 className="mb-2 text-[13px] font-semibold text-ink-primary">Invitations ({invites.length})</h3>
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Email</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>Action</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {invites.map((inv) => (
                <TableRow key={inv.id}>
                  <TableCell className="font-medium">{inv.email}</TableCell>
                  <TableCell><StatusBadge status={inv.status.toUpperCase()} /></TableCell>
                  <TableCell className="font-mono-num text-[11.5px] text-ink-muted">{inv.expires_at.slice(0, 10)}</TableCell>
                  <TableCell>
                    {inv.status === 'pending' ? (
                      <div className="flex items-center gap-1">
                        <Button variant="secondary" size="sm" disabled={resendMut.isPending} onClick={() => resendMut.mutate(inv)}>
                          <Send className="h-3.5 w-3.5" /> Resend Email
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => revokeMut.mutate(inv.id)}>
                          <Trash2 className="h-3.5 w-3.5 text-red-500" /> Revoke
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-ink-muted">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {invites.length === 0 && (
                <TableRow><TableCell colSpan={4} className="text-center text-ink-muted py-6">No invitations sent yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </div>

      <Dialog open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite Team Member">
        {generatedUrl ? (
          <div className="space-y-3">
            <p className="text-[12.5px] text-ink-secondary">
              One-time invite link generated. Share this link securely with <strong>{inviteEmail}</strong>:
            </p>
            <div className="flex items-center gap-2">
              <Input readOnly value={generatedUrl} className="font-mono text-[11px]" />
              <Button
                variant="secondary"
                size="icon"
                onClick={() => {
                  navigator.clipboard.writeText(generatedUrl);
                  pushToast('Copied', 'Invite link copied to clipboard.', 'success');
                }}
                aria-label="Copy link"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <p className={`text-[11.5px] rounded-md border p-2 ${inviteEmailSent ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700' : 'border-amber-500/30 bg-amber-500/10 text-amber-800'}`}>
              {inviteNote || 'Share this one-time link manually.'}
            </p>
            <Button className="w-full" onClick={() => setInviteOpen(false)}>Done</Button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              inviteMut.mutate();
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <label htmlFor="invite-email" className="text-[12px] font-medium text-ink-secondary">Teammate Email</label>
              <Input id="invite-email" type="email" required value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="colleague@company.com" />
            </div>
            <div className="space-y-1">
              <label htmlFor="invite-role" className="text-[12px] font-medium text-ink-secondary">Role</label>
              <select
                id="invite-role"
                value={selectedRoleId}
                onChange={(e) => setSelectedRoleId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-border-subtle bg-[var(--bg-input)] px-2.5 text-[13px] text-ink-primary"
              >
                <option value="">Select role (optional)</option>
                {roles.filter((r) => r.code !== 'owner').map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <Button type="submit" className="w-full" disabled={inviteMut.isPending}>
              {inviteMut.isPending ? 'Creating Invite...' : 'Generate Invite Link'}
            </Button>
          </form>
        )}
      </Dialog>
    </div>
  );
}

export function PermissionsPage() {
  const { activeTenantId } = useAuth();
  const matrixQ = useQuery({
    queryKey: ['permissions-matrix', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => apiRequest<{ roles: { id: string; code: string; name: string; permissions: string[] }[] }>('/api/v1/team/permissions-matrix', { tenantId: activeTenantId ?? undefined }),
  });

  if (matrixQ.isLoading) return <LoadingSkeleton />;
  if (matrixQ.isError) return <QueryError message={matrixQ.error instanceof Error ? matrixQ.error.message : 'Unable to load permissions matrix.'} onRetry={() => void matrixQ.refetch()} />;
  const roles = matrixQ.data?.roles ?? [];
  const modules = Array.from(new Set(roles.flatMap((r) => r.permissions.map((p) => p.split('.')[0])))).sort();

  return (
    <div>
      <PageHeader title="Permissions Matrix" description="Live RBAC keys seeded for this tenant and enforced by FastAPI plus PostgreSQL RLS." />
      <TableContainer>
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Module</TableHead>
              {roles.map((r) => <TableHead key={r.id}>{r.name}</TableHead>)}
            </tr>
          </TableHeader>
          <TableBody>
            {modules.map((mod) => (
              <TableRow key={mod}>
                <TableCell className="font-medium capitalize">{mod}</TableCell>
                {roles.map((r) => {
                  const keys = r.permissions.filter((p) => p.startsWith(`${mod}.`));
                  return <TableCell key={r.id} className="text-[11.5px] text-ink-secondary">{keys.length ? keys.join(', ') : '—'}</TableCell>;
                })}
              </TableRow>
            ))}
            {modules.length === 0 && (
              <TableRow><TableCell colSpan={Math.max(2, roles.length + 1)} className="py-8 text-center text-ink-muted">No role permissions seeded yet. Reload this page after the owner snapshot seeds starter roles.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

export function IntegrationsPage() {
  const { activeTenantId, backendHealth } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ['integrations-registry', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () =>
      apiRequest<{
        items: { id: string; provider: string; name: string; mode: string; status: string; last_synced_at: string | null }[];
        catalog: { provider: string; category: string; name: string; default_mode: string }[];
        events: { id: string; event_type: string; status: string; created_at: string }[];
      }>('/api/v1/integrations', { tenantId: activeTenantId ?? undefined }),
  });

  const registerMut = useMutation({
    mutationFn: (c: { provider: string; name: string }) =>
      apiRequest('/api/v1/integrations', {
        method: 'POST',
        tenantId: activeTenantId ?? undefined,
        body: JSON.stringify({ provider: c.provider, name: c.name, mode: 'simulated' }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['integrations-registry', activeTenantId] });
      pushToast('Connector enabled (Simulated)', 'Registered in sandbox dry-run mode — no external data sent.', 'success');
    },
    onError: (err: Error) => pushToast('Registration failed', err.message, 'error'),
  });

  const testMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ simulated: boolean }>(`/api/v1/integrations/${id}/test`, { method: 'POST', tenantId: activeTenantId ?? undefined }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['integrations-registry', activeTenantId] });
      pushToast('Dry-run succeeded', res.simulated ? 'Simulated event logged (no live call).' : 'Live ping succeeded.', 'success');
    },
    onError: (err: Error) => pushToast('Test failed', err.message, 'error'),
  });

  const coreList = [
    ['Company database', backendHealth?.supabase.schema.ready ? 'ACTIVE' : 'PENDING', 'Live multi-tenant records with tenant isolation'],
    ['Application API', backendHealth?.status === 'ok' ? 'ACTIVE' : 'PENDING', 'Signed-in access, rate limiting, audit trail'],
  ];

  const items = q.data?.items ?? [];
  const catalog = q.data?.catalog ?? [];
  const events = q.data?.events ?? [];
  const installed = new Map(items.map((i) => [i.provider, i]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Integrations & Connector Framework"
        description="Honest live status distinguishing Active core services from Simulated sandbox adapters. n8n is optional glue, never a business ledger."
      />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {coreList.map(([name, st, desc]) => (
          <Card key={name} className="flex items-start justify-between gap-3 p-4">
            <div><div className="text-[13.5px] font-semibold">{name}</div><div className="mt-0.5 text-[12px] text-ink-muted">{desc}</div></div>
            <StatusBadge status={st} />
          </Card>
        ))}
      </div>

      <div>
        <h3 className="mb-2 text-[13.5px] font-semibold">Reusable External Connectors (HRMS · CRM · ERP · Comms · n8n)</h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {catalog.map((c) => {
            const reg = installed.get(c.provider);
            return (
              <Card key={c.provider} className="flex flex-col justify-between gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10.5px] font-medium uppercase tracking-wide text-ink-muted">{c.category}</div>
                    <div className="text-[13px] font-semibold">{c.name}</div>
                  </div>
                  <StatusBadge status={reg ? (reg.mode === 'live' ? 'ACTIVE' : 'SIMULATED') : 'PLANNED'} />
                </div>
                {reg ? (
                  <Button variant="secondary" size="sm" onClick={() => testMut.mutate(reg.id)} disabled={testMut.isPending}>
                    Run Simulated Test Event
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => registerMut.mutate({ provider: c.provider, name: c.name })} disabled={registerMut.isPending}>
                    Enable Sandbox Adapter
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-[13.5px] font-semibold">Execution Log ({events.length})</h3>
        <TableContainer>
          <Table>
            <TableHeader><tr><TableHead>Event Type</TableHead><TableHead>Status</TableHead><TableHead>Timestamp</TableHead></tr></TableHeader>
            <TableBody>
              {events.map((ev) => (
                <TableRow key={ev.id}>
                  <TableCell className="font-mono-num text-[12px]">{ev.event_type}</TableCell>
                  <TableCell><StatusBadge status={ev.status.toUpperCase()} /></TableCell>
                  <TableCell className="font-mono-num text-[11.5px] text-ink-muted">{ev.created_at.slice(0, 19).replace('T', ' ')}</TableCell>
                </TableRow>
              ))}
              {events.length === 0 && (
                <TableRow><TableCell colSpan={3} className="py-6 text-center text-ink-muted">No integration events recorded yet. Enable a sandbox adapter and run a test event.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
    </div>
  );
}

export function AuditLogsPage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback) return liveFallback;
  if (!data) return <LoadingSkeleton />;
  return (
    <div>
      <PageHeader title="Immutable Audit Logs" description="Append-only security and transaction events for this company." />
      <TableContainer>
        <Table>
          <TableHeader><tr><TableHead>Timestamp</TableHead><TableHead>Actor</TableHead><TableHead>Action</TableHead><TableHead>Entity</TableHead><TableHead>Correlation ID</TableHead></tr></TableHeader>
          <TableBody>
            {data.auditLogs.map((l, idx) => (
              <TableRow key={`${l.time}-${idx}`}>
                <TableCell className="font-mono-num text-[11.5px] text-ink-muted">{l.time}</TableCell>
                <TableCell className="font-mono-num">{l.actor}</TableCell>
                <TableCell className="font-mono-num text-[11.5px]">{l.action}</TableCell>
                <TableCell className="font-mono-num">{l.resource}</TableCell>
                <TableCell className="font-mono-num text-[11px] text-ink-muted">{l.note || '—'}</TableCell>
              </TableRow>
            ))}
            {data.auditLogs.length === 0 && (
              <TableRow><TableCell colSpan={5} className="py-6 text-center text-ink-muted">No audit events recorded yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
