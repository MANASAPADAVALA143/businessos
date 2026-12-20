import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, CheckCircle2, Copy, Loader2, PauseCircle, PlayCircle, Send, ShieldAlert, Sparkles, User, XCircle } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspace } from '@/hooks/useWorkspace';
import { liveApi } from '@/lib/liveApi';
import { LoadingSkeleton, PageHeader, QueryError } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function AIWorkspacePage() {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const agentsQ = useQuery({
    queryKey: ['ai-agents', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => liveApi.listAgents(activeTenantId ?? undefined),
  });

  const toolsQ = useQuery({
    queryKey: ['ai-tools', activeTenantId],
    enabled: Boolean(activeTenantId),
    queryFn: () => liveApi.listAgentTools(activeTenantId ?? undefined),
  });

  const policyMut = useMutation({
    mutationFn: ({ agentId, kill }: { agentId: string; kill: boolean }) =>
      liveApi.updateAgentPolicy(agentId, { kill_switch_enabled: kill }, activeTenantId ?? undefined),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['ai-agents', activeTenantId] });
      pushToast(
        vars.kill ? 'Agent paused' : 'Agent resumed',
        vars.kill ? 'Kill switch enabled — execution blocked.' : 'Agent is active under policy.',
        vars.kill ? 'warning' : 'success',
      );
    },
    onError: (err: Error) => pushToast('Policy update failed', err.message, 'error'),
  });

  if (agentsQ.isLoading) return <LoadingSkeleton />;
  if (agentsQ.isError) return <QueryError message={agentsQ.error instanceof Error ? agentsQ.error.message : "Unable to load agents."} onRetry={() => void agentsQ.refetch()} />;
  const agents = agentsQ.data?.items ?? [];
  const tools = toolsQ.data?.tools ?? [];
  const runtime = agentsQ.data?.runtime;

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Workspace & Governance"
        description="Real LangGraph ReAct agents capped at L0–L2 autonomy with kill switch, typed RBAC tools, and human approvals (no rule-based fallback)."
        actions={
          <StatusBadge
            status={runtime?.configured ? 'ACTIVE' : 'PENDING'}
          />
        }
      />

      {runtime && !runtime.configured ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-[12.5px] text-amber-800 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold">LangGraph LLM API Key Required</div>
            <p className="mt-0.5 text-[12px] opacity-90">
              Rule-based routing is disabled. Add <code>ANTHROPIC_API_KEY</code>, <code>GEMINI_API_KEY</code>, <code>OPENAI_API_KEY</code>, or{' '}
              <code>LLM_BASE_URL</code> (Ollama / OpenRouter / Groq) to <code>gnanova-api/.env</code> and restart the backend to run real LangGraph agent conversations.
            </p>
          </div>
        </div>
      ) : runtime?.configured ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-[12px] text-emerald-800 dark:text-emerald-200">
          <span>
            Engine: <strong>LangGraph ReAct</strong> · Provider: <strong className="capitalize">{runtime.provider}</strong> · Model:{' '}
            <code className="font-mono-num">{runtime.model}</code>
          </span>
          <span className="text-[11px] opacity-80">Zero rule-based fallback · Zero raw SQL</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {agents.map((ag) => {
          const paused = ag.policy.kill_switch_enabled || !ag.is_enabled;
          return (
            <Card key={ag.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-brand-accent">
                      <Bot className="h-4 w-4" />
                    </span>
                    <span className="rounded-full border border-border-subtle bg-surface-subtle px-2 py-0.5 font-mono-num text-[11px] font-medium">
                      {ag.policy.max_autonomy_level}
                    </span>
                  </div>
                  <StatusBadge status={paused ? 'INACTIVE' : 'ACTIVE'} />
                </div>
                <h3 className="text-[15px] font-semibold text-ink-primary">{ag.name}</h3>
                <p className="mt-1 text-[12.5px] text-ink-muted">{ag.description}</p>
                <div className="mt-3 text-[11.5px] text-ink-secondary">
                  Domain: <strong className="capitalize">{ag.agent_domain}</strong> · {ag.runs_count} live run(s)
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-border-subtle pt-3">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => policyMut.mutate({ agentId: ag.id, kill: !ag.policy.kill_switch_enabled })}
                  disabled={policyMut.isPending}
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
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    navigate(
                      ag.agent_domain === 'hr'
                        ? '/ai/hr-assistant'
                        : ag.agent_domain === 'sales'
                          ? '/ai/sales-agent'
                          : '/ai/activity',
                    )
                  }
                >
                  Open
                </Button>
              </div>
            </Card>
          );
        })}
        {agents.length === 0 && (
          <Card className="p-6 text-center text-[12.5px] text-ink-muted md:col-span-3">
            No AI agents provisioned yet for this workspace.
          </Card>
        )}
      </div>

      <div>
        <h3 className="mb-2.5 text-[13.5px] font-semibold text-ink-primary">
          Authorized Typed Tool Catalog (Zero Raw SQL)
        </h3>
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Tool Name</TableHead>
                <TableHead>Domain</TableHead>
                <TableHead>Autonomy</TableHead>
                <TableHead>Required Permission</TableHead>
                <TableHead>Your Access</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {tools.map((t) => (
                <TableRow key={t.name}>
                  <TableCell className="font-mono-num text-[12px] font-medium">{t.name}</TableCell>
                  <TableCell className="capitalize">{t.domain}</TableCell>
                  <TableCell>{t.autonomy}</TableCell>
                  <TableCell className="font-mono-num text-[11.5px] text-ink-muted">{t.required_permission}</TableCell>
                  <TableCell><StatusBadge status={t.allowed_for_user ? 'AUTHORIZED' : 'REJECTED'} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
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

function assistantWelcome(kind: 'hr' | 'sales'): RichChatMessage {
  return {
    role: 'assistant',
    text:
      kind === 'hr'
        ? 'Live **HR Assistant** ready (streaming enabled). Ask about **pending leaves**, **leave policies**, **attendance exceptions**, **recruitment**, **expenses**, or request a **payroll journal draft** for human review.'
        : 'Live **Sales Agent** ready (streaming enabled). Ask about **overdue follow-ups**, **sales pipeline**, **top customers**, **marketing campaigns**, **stock availability**, **AR receivables**, or **draft a quotation**.',
  };
}

function chatStorageKey(kind: 'hr' | 'sales', tenantId: string | null): string {
  return `gnanova-ai-chat:${kind}:${tenantId ?? 'none'}`;
}

function loadStoredChat(kind: 'hr' | 'sales', tenantId: string | null): RichChatMessage[] {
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

export function AssistantChatPage({ kind }: { kind: 'hr' | 'sales' }) {
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const navigate = useNavigate();
  const endRef = useRef<HTMLDivElement | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<RichChatMessage[]>(() => loadStoredChat(kind, activeTenantId));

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

  const prompts =
    kind === 'hr'
      ? ['Show pending leave requests', 'What is our leave policy?', 'Show attendance exceptions', 'Draft payroll journal']
      : ['Show overdue follow-ups', 'Summarize our sales pipeline', 'Check overdue AR receivables', 'Draft a quotation'];

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setInput('');
    setSending(true);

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
      await liveApi.streamAgent(kind, trimmed, activeTenantId ?? undefined, {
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
      });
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

  return (
    <div className="space-y-4">
      <PageHeader
        title={kind === 'hr' ? 'AI HR Assistant' : 'AI Sales Agent'}
        description="Streaming assistant that uses authorized company tools. Drafts stay in review and are never sent automatically."
        actions={
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--status-warning-text)]">
              <Sparkles className="h-3 w-3" /> Streaming Live
            </span>
            <StatusBadge status="ACTIVE" />
          </div>
        }
      />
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
            placeholder={`Ask ${kind === 'hr' ? 'AI HR Assistant' : 'AI Sales Agent'} anything about your live workspace...`}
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
  const { activeTenantId } = useAuth();
  const { pushToast } = useWorkspace();
  const qc = useQueryClient();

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

  const decideMut = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) =>
      liveApi.decideAgentApproval(id, decision, `${decision} via AI Review Queue`, activeTenantId ?? undefined),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['agent-approvals', activeTenantId] });
      pushToast(`Proposal ${vars.decision}`, 'Decision saved to the audit log.', 'success');
    },
    onError: (err: Error) => pushToast('Maker-Checker / Role Block', err.message, 'error'),
  });

  if (runsQ.isLoading) return <LoadingSkeleton />;
  if (runsQ.isError) return <QueryError message={runsQ.error instanceof Error ? runsQ.error.message : "Unable to load agent activity."} onRetry={() => void runsQ.refetch()} />;
  const runs = runsQ.data?.items ?? [];
  const approvals = approvalsQ.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agent Activity & Human Review Queue"
        description="Persisted execution logs and L2 draft proposals requiring human sign-off (Maker-Checker enforced)."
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
                <TableHead>Impact</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Decision</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {approvals.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-mono-num text-[12px] font-medium">{a.proposed_action}</TableCell>
                  <TableCell className="text-ink-secondary">{a.impact_summary}</TableCell>
                  <TableCell><StatusBadge status={a.status.toUpperCase()} /></TableCell>
                  <TableCell>
                    {a.status === 'pending' ? (
                      <div className="flex items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => decideMut.mutate({ id: a.id, decision: 'approved' })}>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Approve
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => decideMut.mutate({ id: a.id, decision: 'rejected' })}>
                          <XCircle className="h-3.5 w-3.5 text-red-500" /> Reject
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-ink-muted">Decided</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {approvals.length === 0 && (
                <TableRow><TableCell colSpan={4} className="py-6 text-center text-ink-muted">No agent draft proposals queued yet.</TableCell></TableRow>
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
                <TableHead>Request</TableHead>
                <TableHead>Tools Used</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Started</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-mono-num text-[11.5px] text-ink-muted">{r.id.slice(0, 8)}</TableCell>
                  <TableCell className="max-w-xs truncate font-medium">{r.user_request}</TableCell>
                  <TableCell className="font-mono-num text-[11px] text-ink-secondary">
                    {(r.source_references ?? []).join(', ') || '—'}
                  </TableCell>
                  <TableCell><StatusBadge status={r.status.toUpperCase()} /></TableCell>
                  <TableCell className="font-mono-num text-[11px] text-ink-muted">{r.started_at.slice(0, 16).replace('T', ' ')}</TableCell>
                </TableRow>
              ))}
              {runs.length === 0 && (
                <TableRow><TableCell colSpan={5} className="py-6 text-center text-ink-muted">No agent runs recorded yet. Try asking Sales Agent or HR Assistant.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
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
