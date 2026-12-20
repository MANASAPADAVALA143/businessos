import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Bot,
  CheckCircle2,
  ChevronDown,
  Lightbulb,
  ListChecks,
  Plus,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { GuardedButton, PageHeader, StatusBadge } from '@/components/common';
import { Button, Card, CardContent, Input, Select } from '@/components/ui';
import { getRoleCapabilities, RBAC_CONFIG } from '@/config/rbac';
import { formatDateTimeIN, formatINR } from '@/lib/utils';
import { useApp } from '@/services/store';
import { AgentCode, AgentPolicy, AgentRun, AutonomyLevel } from '@/types/domain';

const DEFAULT_AGENT_LIST: AgentPolicy[] = [
  {
    agent_code: 'ORCHESTRATOR',
    display_name: 'Business Orchestrator',
    description: 'Cross-functional executive brief synthesizing stock, AR/AP & orders.',
    is_enabled: true,
    max_autonomy: 'L2',
    auto_approve_max_amount: 0,
    allowed_tools: ['query_erp'],
    escalation_role: 'OWNER_ADMIN',
  },
  {
    agent_code: 'CFO_AGENT',
    display_name: 'CFO Agent',
    description: 'Cash position, working capital, overdue receivables & P&L exposure.',
    is_enabled: true,
    max_autonomy: 'L1',
    auto_approve_max_amount: 0,
    allowed_tools: ['query_gl'],
    escalation_role: 'FINANCE_APPROVER',
  },
  {
    agent_code: 'SALES_AGENT',
    display_name: 'Sales Agent',
    description: 'Stalled quotations, pipeline conversion & customer credit limits.',
    is_enabled: true,
    max_autonomy: 'L1',
    auto_approve_max_amount: 0,
    allowed_tools: ['query_sales'],
    escalation_role: 'SALES',
  },
  {
    agent_code: 'PROCUREMENT_AGENT',
    display_name: 'Procurement Agent',
    description: 'Vendor lead times and 3-way match bill discrepancy checks.',
    is_enabled: true,
    max_autonomy: 'L2',
    auto_approve_max_amount: 50000,
    allowed_tools: ['query_p2p'],
    escalation_role: 'PROCUREMENT',
  },
  {
    agent_code: 'INVENTORY_AGENT',
    display_name: 'Inventory Agent',
    description: 'Reorder-point breaches and draft purchase requisition proposals.',
    is_enabled: true,
    max_autonomy: 'L2',
    auto_approve_max_amount: 100000,
    allowed_tools: ['queue_pr'],
    escalation_role: 'PROCUREMENT',
  },
  {
    agent_code: 'COLLECTIONS_AGENT',
    display_name: 'Collections Agent',
    description: 'Overdue customer invoices and WF05 payment reminder drafts.',
    is_enabled: true,
    max_autonomy: 'L2',
    auto_approve_max_amount: 0,
    allowed_tools: ['queue_email'],
    escalation_role: 'FINANCE_APPROVER',
  },
  {
    agent_code: 'DOCUMENT_AGENT',
    display_name: 'Document AI Agent',
    description: 'WF03 Vision OCR verification and PO/GRN total validation.',
    is_enabled: true,
    max_autonomy: 'L2',
    auto_approve_max_amount: 0,
    allowed_tools: ['extract_doc'],
    escalation_role: 'FINANCE_APPROVER',
  },
];

const STARTER_PROMPTS: { label: string; agent?: AgentCode; text: string }[] = [
  {
    label: 'Low stock & overdue AR',
    text: 'Which SKUs are below reorder point and which invoices are overdue?',
  },
  {
    label: 'Cash & working capital',
    agent: 'CFO_AGENT',
    text: 'Summarize our cash and bank position versus open AR and AP exposure.',
  },
  {
    label: '3-way match variances',
    agent: 'PROCUREMENT_AGENT',
    text: 'Which supplier bills have 3-way match variances or pending approvals?',
  },
];

