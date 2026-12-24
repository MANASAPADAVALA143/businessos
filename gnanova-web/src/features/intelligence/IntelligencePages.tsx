import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Boxes,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  FileText,
  Landmark,
  Loader2,
  PauseCircle,
  PlayCircle,
  Receipt,
  RefreshCw,
  Send,
  ShieldAlert,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingUp,
  User,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspace } from '@/hooks/useWorkspace';
import { AgentRecord, ChatHistoryTurn, liveApi } from '@/lib/liveApi';
import { LoadingSkeleton, PageHeader, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, Drawer } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const AGENT_ROUTE_BY_KEY: Record<string, string> = {
  business_orchestrator: '/ai/orchestrator',
  sales_agent: '/ai/sales-agent',
  cfo_agent: '/ai/cfo-agent',
  collections_agent: '/ai/collections-agent',
  procurement_agent: '/ai/procurement-agent',
  inventory_agent: '/ai/inventory-agent',
  document_agent: '/ai/document-agent',
  hr_assistant: '/ai/hr-assistant',
};

const AGENT_ORDER = [
  'business_orchestrator',
  'sales_agent',
  'cfo_agent',
  'collections_agent',
  'procurement_agent',
  'inventory_agent',
  'document_agent',
  'hr_assistant',
];

function agentRoute(agentKey: string, domain: string): string {
  if (AGENT_ROUTE_BY_KEY[agentKey]) return AGENT_ROUTE_BY_KEY[agentKey];
  if (domain === 'hr') return '/ai/hr-assistant';
  if (domain === 'sales') return '/ai/sales-agent';
  if (domain === 'finance') return '/ai/cfo-agent';
  if (domain === 'procurement') return '/ai/procurement-agent';
  if (domain === 'inventory') return '/ai/inventory-agent';
  if (domain === 'documents') return '/ai/document-agent';
  if (domain === 'orchestrator') return '/ai/orchestrator';
  return '/ai/activity';
}

function agentVisual(agentKey: string, domain: string) {
  if (agentKey === 'collections_agent') return { icon: Receipt, accent: 'bg-amber-500/10 text-amber-600' };
  if (domain === 'sales') return { icon: TrendingUp, accent: 'bg-sky-500/10 text-sky-600' };
  if (domain === 'finance') return { icon: Landmark, accent: 'bg-emerald-500/10 text-emerald-600' };
  if (domain === 'procurement') return { icon: ShoppingBag, accent: 'bg-indigo-500/10 text-indigo-600' };
  if (domain === 'inventory') return { icon: Boxes, accent: 'bg-teal-500/10 text-teal-600' };
  if (domain === 'documents') return { icon: FileText, accent: 'bg-slate-500/10 text-slate-600' };
  if (domain === 'hr') return { icon: Users, accent: 'bg-rose-500/10 text-rose-600' };
  return { icon: Sparkles, accent: 'bg-brand-soft text-brand-accent' };
}

const EVENT_TRIGGERS: {
  id: 'stock.below_reorder_point' | 'invoice.overdue' | 'po.delayed' | 'documents.exceptions' | 'scheduled.daily_briefing';
  label: string;
  desc: string;
}[] = [
  { id: 'stock.below_reorder_point', label: 'Low-Stock Replenishment', desc: 'Checks available stock, open POs & 30d demand and queues PR drafts.' },
  { id: 'invoice.overdue', label: 'Overdue AR Check', desc: 'Prioritises overdue receivables and queues reminder drafts.' },
  { id: 'po.delayed', label: 'Delayed PO Audit', desc: 'Checks delayed deliveries & three-way match exceptions.' },
  { id: 'documents.exceptions', label: 'Document Exceptions', desc: 'Flags missing files & extraction queue validation errors.' },
  { id: 'scheduled.daily_briefing', label: 'Executive Briefing', desc: 'Cross-department priority briefing from the Business Orchestrator.' },
];