function formatRelativeTime(isoString: string): string {
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function renderFormattedFactText(text: string): React.ReactNode {
  // Highlight SKUs, invoice/bill/PR/PO numbers, and INR figures cleanly in monospace
  const tokenRegex = /(SKU-\d+|INV-\d+|BILL-\d+|PR-\d+|PO-\d+|GRN-\d+|₹[\d,]+(?:\.\d{1,2})?|INR\s*[\d,]+(?:\.\d{1,2})?|[\d,]+(?:\.\d{1,2})?\s*INR)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) =>
    tokenRegex.test(part) ? (
      <span
        key={idx}
        className="font-mono tabular-nums font-semibold text-[#8A6A1F] dark:text-[#E5CC83]"
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function parseStructuredRun(run: AgentRun): {
  summary: string;
  facts: string[];
  assumptions: string[];
  recommendations: string[];
} {
  let summary = (run.summary || '').trim();
  let facts = Array.isArray(run.verified_facts) ? run.verified_facts.filter(Boolean) : [];
  let assumptions = Array.isArray(run.assumptions) ? run.assumptions.filter(Boolean) : [];
  let recommendations = Array.isArray(run.recommendations) ? run.recommendations.filter(Boolean) : [];

  const fencedMatch = summary.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const rawJsonCandidate =
    fencedMatch?.[1] ||
    (() => {
      const idx = summary.search(/\{\s*"(?:summary|facts|verified_facts)"\s*:/);
      if (idx === -1) return null;
      const lastBrace = summary.lastIndexOf('}');
      return lastBrace > idx ? summary.slice(idx, lastBrace + 1) : null;
    })();

  if (rawJsonCandidate) {
    try {
      const parsed = JSON.parse(rawJsonCandidate.trim()) as Record<string, unknown>;
      if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
        summary = parsed.summary.trim();
      } else {
        summary = summary
          .replace(/```(?:json)?[\s\S]*?```/gi, '')
          .replace(/\{\s*"(?:summary|facts|verified_facts)"[\s\S]*$/m, '')
          .trim();
      }
      if (facts.length === 0) {
        const parsedFacts = Array.isArray(parsed.verified_facts)
          ? parsed.verified_facts
          : Array.isArray(parsed.facts)
          ? parsed.facts
          : [];
        facts = parsedFacts.map((x) => String(x)).filter(Boolean);
      }
      if (assumptions.length === 0 && Array.isArray(parsed.assumptions)) {
        assumptions = parsed.assumptions.map((x) => String(x)).filter(Boolean);
      }
      if (recommendations.length === 0 && Array.isArray(parsed.recommendations)) {
        recommendations = parsed.recommendations.map((x) => String(x)).filter(Boolean);
      }
    } catch {
      // Keep original text cleanly if JSON block was truncated
      summary = summary.replace(/```(?:json)?[\s\S]*$/i, '').trim() || summary;
    }
  }

  return { summary, facts, assumptions, recommendations };
}

function renderSummaryContent(summary: string): React.ReactNode {
  const cleaned = summary.trim();
  if (!cleaned) return null;
  // Break inline `- SKU-` / bullet sequences cleanly onto structured lines
  const segments = cleaned
    .split(/\s+-\s+(?=[A-Z0-9])/g)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length <= 1) {
    return <p className="text-[15px] text-ink leading-relaxed">{renderFormattedFactText(cleaned)}</p>;
  }

  const [lead, ...bullets] = segments;
  return (
    <div className="space-y-2.5">
      <p className="text-[15px] text-ink leading-relaxed">{renderFormattedFactText(lead)}</p>
      <ul className="space-y-1.5 text-[13px] text-muted">
        {bullets.map((b, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#14B8A6] mt-1.5 shrink-0" />
            <span className="leading-relaxed">{renderFormattedFactText(b)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function renderDarkStatusPill(status: string): React.ReactNode {
  const s = (status || '').toUpperCase();
  const cls =
    s === 'COMPLETED' || s === 'APPROVED'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : s === 'FAILED' || s === 'REJECTED'
      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
      : 'bg-[#C6A14A]/15 text-[#8A6A1F] dark:text-[#E5CC83] border-[#C6A14A]/35';
  const dotCls =
    s === 'COMPLETED' || s === 'APPROVED'
      ? 'bg-emerald-400'
      : s === 'FAILED' || s === 'REJECTED'
      ? 'bg-rose-400'
      : 'bg-[#C6A14A]';
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
      {status}
    </span>
  );
}

export const AiPage: React.FC<{
  section: string;
  onNavigate?: (path: string) => void;
  queuedPrompt?: { text: string; id: number } | null;
  onConsumeQueuedPrompt?: () => void;
}> = ({ section, onNavigate, queuedPrompt, onConsumeQueuedPrompt }) => {
  const { db, user, can, askAgent, reviewAgentApproval, updateAgentPolicy } = useApp();
  const [selectedAgent, setSelectedAgent] = useState<AgentCode>(() => RBAC_CONFIG[user.role].defaultAgentCode);
  const [prompt, setPrompt] = useState('');
  const [isQuerying, setIsQuerying] = useState(false);
  const [threadRunIds, setThreadRunIds] = useState<string[]>([]);
  const [isFreshChat, setIsFreshChat] = useState(false);
  const [pendingTurn, setPendingTurn] = useState<{ agent_code: AgentCode; prompt: string } | null>(null);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const knownRunIdsRef = useRef<Set<string>>(new Set(db.agent_runs.map((r) => r.id)));
  const lastConsumedQueuedIdRef = useRef<number | null>(null);

  const capabilities = getRoleCapabilities(user.role);
  const agentList = db.agent_policies.length > 0 ? db.agent_policies : DEFAULT_AGENT_LIST;

  useEffect(() => {
    setSelectedAgent(RBAC_CONFIG[user.role].defaultAgentCode);
  }, [user.role]);

  useEffect(() => {
    const newIds = db.agent_runs
      .filter((r) => !knownRunIdsRef.current.has(r.id))
      .map((r) => r.id)
      .reverse();
    if (newIds.length > 0) {
      newIds.forEach((id) => knownRunIdsRef.current.add(id));
      setThreadRunIds((prev) => [...prev, ...newIds.filter((id) => !prev.includes(id))]);
      setIsFreshChat(false);
    }
  }, [db.agent_runs]);

  useEffect(() => {
    if (section !== 'ask') return;
    if (isFreshChat || pendingTurn || queuedPrompt?.text || threadRunIds.length > 0) return;
    const latestCompleted = db.agent_runs.find(
      (r) =>
        r.status !== ('RUNNING' as string) ||
        r.verified_facts.length > 0 ||
        r.assumptions.length > 0 ||
        r.recommendations.length > 0 ||
        Boolean(r.summary)
    );
    if (latestCompleted) {
      setThreadRunIds([latestCompleted.id]);
    }
  }, [section, db.agent_runs, isFreshChat, pendingTurn, queuedPrompt, threadRunIds.length]);

  useEffect(() => {
    if (section !== 'ask' || !queuedPrompt?.text) return;
    if (lastConsumedQueuedIdRef.current === queuedPrompt.id) return;
    lastConsumedQueuedIdRef.current = queuedPrompt.id;
    const text = queuedPrompt.text;
    const roleAgent = RBAC_CONFIG[user.role].defaultAgentCode;
    setSelectedAgent(roleAgent);
    setIsFreshChat(false);
    setPrompt('');
    onConsumeQueuedPrompt?.();
    if (!capabilities.isReadOnly) {
      setPendingTurn({ agent_code: roleAgent, prompt: text });
      setIsQuerying(true);
      void askAgent(roleAgent, text).finally(() => {
        setIsQuerying(false);
        setPendingTurn(null);
      });
    }
  }, [section, queuedPrompt, user.role, capabilities.isReadOnly, askAgent, onConsumeQueuedPrompt]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [prompt]);

  useEffect(() => {
    if (section !== 'ask') return;
    scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [section, threadRunIds, pendingTurn, isQuerying]);

  useEffect(() => {
    if (!agentMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAgentMenuOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAgentMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [agentMenuOpen]);

  if (section === 'overview') {
    return (
      <div className="space-y-5">
        <PageHeader
          title="AI Agent Directory"
          description="7 specialist agents governed by tenant policies and L0–L3 autonomy gates"
        />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {agentList.map((p) => (
            <Card key={p.agent_code}>
              <CardContent className="pt-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-sm text-ink font-display">
                    <Bot className="w-4 h-4 text-[#14B8A6]" />
                    {p.display_name}
                  </div>
                  <StatusBadge status={p.is_enabled ? 'ACTIVE' : 'BLOCKED'} />
                </div>
                <p className="text-xs text-muted leading-relaxed">{p.description}</p>
                <div className="flex items-center justify-between pt-2 border-t border-line text-[11px] text-muted">
                  <span>
                    Max Autonomy: <strong className="font-mono text-ink">{p.max_autonomy}</strong>
                  </span>
                  <span>
                    Escalation: <strong className="font-mono text-ink">{p.escalation_role}</strong>
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'ask') {
    const completedRuns = db.agent_runs.filter(
      (r) =>
        r.status !== ('RUNNING' as string) ||
        r.verified_facts.length > 0 ||
        r.assumptions.length > 0 ||
        r.recommendations.length > 0 ||
        Boolean(r.summary)
    );
    const threadRuns = threadRunIds
      .map((id) => db.agent_runs.find((r) => r.id === id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
    const latestShownRunId = threadRuns[threadRuns.length - 1]?.id ?? null;
    const activeAgentMeta = agentList.find((a) => a.agent_code === selectedAgent) || agentList[0];
    const showQuickChipsAlways = threadRuns.length === 0 && !pendingTurn;

    const runQuery = async (agentToRun: AgentCode, textToRun: string) => {
      const cleaned = textToRun.trim();
      if (!cleaned || isQuerying || !can('ai:ask')) return;
      setIsFreshChat(false);
      setPrompt('');
      setAgentMenuOpen(false);
      setPendingTurn({ agent_code: agentToRun, prompt: cleaned });
      setIsQuerying(true);
      try {
        await askAgent(agentToRun, cleaned);
      } finally {
        setIsQuerying(false);
        setPendingTurn(null);
      }
    };

    return (
      <div className="flex flex-col h-full min-h-0 bg-canvas text-ink">
        {/* Slim Single-Line Top Bar */}
        <div className="shrink-0 bg-elevated border-b border-line px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-base font-bold font-display text-ink tracking-tight truncate">
              Ask Business OS
            </h1>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-elevated border border-line text-muted shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[#14B8A6]" />
              Live ERP Co-Pilot • Human-Gated L2
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsFreshChat(true);
              setThreadRunIds([]);
              setPendingTurn(null);
              setPrompt('');
              setAgentMenuOpen(false);
              textareaRef.current?.focus();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-elevated hover:bg-hover text-xs font-medium text-ink transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-[#C6A14A]" /> New Chat
          </button>
        </div>

        {/* Conversational Body + Right Context Rail */}
        <div className="flex-1 min-h-0 grid lg:grid-cols-[minmax(0,1fr)_288px]">
          {/* Main Chat Column */}
          <div className="relative flex flex-col min-w-0 min-h-0 bg-canvas">
            {/* Scrollable Message Viewport */}
            <div className="flex-1 overflow-y-auto px-6 pt-6 pb-48">
              <div className="max-w-3xl mx-auto w-full space-y-6">
                {/* Empty / New Chat Welcome State */}
                {threadRuns.length === 0 && !pendingTurn && !isQuerying && (
                  <div className="py-14 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-surface border border-[#C6A14A]/40 mx-auto flex items-center justify-center shadow-card">
                      <Sparkles className="w-5 h-5 text-[#C6A14A]" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="text-lg font-bold font-display text-ink">
                        {activeAgentMeta?.display_name || 'Business Orchestrator'}
                      </h2>
                      <p className="text-sm text-muted max-w-md mx-auto leading-relaxed">
                        Query live stock ledgers, overdue AR invoices, 3-way match variances, or queue an L2 draft for human approval.
                      </p>
                    </div>
                  </div>
                )}

                {/* Multi-Turn Message Stream */}
                {threadRuns.map((run) => {
                  const structured = parseStructuredRun(run);
                  return (
                    <div key={run.id} className="space-y-4">
                      {/* User Prompt Pill (Right-Aligned) */}
                      <div className="flex justify-end">
                        <div className="bg-elevated border border-line text-ink rounded-2xl rounded-br-sm px-4 py-3 max-w-xl shadow-card text-sm leading-relaxed">
                          {run.prompt}
                        </div>
                      </div>

                      {/* AI Specialist Structured Turn (Left-Aligned Graphite Surface) */}
                      <article className="bg-surface border border-line rounded-2xl p-6 max-w-3xl shadow-card space-y-5">
                        {/* Card Header */}
                        <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-line">
                          <div className="flex items-center gap-2.5">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-md bg-elevated border border-line text-[#0F766E] dark:text-teal-300">
                              <Bot className="w-3 h-3 text-[#14B8A6]" />
                              {run.agent_code}
                            </span>
                            {run.duration_ms > 0 && (
                              <span className="text-[11px] font-mono tabular-nums text-muted">
                                {(run.duration_ms / 1000).toFixed(1)}s
                              </span>
                            )}
                          </div>
                          {renderDarkStatusPill(run.status)}
                        </header>

                        {/* Executive Summary */}
                        {structured.summary && (
                          <section className="border-l-2 border-[#14B8A6] pl-4">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-muted mb-1.5">
                              Executive Summary
                            </div>
                            {renderSummaryContent(structured.summary)}
                          </section>
                        )}

                        {/* Verified Facts */}
                        {structured.facts.length > 0 && (
                          <section className="pt-4 border-t border-line space-y-2.5">
                            <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-muted">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6]" />
                              Verified Facts (Live Records)
                            </div>
                            <div className="divide-y divide-line">
                              {structured.facts.map((fact, idx) => (
                                <div key={idx} className="py-2.5 first:pt-1 last:pb-0 flex items-start gap-3">
                                  <span className="w-6 h-6 rounded-md bg-[#0F766E]/15 border border-[#14B8A6]/30 text-[#0F766E] dark:text-teal-300 font-mono text-[11px] font-semibold tabular-nums inline-flex items-center justify-center whitespace-nowrap shrink-0 mt-0.5">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  <p className="text-[13px] text-ink leading-relaxed flex-1 min-w-0">
                                    {renderFormattedFactText(fact)}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </section>
                        )}

                        {/* Assumptions & Recommendations (2-Column Grid) */}
                        {(structured.assumptions.length > 0 || structured.recommendations.length > 0) && (
                          <section className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-line">
                            {structured.assumptions.length > 0 && (
                              <div className="space-y-2">
                                <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-muted">
                                  <Lightbulb className="w-3.5 h-3.5 text-[#C6A14A]" />
                                  Assumptions
                                </div>
                                <ul className="space-y-1.5 text-[13px] text-muted leading-relaxed">
                                  {structured.assumptions.map((a, i) => (
                                    <li key={i} className="flex items-start gap-2">
                                      <span className="w-1 h-1 rounded-full bg-slate-500 mt-2 shrink-0" />
                                      <span>{renderFormattedFactText(a)}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {structured.recommendations.length > 0 && (
                              <div className="space-y-2">
                                <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-[#0F766E] dark:text-teal-300">
                                  <ListChecks className="w-3.5 h-3.5 text-[#14B8A6]" />
                                  Recommendations
                                </div>
                                <ul className="space-y-1.5 text-[13px] text-ink leading-relaxed">
                                  {structured.recommendations.map((r, i) => (
                                    <li key={i} className="flex items-start gap-2">
                                      <span className="w-1 h-1 rounded-full bg-[#14B8A6] mt-2 shrink-0" />
                                      <span>{renderFormattedFactText(r)}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </section>
                        )}

                        {structured.facts.length === 0 &&
                          structured.assumptions.length === 0 &&
                          structured.recommendations.length === 0 &&
                          !structured.summary && (
                            <div className="py-4 text-center text-xs text-muted border-t border-line">
                              No structured fields returned for this run.
                            </div>
                          )}

                        {/* Human Approval Gate Banner */}
                        {(run.requires_approval || run.proposed_action) && (
                          <section className="bg-[#C6A14A]/10 border border-[#C6A14A]/35 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[#8A6A1F] dark:text-[#E5CC83]">
                                Requires Human Approval
                              </div>
                              <div className="text-sm font-semibold text-ink mt-0.5">
                                {run.proposed_action?.summary || 'Proposed action queued for sign-off'}
                              </div>
                              {run.proposed_action && (
                                <div className="text-xs text-muted font-mono tabular-nums mt-0.5">
                                  Estimated Impact: {formatINR(run.proposed_action.estimated_impact)}
                                </div>
                              )}
                            </div>
                            {onNavigate && (
                              <Button size="sm" variant="gold" onClick={() => onNavigate('/app/ai/review-queue')}>
                                Review &amp; Approve in Queue <ArrowRight className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </section>
                        )}
                      </article>
                    </div>
                  );
                })}

                {/* Live Thinking State */}
                {(pendingTurn || isQuerying) && (
                  <div className="space-y-4">
                    {pendingTurn && (
                      <div className="flex justify-end">
                        <div className="bg-elevated border border-line text-ink rounded-2xl rounded-br-sm px-4 py-3 max-w-xl shadow-card text-sm leading-relaxed">
                          {pendingTurn.prompt}
                        </div>
                      </div>
                    )}
                    <div className="bg-surface border border-line rounded-2xl p-6 max-w-3xl shadow-card space-y-4">
                      <div className="flex items-center justify-between pb-3 border-b border-line">
                        <div className="flex items-center gap-2.5">
                          <Sparkles className="w-4 h-4 text-[#14B8A6] animate-pulse" />
                          <span className="text-sm font-medium text-ink">
                            {agentList.find((a) => a.agent_code === (pendingTurn?.agent_code || selectedAgent))?.display_name ||
                              'Business Orchestrator'}{' '}
                            is querying live stock, AR/AP &amp; orders...
                          </span>
                        </div>
                        <span className="text-[11px] font-mono font-semibold text-[#14B8A6]">RUNNING</span>
                      </div>
                      <div className="space-y-2.5">
                        <div className="h-4 w-5/6 rounded bg-hover animate-pulse" />
                        <div className="h-4 w-2/3 rounded bg-hover animate-pulse" />
                        <div className="h-7 w-full rounded bg-hover animate-pulse" />
                      </div>
                    </div>
                  </div>
                )}

                <div ref={scrollBottomRef} className="h-1" />
              </div>
            </div>

            {/* Bottom-Docked Floating Composer */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-6 pb-5 pt-12 bg-gradient-to-t from-canvas via-canvas to-transparent">
              <div className="group pointer-events-auto max-w-3xl mx-auto w-full space-y-2">
                {/* Quick Starter Chips */}
                <div
                  className={`flex flex-wrap items-center gap-2 transition-opacity duration-150 ${
                    showQuickChipsAlways || composerFocused
                      ? 'opacity-100 pointer-events-auto'
                      : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
                  }`}
                >
                  {STARTER_PROMPTS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={isQuerying || !can('ai:ask')}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        const targetAgent = chip.agent || selectedAgent;
                        if (chip.agent) setSelectedAgent(chip.agent);
                        void runQuery(targetAgent, chip.text);
                      }}
                      className="px-3 py-1 rounded-full bg-surface hover:bg-hover border border-line hover:border-[#C6A14A]/50 text-xs text-ink shadow-card transition-colors disabled:opacity-50"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                {/* Floating Composer Card */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runQuery(selectedAgent, prompt);
                  }}
                  className="rounded-2xl bg-surface border border-line focus-within:border-[#C6A14A]/50 shadow-elevated p-3 space-y-2 transition-colors"
                >
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={prompt}
                    disabled={!can('ai:ask')}
                    onFocus={() => setComposerFocused(true)}
                    onBlur={() => setComposerFocused(false)}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void runQuery(selectedAgent, prompt);
                      }
                    }}
                    placeholder={
                      can('ai:ask')
                        ? 'Ask Business OS about stock risks, overdue invoices, 3-way match, or draft a PR...'
                        : 'Auditor read-only mode — inspect completed runs in the history rail'
                    }
                    className="w-full px-2 py-1 text-sm text-ink placeholder:text-muted bg-transparent focus:outline-none resize-none leading-relaxed max-h-[128px] overflow-y-auto disabled:opacity-60 caret-ink"
                  />

                  {/* Bottom Toolbar */}
                  <div className="pt-2 border-t border-line flex items-center justify-between gap-3">
                    {/* Left — Compact Specialist Selector Popover */}
                    <div className="relative" ref={popoverRef}>
                      <button
                        type="button"
                        onClick={() => setAgentMenuOpen((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-elevated hover:bg-hover border border-line text-xs font-medium text-ink transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#C6A14A]" />
                        <span>{activeAgentMeta?.display_name || 'Business Orchestrator'}</span>
                        <span className="text-muted">•</span>
                        <span className="font-mono text-[11px] text-[#0F766E] dark:text-teal-300 font-semibold">
                          {activeAgentMeta?.max_autonomy || 'L2'}
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 text-muted" />
                      </button>

                      {agentMenuOpen && (
                        <div className="absolute bottom-full left-0 mb-2 w-80 bg-surface border border-line rounded-xl shadow-elevated py-1.5 z-40">
                          <div className="px-3 py-1.5 border-b border-line text-[10px] font-mono font-semibold uppercase tracking-wider text-muted">
                            Select AI Specialist
                          </div>
                          <div className="max-h-72 overflow-y-auto py-1">
                            {agentList.map((ag) => {
                              const isSelected = ag.agent_code === selectedAgent;
                              return (
                                <button
                                  key={ag.agent_code}
                                  type="button"
                                  onClick={() => {
                                    setSelectedAgent(ag.agent_code);
                                    setAgentMenuOpen(false);
                                    textareaRef.current?.focus();
                                  }}
                                  className={`w-full text-left px-3 py-2 flex items-start gap-2.5 transition-colors ${
                                    isSelected ? 'bg-[#0F766E]/20' : 'hover:bg-hover'
                                  }`}
                                >
                                  <span
                                    className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                                      isSelected ? 'bg-[#14B8A6]' : 'bg-slate-600'
                                    }`}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-ink truncate">
                                        {ag.display_name}
                                      </span>
                                      <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-hover text-muted shrink-0">
                                        {ag.max_autonomy}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-muted line-clamp-1 mt-0.5">
                                      {ag.description}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right — Primary Send Button */}
                    <GuardedButton
                      permission="ai:ask"
                      type="submit"
                      variant="secondary"
                      size="sm"
                      disabled={isQuerying || !prompt.trim()}
                      className="rounded-full bg-[#0F766E] hover:bg-[#148F85] text-white px-4 border-transparent"
                    >
                      {isQuerying ? 'Running...' : 'Run'}
                      <ArrowUp className="w-3.5 h-3.5" />
                    </GuardedButton>
                  </div>
                </form>
              </div>
            </div>
          </div>

          {/* Right Context Rail (288px fixed width) */}
          <aside className="hidden lg:flex flex-col border-l border-line bg-elevated min-h-0 overflow-y-auto">
            {/* Active Specialist Summary Card */}
            <div className="p-4 space-y-2 border-b border-line">
              <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-muted">
                Active Specialist
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink font-display truncate">
                  {activeAgentMeta?.display_name}
                </span>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-[#0F766E]/15 border border-[#14B8A6]/30 text-[#0F766E] dark:text-teal-300 shrink-0">
                  Max {activeAgentMeta?.max_autonomy}
                </span>
              </div>
              <p className="text-xs text-muted leading-relaxed">{activeAgentMeta?.description}</p>
            </div>

            {/* Recent Co-Pilot Runs */}
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="px-4 py-2.5 border-b border-line flex items-center justify-between shrink-0">
                <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-muted">
                  Recent Co-Pilot Runs
                </span>
                <span className="text-[10px] font-mono tabular-nums text-muted">
                  {completedRuns.length}
                </span>
              </div>
              <div className="divide-y divide-line">
                {completedRuns.slice(0, 12).map((r) => {
                  const isSelected = latestShownRunId === r.id;
                  const dotColor =
                    r.status === 'COMPLETED'
                      ? 'bg-[#14B8A6]'
                      : r.status === 'FAILED'
                      ? 'bg-rose-400'
                      : 'bg-[#C6A14A]';
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setIsFreshChat(false);
                        setPendingTurn(null);
                        setThreadRunIds([r.id]);
                      }}
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        isSelected
                          ? 'bg-hover border-l-2 border-[#C6A14A]'
                          : 'hover:bg-hover border-l-2 border-transparent'
                      }`}
                    >
                      <p className={`text-xs line-clamp-1 ${isSelected ? 'font-semibold text-ink' : 'text-muted'}`}>
                        {r.prompt}
                      </p>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-muted font-mono">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                        <span className="truncate">{r.agent_code}</span>
                        <span>•</span>
                        <span className="shrink-0">{formatRelativeTime(r.created_at)}</span>
                      </div>
                    </button>
                  );
                })}
                {completedRuns.length === 0 && (
                  <div className="p-5 text-center text-xs text-muted">No runs yet.</div>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  if (section === 'runs') {
    return (
      <div className="space-y-5">
        <PageHeader title="Agent Execution Runs" description="Full observability log of agent prompts, durations, and outcomes" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Agent</th>
                  <th className="px-4 py-3">Prompt / Trigger</th>
                  <th className="px-4 py-3">Triggered By</th>
                  <th className="px-4 py-3 text-right">Duration</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.agent_runs.map((r) => (
                  <tr key={r.id} className="hover:bg-hover">
                    <td className="px-4 py-3 text-muted font-mono">{formatDateTimeIN(r.created_at)}</td>
                    <td className="px-4 py-3 font-mono font-bold text-[#8A6A1F] dark:text-[#E5CC83]">{r.agent_code}</td>
                    <td className="px-4 py-3 text-ink max-w-md truncate">{r.prompt}</td>
                    <td className="px-4 py-3 text-muted">{r.triggered_by}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">{r.duration_ms}ms</td>
                    <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'review-queue') {
    return (
      <div className="space-y-5">
        <PageHeader
          title="AI Human Review Queue (HITL)"
          description="Approve & Execute L2 AI drafts (rpc_review_agent_approval): materializes real DRAFT PRs or triggers WF05 collection emails"
        />
        <div className="space-y-4">
          {db.agent_approvals.map((item) => (
            <Card key={item.id} className={item.status === 'PENDING' ? 'border-[#0F766E]/40' : ''}>
              <CardContent className="pt-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-obsidian-900 text-[#D4AF37]">
                        {item.agent_code}
                      </span>
                      <StatusBadge status={item.action_type} />
                      <StatusBadge status={item.status} />
                      <span className="font-mono font-bold text-sm text-ink tabular-nums">
                        {formatINR(item.estimated_amount)}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-ink font-display">{item.title}</h3>
                    <p className="text-xs text-muted leading-relaxed">{item.rationale}</p>
                  </div>

                  {item.status === 'PENDING' ? (
                    <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                      <Input
                        placeholder="Review notes..."
                        value={reviewNotes[item.id] || ''}
                        onChange={(e) => setReviewNotes({ ...reviewNotes, [item.id]: e.target.value })}
                        className="sm:w-44 text-xs"
                      />
                      <GuardedButton
                        permission="ai:review_approve"
                        variant="secondary"
                        size="sm"
                        onClick={() => reviewAgentApproval(item.id, 'APPROVED', reviewNotes[item.id] || 'Approved for execution')}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Execute
                      </GuardedButton>
                      <GuardedButton
                        permission="ai:review_approve"
                        variant="outline"
                        size="sm"
                        onClick={() => reviewAgentApproval(item.id, 'REJECTED', reviewNotes[item.id] || 'Declined')}
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </GuardedButton>
                    </div>
                  ) : (
                    <div className="text-xs text-right text-muted">
                      <div>Reviewed by <strong className="text-ink">{item.reviewed_by}</strong></div>
                      {item.resulting_entity_no && (
                        <div className="font-mono font-bold text-emerald-400 mt-0.5">Created: {item.resulting_entity_no}</div>
                      )}
                    </div>
                  )}
                </div>

                {item.evidence.length > 0 && (
                  <div className="bg-elevated rounded-xl p-3 border border-line text-xs space-y-1">
                    <div className="font-semibold text-ink">Supporting Evidence:</div>
                    {item.evidence.map((ev, i) => (
                      <div key={i} className="text-muted">• {ev}</div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  // policies
  return (
    <div className="space-y-5">
      <PageHeader
        title="Agent Autonomy Policies"
        description="Configure is_enabled, max_autonomy (L0–L3), and auto_approve_max_amount per specialist agent"
      />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-elevated border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3">Agent</th>
                <th className="px-4 py-3">Enabled</th>
                <th className="px-4 py-3">Max Autonomy</th>
                <th className="px-4 py-3">Auto-Approve Cap (INR)</th>
                <th className="px-4 py-3">Escalation Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {agentList.map((pol) => (
                <tr key={pol.agent_code} className="hover:bg-hover">
                  <td className="px-4 py-3">
                    <div className="font-bold text-ink">{pol.display_name}</div>
                    <div className="text-[11px] text-muted font-mono">{pol.agent_code}</div>
                  </td>
                  <td className="px-4 py-3">
                    <GuardedButton
                      permission="ai:manage_policies"
                      size="sm"
                      variant={pol.is_enabled ? 'secondary' : 'outline'}
                      onClick={() => updateAgentPolicy(pol.agent_code, { is_enabled: !pol.is_enabled })}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {pol.is_enabled ? 'Enabled' : 'Paused'}
                    </GuardedButton>
                  </td>
                  <td className="px-4 py-3">
                    <Select
                      value={pol.max_autonomy}
                      disabled={capabilities.isReadOnly || !can('ai:manage_policies')}
                      onChange={(e) => updateAgentPolicy(pol.agent_code, { max_autonomy: e.target.value as AutonomyLevel })}
                      className="w-28 text-xs"
                    >
                      <option value="L0">L0 (Observe)</option>
                      <option value="L1">L1 (Recommend)</option>
                      <option value="L2">L2 (Prepare)</option>
                      <option value="L3">L3 (Bounded)</option>
                    </Select>
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums">{formatINR(pol.auto_approve_max_amount)}</td>
                  <td className="px-4 py-3 font-mono">{pol.escalation_role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