export function AIWorkspacePage() {
  const { activeTenantId, isOwner, hasPermission } = useAuth();
  const canManageAgents = isOwner || hasPermission('agents.manage');
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [showTools, setShowTools] = useState(false);
  const [editingAgent, setEditingAgent] = useState<AgentRecord | null>(null);
  const [policyLevel, setPolicyLevel] = useState<'L0' | 'L1' | 'L2'>('L2');
  const [policyDisabledTools, setPolicyDisabledTools] = useState<string[]>([]);
  const [maxProposalAmt, setMaxProposalAmt] = useState<string>('');
  const [scheduleMinutes, setScheduleMinutes] = useState<string>('');
  const [runningEvent, setRunningEvent] = useState<string | null>(null);

  const agentsQ = useQuery({
    queryKey: ['ai-agents', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => liveApi.listAgents(activeTenantId ?? undefined),
  });

  const automationQ = useQuery({
    queryKey: ['ai-automation-status', activeTenantId],
    enabled: Boolean(activeTenantId) && canManageAgents,
    queryFn: () => liveApi.getAutomationStatus(activeTenantId ?? undefined),
  });

  const toolsQ = useQuery({
    queryKey: ['ai-tools', activeTenantId],
    enabled: Boolean(activeTenantId) && (showTools || Boolean(editingAgent)),
    queryFn: () => liveApi.listAgentTools(activeTenantId ?? undefined),
  });

  const policyMut = useMutation({
    mutationFn: ({
      agentId,
      payload,
    }: {
      agentId: string;
      payload: { max_autonomy_level?: 'L0' | 'L1' | 'L2'; kill_switch_enabled?: boolean; disabled_tools?: string[]; policy_config?: Record<string, unknown> };
    }) => liveApi.updateAgentPolicy(agentId, payload, activeTenantId ?? undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ai-agents', activeTenantId] });
      pushToast('Policy updated', 'Agent governance settings saved to audit log.', 'success');
      setEditingAgent(null);
    },
    onError: (err: Error) => pushToast('Update failed', err.message, 'error'),
  });

  const triggerEventMut = useMutation({
    mutationFn: (eventId: 'stock.below_reorder_point' | 'invoice.overdue' | 'po.delayed' | 'documents.exceptions' | 'scheduled.daily_briefing') =>
      liveApi.triggerAgentEvent(eventId, activeTenantId ?? undefined),
    onMutate: (eventId) => setRunningEvent(eventId),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['ai-agents', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-runs', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-approvals', activeTenantId] });
      pushToast(
        'Check completed',
        res.pending_approval_id ? 'Draft queued in Human Review Queue.' : `Run ${(res.run_id ?? '').slice(0, 8)} completed.`,
        'success',
      );
      navigate('/ai/activity');
    },
    onError: (err: Error) => pushToast('Event run failed', err.message, 'error'),
    onSettled: () => setRunningEvent(null),
  });

  const sweepOutboxMut = useMutation({
    mutationFn: () => liveApi.sweepOutboxNow(activeTenantId ?? undefined),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['ai-automation-status', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-runs', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-approvals', activeTenantId] });
      pushToast('Outbox processed', `${res.processed} event(s) processed, ${res.agent_runs_created.length} agent run(s) triggered.`, 'success');
    },
    onError: (err: Error) => pushToast('Outbox sweep failed', err.message, 'error'),
  });

  const openPolicyModal = (ag: AgentRecord) => {
    setEditingAgent(ag);
    setPolicyLevel(ag.policy.max_autonomy_level);
    setPolicyDisabledTools(ag.policy.disabled_tools ?? []);
    const cfgAmt = ag.policy.policy_config?.max_proposal_amount;
    setMaxProposalAmt(cfgAmt !== undefined && cfgAmt !== null ? String(cfgAmt) : '');
    const cfgSched = ag.policy.policy_config?.schedule_interval_minutes;
    setScheduleMinutes(cfgSched !== undefined && cfgSched !== null ? String(cfgSched) : '');
  };

  if (agentsQ.isLoading) return <LoadingSkeleton />;
  if (agentsQ.isError) return <QueryError message={agentsQ.error instanceof Error ? agentsQ.error.message : 'Unable to load assistants.'} onRetry={() => void agentsQ.refetch()} />;

  const canUseAgent = (ag: AgentRecord) => {
    if (isOwner || hasPermission('agents.manage')) return true;
    switch (ag.effective_domain ?? ag.agent_domain) {
      case 'sales':
        return hasPermission('sales.read');
      case 'finance':
        // Mirrors the API rule: chat is for roles that own finance work, not review-only roles.
        return (
          hasPermission('finance.journals.write') ||
          hasPermission('finance.ar.write') ||
          hasPermission('finance.ap.write') ||
          hasPermission('finance.expenses.write')
        );
      case 'collections':
        return hasPermission('finance.ar.write');
      case 'procurement':
        return hasPermission('procurement.manage') || hasPermission('procurement.request');
      case 'inventory':
        return (
          hasPermission('inventory.adjust') ||
          hasPermission('inventory.transfer') ||
          hasPermission('inventory.count') ||
          hasPermission('fulfilment.manage')
        );
      case 'documents':
        return hasPermission('documents.write');
      case 'hr':
        return (
          hasPermission('hr.payroll.review') ||
          hasPermission('hr.leave.manage') ||
          hasPermission('hr.employees.manage')
        );
      case 'orchestrator':
        return hasPermission('tenant.settings.manage');
      default:
        return false;
    }
  };

  const rawAgents = (agentsQ.data?.items ?? []).filter(canUseAgent);
  const sortedAgents = [...rawAgents].sort((a, b) => {
    const ia = AGENT_ORDER.indexOf(a.agent_key);
    const ib = AGENT_ORDER.indexOf(b.agent_key);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  const orchestrator = sortedAgents.find((a) => a.agent_domain === 'orchestrator');
  const specialists = sortedAgents.filter((a) => a.agent_domain !== 'orchestrator');
  const tools = toolsQ.data?.tools ?? [];
  const runtime = agentsQ.data?.runtime;
  const totalPending = agentsQ.data?.total_pending_approvals ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Assistants"
        description="Pick an assistant to ask questions about your live business data or prepare drafts for human review."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => navigate('/ai/activity')}>
              Review Queue {totalPending > 0 ? `(${totalPending})` : ''}
            </Button>
            <StatusBadge status={runtime?.configured ? 'ACTIVE' : 'PENDING'} />
          </div>
        }
      />

      {runtime && !runtime.configured ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-[12.5px] text-amber-800 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold">AI API Key Required</div>
            <p className="mt-0.5 text-[12px] opacity-90">
              Add an LLM API key in <code>gnanova-api/.env</code> and restart the backend to chat with assistants.
            </p>
          </div>
        </div>
      ) : null}

      {orchestrator ? (
        <Card className="overflow-hidden border-border-subtle bg-gradient-to-r from-[#0b162c] via-[#102544] to-[#0d4a54] p-6 text-white shadow-[var(--shadow-sm)]">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-[#f3d285]">
                <Sparkles className="h-3 w-3" /> All-in-One Executive Assistant · {orchestrator.policy.max_autonomy_level}
              </div>
              <h2 className="mt-2.5 text-[19px] font-semibold tracking-tight">{orchestrator.name}</h2>
              <p className="mt-1 text-[13px] text-slate-200/90">
                Not sure which assistant to pick? Ask anything across sales, finance, stock, procurement, collections, or HR in one place.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {canManageAgents && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="border border-white/20 text-white hover:bg-white/10"
                  onClick={() => openPolicyModal(orchestrator)}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" /> Policy
                </Button>
              )}
              <Button
                onClick={() => navigate('/ai/orchestrator')}
                className="bg-white text-[#0b162c] hover:bg-slate-100"
              >
                Start Chat <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[13.5px] font-semibold text-ink-primary">Department Specialists</h3>
          <span className="text-[12px] text-ink-muted">Drafts always wait for human approval</span>
        </div>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {specialists.map((ag) => {
            const paused = ag.policy.kill_switch_enabled || !ag.is_enabled;
            const { icon: Icon, accent } = agentVisual(ag.agent_key, ag.agent_domain);
            return (
              <Card
                key={ag.id}
                className="group flex flex-col justify-between p-4 transition-colors hover:border-brand-accent/40"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${accent}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-border-subtle bg-surface-subtle px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-ink-secondary">
                        {ag.policy.max_autonomy_level}
                      </span>
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${paused ? 'text-ink-muted' : 'text-emerald-600'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${paused ? 'bg-slate-400' : 'bg-emerald-500'}`} />
                        {paused ? 'Paused' : 'Active'}
                      </span>
                    </div>
                  </div>
                  <h4 className="text-[14.5px] font-semibold text-ink-primary">{ag.name}</h4>
                  <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-ink-muted">{ag.description}</p>
                  <div className="mt-2.5 flex items-center gap-3 font-mono-num text-[10.5px] text-ink-muted">
                    <span>{ag.runs_count} runs</span>
                    <span>·</span>
                    <span>{ag.pending_approvals_count} pending</span>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border-subtle pt-3">
                  {canManageAgents ? (
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => policyMut.mutate({ agentId: ag.id, payload: { kill_switch_enabled: !ag.policy.kill_switch_enabled } })}
                        disabled={policyMut.isPending}
                        className="inline-flex items-center gap-1 text-[11.5px] text-ink-muted transition-colors hover:text-ink-primary disabled:opacity-50"
                      >
                        {paused ? (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-600" /> Resume
                          </>
                        ) : (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-amber-600" /> Pause
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openPolicyModal(ag)}
                        className="inline-flex items-center gap-1 text-[11.5px] text-ink-muted transition-colors hover:text-ink-primary"
                        title="Configure autonomy and tool policy"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Policy
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-ink-muted">Role access</span>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate(agentRoute(ag.agent_key, ag.agent_domain))}
                  >
                    Chat <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            );
          })}
          {sortedAgents.length === 0 && (
            <Card className="p-6 text-center text-[12.5px] text-ink-muted sm:col-span-2 lg:col-span-3 xl:col-span-4">
              <div>Your current role does not include domain AI chat assistants.</div>
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => navigate('/ai/activity')}>
                Open Human Review Queue
              </Button>
            </Card>
          )}
        </div>
      </div>

      {canManageAgents && (
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink-primary">
              <Zap className="h-4 w-4 text-brand-teal" /> Event-Driven & Scheduled Checks (Built-in Python Engine · No n8n)
            </h3>
            {automationQ.data && (
              <p className="mt-0.5 font-mono-num text-[11px] text-ink-muted">
                Scheduler: {automationQ.data.scheduler_active ? 'Active' : 'Idle'} · Outbox processed: {automationQ.data.outbox_processed} · Scheduled runs: {automationQ.data.scheduled_runs}
              </p>
            )}
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={sweepOutboxMut.isPending}
            onClick={() => sweepOutboxMut.mutate()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${sweepOutboxMut.isPending ? 'animate-spin' : ''}`} />
            {sweepOutboxMut.isPending ? 'Sweeping...' : 'Sweep Pending Outbox'}
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {EVENT_TRIGGERS.map((ev) => (
            <Card key={ev.id} className="flex flex-col justify-between p-3.5">
              <div>
                <div className="font-mono-num text-[10.5px] text-brand-teal">{ev.id}</div>
                <div className="mt-1 text-[13px] font-semibold text-ink-primary">{ev.label}</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">{ev.desc}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="mt-3 w-full"
                disabled={Boolean(runningEvent)}
                onClick={() => triggerEventMut.mutate(ev.id)}
              >
                {runningEvent === ev.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
                {runningEvent === ev.id ? 'Running...' : 'Run Check'}
              </Button>
            </Card>
          ))}
        </div>
      </div>
      )}

      <div className="rounded-xl border border-border-subtle bg-surface">
        <button
          type="button"
          onClick={() => setShowTools((prev) => !prev)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-[12.5px] font-medium text-ink-secondary hover:text-ink-primary"
        >
          <span>Governance & Authorized Tools</span>
          <ChevronDown className={`h-4 w-4 transition-transform ${showTools ? 'rotate-180' : ''}`} />
        </button>
        {showTools ? (
          <div className="border-t border-border-subtle p-4">
            <TableContainer>
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>Tool</TableHead>
                    <TableHead>Domain</TableHead>
                    <TableHead>Autonomy</TableHead>
                    <TableHead>Permission</TableHead>
                    <TableHead>Access</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {tools.map((t) => (
                    <TableRow key={t.name}>
                      <TableCell className="font-mono-num text-[12px] font-medium">{t.name}</TableCell>
                      <TableCell className="capitalize">{t.domain}</TableCell>
                      <TableCell className="font-mono-num text-[11.5px]">{t.autonomy}</TableCell>
                      <TableCell className="font-mono-num text-[11.5px] text-ink-muted">{t.required_permission}</TableCell>
                      <TableCell><StatusBadge status={t.allowed_for_user ? 'AUTHORIZED' : 'REJECTED'} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </div>
        ) : null}
      </div>

      <Dialog
        open={Boolean(editingAgent)}
        onClose={() => setEditingAgent(null)}
        title={editingAgent ? `Policy Settings · ${editingAgent.name}` : 'Policy Settings'}
        maxWidth="max-w-lg"
      >
        {editingAgent && (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-ink-primary">Maximum Autonomy Level</label>
              <div className="grid grid-cols-3 gap-2">
                {(['L0', 'L1', 'L2'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setPolicyLevel(lvl)}
                    className={`rounded-lg border px-3 py-2 text-left text-[12px] transition-colors ${
                      policyLevel === lvl
                        ? 'border-brand-accent bg-brand-soft text-brand-accent font-semibold'
                        : 'border-border-subtle bg-surface text-ink-secondary hover:bg-surface-hover'
                    }`}
                  >
                    <div>{lvl}</div>
                    <div className="text-[10.5px] opacity-80">
                      {lvl === 'L0' ? 'Observe only' : lvl === 'L1' ? 'Read & Analyse' : 'Prepare drafts'}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-ink-primary">
                  Max Proposal Amount (INR, optional)
                </label>
                <Input
                  type="number"
                  min="0"
                  value={maxProposalAmt}
                  onChange={(e) => setMaxProposalAmt(e.target.value)}
                  placeholder="e.g. 100000"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-ink-primary">
                  Auto-Schedule Interval (mins, min 15)
                </label>
                <Input
                  type="number"
                  min="15"
                  value={scheduleMinutes}
                  onChange={(e) => setScheduleMinutes(e.target.value)}
                  placeholder="e.g. 1440 for daily"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-ink-primary">
                Disabled Tools ({policyDisabledTools.length} blocked)
              </label>
              <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-lg border border-border-subtle p-2.5">
                {tools.map((t) => {
                  const disabled = policyDisabledTools.includes(t.name);
                  return (
                    <label key={t.name} className="flex cursor-pointer items-center justify-between rounded px-2 py-1 text-[11.5px] hover:bg-surface-hover">
                      <span className="font-mono-num text-ink-primary">{t.name}</span>
                      <input
                        type="checkbox"
                        checked={disabled}
                        onChange={(e) =>
                          setPolicyDisabledTools((prev) =>
                            e.target.checked ? [...prev, t.name] : prev.filter((x) => x !== t.name),
                          )
                        }
                      />
                    </label>
                  );
                })}
                {tools.length === 0 && <div className="text-[11.5px] text-ink-muted">Loading tool catalog...</div>}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
              <Button variant="ghost" size="sm" onClick={() => setEditingAgent(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={policyMut.isPending}
                onClick={() => {
                  const nextCfg: Record<string, unknown> = { ...(editingAgent.policy.policy_config ?? {}) };
                  if (maxProposalAmt.trim()) nextCfg.max_proposal_amount = Number(maxProposalAmt);
                  else delete nextCfg.max_proposal_amount;
                  if (scheduleMinutes.trim() && Number(scheduleMinutes) >= 15) nextCfg.schedule_interval_minutes = Number(scheduleMinutes);
                  else delete nextCfg.schedule_interval_minutes;
                  policyMut.mutate({
                    agentId: editingAgent.id,
                    payload: {
                      max_autonomy_level: policyLevel,
                      disabled_tools: policyDisabledTools,
                      policy_config: nextCfg,
                    },
                  });
                }}
              >
                {policyMut.isPending ? 'Saving...' : 'Save Policy'}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

interface RichChatMessage {
  role: 'user' | 'assistant';
  text: string;
  streaming?: boolean;
  statusNote?: string;
  toolStates?: { tool: string; status: 'running' | 'succeeded' | 'denied' | 'queued'; durationMs?: number }[];
  tools?: string[];
  denied?: { tool: string; reason: string }[];
  runId?: string | null;
  approvalId?: string | null;
  source?: string;
}

function renderInlineMarkdown(line: string): React.ReactNode[] {
  // Safe React inline parser for **bold**, *italic*, and `code` (zero dangerouslySetInnerHTML)
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink-primary">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded border border-border-subtle bg-surface-subtle px-1 py-0.5 font-mono-num text-[11.5px] text-brand-accent"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx} className="italic text-ink-secondary">{part.slice(1, -1)}</em>;
    }
    return <span key={idx}>{part}</span>;
  });
}

function isTableRowLine(s: string): boolean {
  return s.startsWith('|') && s.endsWith('|') && s.split('|').length >= 3;
}

function isTableSeparatorLine(s: string): boolean {
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(s);
}

function parseTableCells(s: string): string[] {
  return s
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function FormattedChatText({ text, streaming }: { text: string; streaming?: boolean }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: React.ReactNode[] = [];
  let orderedItems: React.ReactNode[] = [];
  let tableRows: string[] = [];

  const flushTable = (keyPrefix: number) => {
    if (tableRows.length === 0) return;
    const filtered = tableRows.filter((r) => !isTableSeparatorLine(r));
    if (filtered.length > 0) {
      const headers = parseTableCells(filtered[0]);
      const body = filtered.slice(1).map(parseTableCells);
      blocks.push(
        <div key={`tbl-${keyPrefix}`} className="my-2.5 overflow-x-auto rounded-xl border border-border-subtle shadow-[var(--shadow-xs)]">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="bg-gradient-to-r from-[#0f2942] to-[#133a5c] text-white">
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className={`whitespace-nowrap px-3.5 py-2 font-semibold tracking-wide ${hi > 0 && body.some((r) => /^(\*\*)?[\d₹$,.%+-]/.test((r[hi] ?? '').trim())) ? 'text-right' : 'text-left'}`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-surface">
              {body.map((row, ri) => (
                <tr key={ri} className={ri % 2 === 1 ? 'bg-surface-subtle/70' : 'bg-surface'}>
                  {headers.map((_h, ci) => {
                    const cell = row[ci] ?? '';
                    const isNum = ci > 0 && /^(\*\*)?[\d₹$,.%+-]/.test(cell.trim());
                    return (
                      <td
                        key={ci}
                        className={`whitespace-nowrap px-3.5 py-2 ${isNum ? 'text-right font-mono-num font-medium text-ink-primary' : 'text-ink-secondary'}`}
                      >
                        {renderInlineMarkdown(cell)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    }
    tableRows = [];
  };

  const flushLists = (keyPrefix: number) => {
    if (listItems.length > 0) {
      blocks.push(
        <ul key={`ul-${keyPrefix}`} className="my-1.5 space-y-1.5 pl-4 list-disc marker:text-brand-teal">
          {listItems}
        </ul>,
      );
      listItems = [];
    }
    if (orderedItems.length > 0) {
      blocks.push(
        <ol key={`ol-${keyPrefix}`} className="my-1.5 space-y-1.5 pl-4 list-decimal marker:text-brand-accent">
          {orderedItems}
        </ol>,
      );
      orderedItems = [];
    }
  };

  lines.forEach((rawLine, i) => {
    const trimmed = rawLine.trim();
    if (isTableRowLine(trimmed) || isTableSeparatorLine(trimmed)) {
      flushLists(i);
      tableRows.push(trimmed);
      return;
    }
    flushTable(i);
    if (!trimmed) {
      flushLists(i);
      return;
    }
    if (/^---+$/.test(trimmed)) {
      flushLists(i);
      blocks.push(<hr key={`hr-${i}`} className="my-2 border-border-subtle" />);
      return;
    }
    if (trimmed.startsWith('> ')) {
      flushLists(i);
      blocks.push(
        <blockquote key={`bq-${i}`} className="my-1.5 rounded-r-lg border-l-2 border-brand-teal bg-surface-subtle px-3 py-1.5 text-[12.5px] text-ink-secondary">
          {renderInlineMarkdown(trimmed.slice(2))}
        </blockquote>,
      );
      return;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      listItems.push(<li key={`li-${i}`} className="leading-relaxed">{renderInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''))}</li>);
      return;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      orderedItems.push(<li key={`oli-${i}`} className="leading-relaxed">{renderInlineMarkdown(trimmed.replace(/^\d+\.\s+/, ''))}</li>);
      return;
    }
    flushLists(i);
    if (trimmed.startsWith('### ')) {
      blocks.push(<h4 key={`h4-${i}`} className="mt-2.5 mb-1 text-[13px] font-semibold text-ink-primary">{renderInlineMarkdown(trimmed.slice(4))}</h4>);
    } else if (trimmed.startsWith('## ')) {
      blocks.push(<h3 key={`h3-${i}`} className="mt-3 mb-1.5 text-[14px] font-bold text-ink-primary">{renderInlineMarkdown(trimmed.slice(3))}</h3>);
    } else if (trimmed.startsWith('# ')) {
      blocks.push(<h3 key={`h2-${i}`} className="mt-3 mb-1.5 text-[14.5px] font-bold text-ink-primary">{renderInlineMarkdown(trimmed.slice(2))}</h3>);
    } else {
      blocks.push(<p key={`p-${i}`} className="leading-relaxed text-ink-secondary">{renderInlineMarkdown(trimmed)}</p>);
    }
  });
  flushLists(lines.length);
  flushTable(lines.length);

  return (
    <div className="space-y-1 text-[13px]">
      {blocks}
      {streaming && (
        <span className="inline-block h-3.5 w-1.5 translate-y-[2px] animate-pulse rounded-[1px] bg-brand-teal" />
      )}
    </div>
  );
}

export type ChatKind =
  | 'orchestrator'
  | 'sales'
  | 'hr'
  | 'finance'
  | 'procurement'
  | 'inventory'
  | 'collections'
  | 'documents';

export const AGENT_TITLES: Record<ChatKind, string> = {
  orchestrator: 'AI Business Orchestrator',
  sales: 'AI Sales Agent',
  hr: 'AI HR Assistant',
  finance: 'AI CFO Agent',
  procurement: 'AI Procurement Agent',
  inventory: 'AI Inventory Agent',
  collections: 'AI Collections Agent',
  documents: 'AI Document Agent',
};

const AGENT_WELCOME: Record<ChatKind, string> = {
  orchestrator:
    'Live **Business Orchestrator** ready (streaming enabled). Ask for a **cross-department summary**, today\'s **top priorities**, or combine **sales + stock + receivables** in one view.',
  sales:
    'Live **Sales Agent** ready (streaming enabled). Ask about **overdue follow-ups**, **sales pipeline**, **top customers**, **marketing campaigns**, **stock availability**, **AR receivables**, or **draft a quotation**.',
  hr:
    'Live **HR Assistant** ready (streaming enabled). Ask about **pending leaves**, **leave policies**, **attendance exceptions**, **recruitment**, **expenses**, or request a **payroll journal draft** for human review.',
  finance:
    'Live **CFO Agent** ready (streaming enabled). Ask about the **cash position**, **payables due**, **top expenses**, or **profit from posted journals**, or request a **management pack draft** for finance review.',
  procurement:
    'Live **Procurement Agent** ready (streaming enabled). Ask about **open purchase requisitions**, **purchase order status**, **delayed deliveries**, **top vendors**, or **three-way match exceptions**.',
  inventory:
    'Live **Inventory Agent** ready (streaming enabled). Ask about **available stock**, **low-stock SKUs**, **recent stock movements**, **slow-moving ageing**, or **pending counts and adjustments**.',
  collections:
    'Live **Collections Agent** ready (streaming enabled). Ask for the **overdue worklist**, **ageing buckets**, **recent receipts**, or request a **payment reminder draft**. Drafts are never sent automatically.',
  documents:
    'Live **Document Agent** ready (streaming enabled). Ask about the **document register**, **documents missing files**, or the **classification summary**. Note: reading file text (OCR) is not enabled — this agent works on register details.',
};

function assistantWelcome(kind: ChatKind): RichChatMessage {
  return {
    role: 'assistant',
    text: AGENT_WELCOME[kind],
  };
}

function chatStorageKey(kind: ChatKind, tenantId: string | null): string {
  return `gnanova-ai-chat:${kind}:${tenantId ?? 'none'}`;
}

function loadStoredChat(kind: ChatKind, tenantId: string | null): RichChatMessage[] {
  try {
    const raw = window.sessionStorage.getItem(chatStorageKey(kind, tenantId));
    if (!raw) return [assistantWelcome(kind)];
    const parsed = JSON.parse(raw) as RichChatMessage[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [assistantWelcome(kind)];
    return parsed.map((message) => ({ ...message, streaming: false, statusNote: undefined }));
  } catch {
    return [assistantWelcome(kind)];
  }
}

export function AssistantChatPage({ kind }: { kind: ChatKind }) {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const navigate = useNavigate();
  const endRef = useRef<HTMLDivElement | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<RichChatMessage[]>(() => loadStoredChat(kind, activeTenantId));

  const agentsQ = useQuery({
    queryKey: ['ai-agents', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => liveApi.listAgents(activeTenantId ?? undefined),
  });
  const allowedDomains = agentsQ.data?.allowed_domains;
  const accessDenied = Array.isArray(allowedDomains) && !allowedDomains.includes(kind);

  useEffect(() => {
    setMessages(loadStoredChat(kind, activeTenantId));
  }, [kind, activeTenantId]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(chatStorageKey(kind, activeTenantId), JSON.stringify(messages));
    } catch {
      // ignore storage errors
    }
  }, [kind, activeTenantId, messages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const promptsByKind: Record<ChatKind, string[]> = {
    orchestrator: ['Give me today top priorities', 'Summarize the whole business', 'What needs my approval first?'],
    sales: ['Show overdue follow-ups', 'Summarize our sales pipeline', 'Check overdue AR receivables', 'Draft a quotation'],
    hr: ['Show pending leave requests', 'What is our leave policy?', 'Show attendance exceptions', 'Draft payroll journal'],
    finance: ['Summarize cash and payables', 'Which expense categories are highest?', 'Show profit from posted journals', 'Draft management pack'],
    procurement: ['Show open purchase requisitions', 'Any delayed purchase orders?', 'Show three-way match exceptions', 'Top vendors by PO value'],
    inventory: ['Show low-stock SKUs', 'Summarize recent stock movements', 'Which stock is slow-moving?', 'Pending counts and adjustments'],
    collections: ['Show overdue collections worklist', 'Which customers owe the most?', 'Summarize recent receipts', 'Draft a payment reminder'],
    documents: ['List recent documents', 'Any documents missing files?', 'Summarize documents by classification'],
  };
  const prompts = promptsByKind[kind];

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setInput('');
    setSending(true);

    const historyPayload: ChatHistoryTurn[] = messages
      .slice(1)
      .filter((m) => m.text.trim().length > 0 && !m.streaming)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.text }));

    const assistantIdxRef = { idx: -1 };
    setMessages((prev) => {
      assistantIdxRef.idx = prev.length + 1;
      return [
        ...prev,
        { role: 'user', text: trimmed },
        { role: 'assistant', text: '', streaming: true, statusNote: 'Thinking...', toolStates: [] },
      ];
    });

    const patchLast = (updater: (m: RichChatMessage) => RichChatMessage) => {
      setMessages((prev) => {
        const next = [...prev];
        const target = next.length - 1;
        if (target >= 0 && next[target].role === 'assistant') {
          next[target] = updater(next[target]);
        }
        return next;
      });
    };

    try {
      await liveApi.streamAgent(
        kind,
        trimmed,
        activeTenantId ?? undefined,
        {
          onStatus: (d) => patchLast((m) => ({ ...m, statusNote: d.message })),
          onToolStart: (d) =>
            patchLast((m) => ({
              ...m,
              statusNote: `Running ${d.tool}...`,
              toolStates: [...(m.toolStates ?? []), { tool: d.tool, status: 'running' }],
            })),
          onToolEnd: (d) =>
            patchLast((m) => ({
              ...m,
              statusNote: undefined,
              toolStates: (m.toolStates ?? []).map((t) =>
                t.tool === d.tool
                  ? { ...t, status: d.status as 'succeeded' | 'denied' | 'queued', durationMs: d.duration_ms }
                  : t,
              ),
            })),
          onToken: (chunk) =>
            patchLast((m) => ({
              ...m,
              statusNote: undefined,
              text: m.text + chunk,
            })),
          onDone: (d) =>
            patchLast((m) => ({
              ...m,
              streaming: false,
              statusNote: undefined,
              tools: d.tools_invoked,
              denied: d.tools_denied,
              runId: d.run_id,
              approvalId: d.pending_approval_id,
              source: `Autonomy ${d.autonomy_level} · ${d.provider ?? 'llm'}/${d.model ?? ''} · write_executed=false`,
            })),
          onError: (msg) =>
            patchLast((m) => ({
              ...m,
              streaming: false,
              statusNote: undefined,
              text: m.text || msg,
              source: 'Streaming error',
            })),
        },
        historyPayload,
      );
      // Ensure caret stops if stream closed cleanly without explicit done event
      patchLast((m) => ({ ...m, streaming: false, statusNote: undefined }));
    } catch (err) {
      patchLast((m) => ({
        ...m,
        streaming: false,
        statusNote: undefined,
        text: err instanceof Error ? err.message : 'Agent request failed.',
        source: 'FastAPI /api/v1/agents/query/stream (error)',
      }));
    } finally {
      setSending(false);
    }
  };

  const allSwitcherItems: { kind: ChatKind; label: string; to: string }[] = [
    { kind: 'orchestrator', label: 'Orchestrator', to: '/ai/orchestrator' },
    { kind: 'sales', label: 'Sales', to: '/ai/sales-agent' },
    { kind: 'finance', label: 'CFO', to: '/ai/cfo-agent' },
    { kind: 'collections', label: 'Collections', to: '/ai/collections-agent' },
    { kind: 'procurement', label: 'Procurement', to: '/ai/procurement-agent' },
    { kind: 'inventory', label: 'Inventory', to: '/ai/inventory-agent' },
    { kind: 'documents', label: 'Documents', to: '/ai/document-agent' },
    { kind: 'hr', label: 'HR', to: '/ai/hr-assistant' },
  ];
  const switcherItems = Array.isArray(allowedDomains)
    ? allSwitcherItems.filter((item) => allowedDomains.includes(item.kind))
    : allSwitcherItems;

  if (accessDenied) {
    return (
      <div className="space-y-4">
        <PageHeader title={AGENT_TITLES[kind]} description="Role-based AI assistant access." />
        <Card className="mx-auto max-w-lg p-6 text-center">
          <ShieldAlert className="mx-auto h-7 w-7 text-amber-600" />
          <div className="mt-3 text-[15px] font-semibold text-ink-primary">Access restricted for your role</div>
          <p className="mt-1.5 text-[12.5px] text-ink-muted">
            Your workspace role only grants access to AI assistants for your department.
          </p>
          <Button className="mt-4" size="sm" onClick={() => navigate('/ai')}>
            <ArrowLeft className="h-3.5 w-3.5" /> Back to My Assistants
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={AGENT_TITLES[kind]}
        description="Ask in plain language using live company data. Drafts stay in Review Queue and are never sent automatically."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={sending || messages.length <= 1}
              onClick={() => {
                setMessages([assistantWelcome(kind)]);
                pushToast('Chat cleared', 'Started a fresh conversation thread.', 'info');
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear Chat
            </Button>
            <StatusBadge status="ACTIVE" />
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => navigate('/ai')}
          className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface px-3 py-1 text-[12px] font-medium text-ink-primary transition-colors hover:bg-surface-hover"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </button>
        {switcherItems.map((item) => {
          const active = item.kind === kind;
          return (
            <button
              key={item.kind}
              type="button"
              onClick={() => navigate(item.to)}
              className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${
                active
                  ? 'bg-[#0f2942] text-white shadow-xs'
                  : 'border border-border-subtle bg-surface text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <Card className="flex h-[600px] flex-col overflow-hidden border-border-subtle shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle bg-gradient-to-r from-[#0b162c] via-[#102344] to-[#0d3b46] px-4 py-2.5">
          <Sparkles className="h-3.5 w-3.5 text-[#d4af6a]" />
          <span className="mr-1 text-[11px] font-semibold tracking-wide text-slate-200 uppercase">Quick Prompts</span>
          {prompts.map((p) => (
            <button
              key={p}
              onClick={() => send(p)}
              disabled={sending}
              className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11.5px] font-medium text-white transition-colors hover:border-[#d4af6a]/60 hover:bg-white/20 disabled:opacity-45"
            >
              {p}
            </button>
          ))}
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto bg-[var(--bg-surface-subtle)] p-5">
          {messages.map((m, i) => (
            <div key={i} className={`flex items-start gap-2.5 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'assistant' && (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#0b162c] to-[#0d7a85] text-[#f3d285] shadow-sm">
                  <Bot className="h-4 w-4" />
                </div>
              )}
              <div
                className={`group relative max-w-[82%] rounded-2xl px-4 py-3 ${
                  m.role === 'user'
                    ? 'bg-gradient-to-br from-[#0f2942] to-[#0d6f7a] text-white shadow-sm'
                    : 'border border-border-subtle bg-surface text-ink-primary shadow-[var(--shadow-xs)]'
                }`}
              >
                {m.role === 'user' ? (
                  <div className="whitespace-pre-line text-[13px] leading-relaxed">{m.text}</div>
                ) : (
                  <>
                    {m.statusNote && !m.text && (!m.toolStates || m.toolStates.length === 0) && (
                      <div className="flex items-center gap-2 text-[12px] text-brand-accent">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{m.statusNote}</span>
                      </div>
                    )}
                    {m.toolStates && m.toolStates.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {m.toolStates.map((t, idx) => (
                          <span
                            key={`${t.tool}-${idx}`}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-num text-[10px] font-medium ${
                              t.status === 'running'
                                ? 'border-teal-300 bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300'
                                : t.status === 'denied'
                                  ? 'border-red-300 bg-red-50 text-red-700'
                                  : t.status === 'queued'
                                    ? 'border-amber-300 bg-amber-50 text-amber-700'
                                    : 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            }`}
                          >
                            {t.status === 'running' ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <CheckCircle2 className="h-2.5 w-2.5" />}
                            {t.tool}
                            {t.durationMs !== undefined ? ` · ${t.durationMs}ms` : ''}
                          </span>
                        ))}
                      </div>
                    )}
                    {(m.text || m.streaming) && <FormattedChatText text={m.text} streaming={m.streaming && Boolean(m.text)} />}
                    {m.streaming && !m.text && m.statusNote && m.toolStates && m.toolStates.length > 0 && (
                      <div className="mt-1 space-y-2">
                        <div className="flex items-center gap-2 text-[12px] text-brand-accent">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{m.statusNote}</span>
                        </div>
                        <div className="space-y-1.5">
                          <div className="h-2.5 w-52 animate-pulse rounded bg-surface-hover" />
                          <div className="h-2.5 w-36 animate-pulse rounded bg-surface-hover" />
                        </div>
                      </div>
                    )}
                    {m.approvalId && (
                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--status-warning-text)]">
                        <span className="flex items-center gap-1.5 font-medium">
                          <ShieldAlert className="h-3.5 w-3.5" /> Draft queued in Human Review
                        </span>
                        <button onClick={() => navigate('/ai/activity')} className="font-semibold underline">
                          Open Queue
                        </button>
                      </div>
                    )}
                    {!m.streaming && (m.source || m.text) && (
                      <div className="mt-2 flex items-center justify-between gap-3 border-t border-border-subtle pt-1.5">
                        <span className="font-mono-num text-[10px] text-ink-muted">
                          {m.source ?? ''}
                          {m.runId ? ` · Run ${m.runId.slice(0, 8)}` : ''}
                        </span>
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(m.text);
                            pushToast('Copied', 'Response copied to clipboard.', 'info');
                          }}
                          className="inline-flex items-center gap-1 text-[10px] text-ink-muted hover:text-brand-accent"
                        >
                          <Copy className="h-3 w-3" /> Copy
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
              {m.role === 'user' && (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0f2942] text-white shadow-sm">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}
          <div ref={endRef} />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="flex gap-2 border-t border-border-subtle bg-surface p-3"
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask ${AGENT_TITLES[kind]} anything about your live workspace...`}
            disabled={sending}
            className="h-10 flex-1 bg-surface-subtle"
          />
          <Button type="submit" disabled={sending} className="h-10 bg-gradient-to-r from-[#0f2942] to-[#0d7a85] px-5 hover:opacity-95">
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {sending ? 'Streaming...' : 'Send'}
          </Button>
        </form>
      </Card>
    </div>
  );
}

export function AgentActivityPage() {
  const { activeTenantId, isOwner, hasPermission } = useAuth();
  const canApproveAgents = isOwner || hasPermission('agents.approve');
  const canManageAgents = isOwner || hasPermission('agents.manage');
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [commentsByApproval, setCommentsByApproval] = useState<Record<string, string>>({});

  const runsQ = useQuery({
    queryKey: ['agent-runs', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => liveApi.listAgentRuns(activeTenantId ?? undefined),
  });

  const approvalsQ = useQuery({
    queryKey: ['agent-approvals', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => liveApi.listAgentApprovals(activeTenantId ?? undefined),
  });

  const runDetailQ = useQuery({
    queryKey: ['agent-run-detail', activeTenantId, selectedRunId],
    enabled: Boolean(activeTenantId) && Boolean(selectedRunId),
    queryFn: () => liveApi.getAgentRunDetail(selectedRunId!, activeTenantId ?? undefined),
  });

  const decideMut = useMutation({
    mutationFn: ({ id, decision, comment }: { id: string; decision: 'approved' | 'rejected'; comment: string }) =>
      liveApi.decideAgentApproval(id, decision, comment || `${decision} via AI Review Queue`, activeTenantId ?? undefined),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['agent-approvals', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-runs', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-run-detail', activeTenantId] });
      pushToast(`Proposal ${vars.decision}`, 'Decision saved to the audit log.', 'success');
    },
    onError: (err: Error) => pushToast('Maker-Checker / Role Block', err.message, 'error'),
  });

  const retryMut = useMutation({
    mutationFn: (runId: string) => liveApi.retryAgentRun(runId, activeTenantId ?? undefined),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['agent-runs', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-approvals', activeTenantId] });
      pushToast('Run retried', `New run ${(res.run_id ?? '').slice(0, 8)} completed.`, 'success');
      if (res.run_id) setSelectedRunId(res.run_id);
    },
    onError: (err: Error) => pushToast('Retry failed', err.message, 'error'),
  });

  const cancelMut = useMutation({
    mutationFn: (runId: string) => liveApi.cancelAgentRun(runId, activeTenantId ?? undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agent-runs', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-approvals', activeTenantId] });
      qc.invalidateQueries({ queryKey: ['agent-run-detail', activeTenantId] });
      pushToast('Run cancelled', 'Run marked cancelled and pending proposals expired.', 'warning');
    },
    onError: (err: Error) => pushToast('Cancel failed', err.message, 'error'),
  });

  if (runsQ.isLoading) return <LoadingSkeleton />;
  if (runsQ.isError) return <QueryError message={runsQ.error instanceof Error ? runsQ.error.message : "Unable to load agent activity."} onRetry={() => void runsQ.refetch()} />;
  const runs = runsQ.data?.items ?? [];
  const approvals = approvalsQ.data?.items ?? [];
  const detail = runDetailQ.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agent Activity & Human Review Queue"
        description="Persisted execution logs, tool call traces, and L2 draft proposals requiring human sign-off (Maker-Checker enforced)."
      />

      <div>
        <h3 className="mb-2 text-[13.5px] font-semibold text-ink-primary">
          Human Review Queue ({approvals.filter((a) => a.status === 'pending').length} pending)
        </h3>
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Proposed Action</TableHead>
                <TableHead>Impact & Evidence</TableHead>
                <TableHead>Run</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Decision</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {approvals.map((a) => {
                const rationale = typeof a.action_payload?.rationale === 'string' ? a.action_payload.rationale : '';
                const targetRef = typeof a.action_payload?.target_ref === 'string' ? a.action_payload.target_ref : '';
                return (
                  <TableRow key={a.id}>
                    <TableCell className="font-mono-num text-[12px] font-medium">{a.proposed_action}</TableCell>
                    <TableCell className="max-w-md text-ink-secondary">
                      <div>{a.impact_summary}</div>
                      {(rationale || targetRef) && (
                        <div className="mt-1 text-[11px] text-ink-muted">
                          {targetRef ? <span className="mr-2 font-mono-num font-medium">Target: {targetRef}</span> : null}
                          {rationale ? <span>Evidence: {rationale}</span> : null}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setSelectedRunId(a.agent_run_id)}
                        className="font-mono-num text-[11.5px] text-brand-accent underline hover:opacity-80"
                      >
                        {a.agent_run_id.slice(0, 8)}
                      </button>
                    </TableCell>
                    <TableCell><StatusBadge status={a.status.toUpperCase()} /></TableCell>
                    <TableCell>
                      {a.status === 'pending' ? (
                        canApproveAgents ? (
                          <div className="flex flex-col gap-1.5">
                            <Input
                              value={commentsByApproval[a.id] ?? ''}
                              onChange={(e) => setCommentsByApproval((prev) => ({ ...prev, [a.id]: e.target.value }))}
                              placeholder="Optional review note..."
                              className="h-7 text-[11.5px]"
                            />
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={decideMut.isPending}
                                onClick={() => decideMut.mutate({ id: a.id, decision: 'approved', comment: commentsByApproval[a.id] ?? '' })}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={decideMut.isPending}
                                onClick={() => decideMut.mutate({ id: a.id, decision: 'rejected', comment: commentsByApproval[a.id] ?? '' })}
                              >
                                <XCircle className="h-3.5 w-3.5 text-red-500" /> Reject
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-ink-muted">Awaiting approver</span>
                        )
                      ) : (
                        <span className="text-[11px] text-ink-muted">{a.reviewer_comment || 'Decided'}</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {approvals.length === 0 && (
                <TableRow><TableCell colSpan={5} className="py-6 text-center text-ink-muted">No agent draft proposals queued yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </div>

      <div>
        <h3 className="mb-2 text-[13.5px] font-semibold text-ink-primary">Persisted Agent Runs ({runs.length})</h3>
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Run ID</TableHead>
                <TableHead>Trigger</TableHead>
                <TableHead>Request</TableHead>
                <TableHead>Tools Used</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Started</TableHead>
                <TableHead>Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-mono-num text-[11.5px] text-ink-muted">{r.id.slice(0, 8)}</TableCell>
                  <TableCell className="font-mono-num text-[11px] text-ink-secondary">{r.trigger_type}</TableCell>
                  <TableCell className="max-w-xs truncate font-medium">{r.user_request}</TableCell>
                  <TableCell className="font-mono-num text-[11px] text-ink-secondary">
                    {(r.source_references ?? []).join(', ') || '—'}
                  </TableCell>
                  <TableCell><StatusBadge status={r.status.toUpperCase()} /></TableCell>
                  <TableCell className="font-mono-num text-[11px] text-ink-muted">{r.started_at.slice(0, 16).replace('T', ' ')}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setSelectedRunId(r.id)}>
                        <Eye className="h-3.5 w-3.5" /> Inspect
                      </Button>
                      {(r.status === 'failed' || r.status === 'incomplete') && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={retryMut.isPending}
                          onClick={() => retryMut.mutate(r.id)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Retry
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {runs.length === 0 && (
                <TableRow><TableCell colSpan={7} className="py-6 text-center text-ink-muted">No agent runs recorded yet. Try asking any AI assistant from the AI Assistants menu.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </div>

      <Drawer
        open={Boolean(selectedRunId)}
        onClose={() => setSelectedRunId(null)}
        title={detail?.agent?.name ? `${detail.agent.name} · Run Detail` : 'Agent Run Detail'}
        subtitle={selectedRunId ? `Run ${selectedRunId}` : undefined}
      >
        {runDetailQ.isLoading && <LoadingSkeleton />}
        {runDetailQ.isError && (
          <QueryError
            message={runDetailQ.error instanceof Error ? runDetailQ.error.message : 'Unable to load run detail.'}
            onRetry={() => void runDetailQ.refetch()}
          />
        )}
        {detail && (
          <div className="space-y-4 text-[12.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-3">
              <div>
                <div className="font-mono-num text-[11px] text-ink-muted">
                  Trigger: {detail.run.trigger_type} · Tokens: {detail.run.token_usage ?? 0}
                </div>
                <div className="mt-0.5 font-mono-num text-[10.5px] text-ink-muted">
                  Started: {detail.run.started_at.slice(0, 19).replace('T', ' ')}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={detail.run.status.toUpperCase()} />
                {(detail.run.status === 'failed' || detail.run.status === 'incomplete') && (
                  <Button size="sm" variant="secondary" disabled={retryMut.isPending} onClick={() => retryMut.mutate(detail.run.id)}>
                    <RefreshCw className="h-3.5 w-3.5" /> Retry
                  </Button>
                )}
                {canManageAgents && ['queued', 'running', 'awaiting_approval'].includes(detail.run.status) && (
                  <Button size="sm" variant="destructive" disabled={cancelMut.isPending} onClick={() => cancelMut.mutate(detail.run.id)}>
                    <XCircle className="h-3.5 w-3.5" /> Cancel Run
                  </Button>
                )}
              </div>
            </div>

            <div>
              <h4 className="mb-1 text-[12px] font-semibold text-ink-primary">User Request</h4>
              <div className="rounded-lg border border-border-subtle bg-surface p-3 text-ink-secondary">{detail.run.user_request}</div>
            </div>

            {detail.run.error_message && (
              <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-700">
                <div className="font-semibold">Error</div>
                <div className="mt-0.5">{detail.run.error_message}</div>
              </div>
            )}

            {detail.run.final_response && (
              <div>
                <h4 className="mb-1 text-[12px] font-semibold text-ink-primary">Final Response</h4>
                <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border-subtle bg-surface p-3 text-ink-secondary">
                  {detail.run.final_response}
                </div>
              </div>
            )}

            <div>
              <h4 className="mb-1.5 text-[12px] font-semibold text-ink-primary">Tool Executions ({detail.tool_executions.length})</h4>
              <div className="space-y-2">
                {detail.tool_executions.map((te) => (
                  <div key={te.id} className="rounded-lg border border-border-subtle bg-surface p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-[11.5px] font-semibold text-ink-primary">{te.tool_name}</span>
                      <div className="flex items-center gap-2">
                        {te.duration_ms !== null && <span className="font-mono-num text-[10.5px] text-ink-muted">{te.duration_ms}ms</span>}
                        <StatusBadge status={te.status.toUpperCase()} />
                      </div>
                    </div>
                    {Object.keys(te.input_summary || {}).length > 0 && (
                      <div className="mt-1 font-mono-num text-[10.5px] text-ink-muted">
                        Input: {JSON.stringify(te.input_summary)}
                      </div>
                    )}
                    {Object.keys(te.output_summary || {}).length > 0 && (
                      <div className="mt-0.5 font-mono-num text-[10.5px] text-ink-secondary">
                        Output: {JSON.stringify(te.output_summary)}
                      </div>
                    )}
                    {te.error_message && <div className="mt-1 text-[11px] text-red-600">{te.error_message}</div>}
                  </div>
                ))}
                {detail.tool_executions.length === 0 && <div className="text-ink-muted">No tools invoked.</div>}
              </div>
            </div>

            <div>
              <h4 className="mb-1.5 text-[12px] font-semibold text-ink-primary">Execution Logs ({detail.execution_logs.length})</h4>
              <div className="space-y-1.5">
                {detail.execution_logs.map((lg) => (
                  <div key={lg.id} className="rounded border border-border-subtle bg-surface-subtle p-2 font-mono-num text-[10.5px]">
                    <div className="flex justify-between text-ink-primary">
                      <span>[{lg.log_level.toUpperCase()}] {lg.event_name}</span>
                      <span className="text-ink-muted">{lg.created_at.slice(11, 19)}</span>
                    </div>
                    <div className="mt-0.5 text-ink-muted">{JSON.stringify(lg.payload)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}

export function RecommendationsPage() {
  const { activeTenantId } = useAuth();
  const navigate = useNavigate();

  const recsQ = useQuery({
    queryKey: ['agent-recommendations', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => liveApi.getRecommendations(activeTenantId ?? undefined),
  });

  if (recsQ.isLoading) return <LoadingSkeleton />;
  if (recsQ.isError) return <QueryError message={recsQ.error instanceof Error ? recsQ.error.message : "Unable to load recommendations."} onRetry={() => void recsQ.refetch()} />;
  const items = recsQ.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Live AI Insights & Recommendations"
        description="Computed from this company's live records. Human review is required before action."
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {items.map((r) => (
          <Card key={r.id} className="p-5">
            <StatusBadge status={r.severity} />
            <h3 className="mt-2.5 text-[14.5px] font-semibold text-ink-primary">{r.title}</h3>
            <p className="mt-1 text-[12.5px] text-ink-secondary">{r.detail}</p>
            <Button variant="secondary" size="sm" className="mt-3.5" onClick={() => navigate(r.target)}>
              Inspect Records
            </Button>
          </Card>
        ))}
        {items.length === 0 && (
          <Card className="p-8 text-center text-[13px] text-ink-muted md:col-span-2">
            No active alerts or recommendations — everything in your live workspace looks healthy.
          </Card>
        )}
      </div>
    </div>
  );
}
