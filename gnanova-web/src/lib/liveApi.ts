import { API_BASE_URL, apiRequest } from './apiClient';
import { supabase } from './supabase';

export interface AgentToolSpec {
  name: string;
  domain: string;
  autonomy: string;
  required_permission: string;
  allowed_for_user: boolean;
  description: string;
}

export type AgentDomain =
  | 'orchestrator'
  | 'sales'
  | 'hr'
  | 'inventory'
  | 'procurement'
  | 'finance'
  | 'collections'
  | 'documents';

export interface AgentRecord {
  id: string;
  agent_key: string;
  name: string;
  agent_domain: 'orchestrator' | 'sales' | 'hr' | 'inventory' | 'procurement' | 'finance' | 'documents';
  effective_domain?: AgentDomain;
  description: string;
  is_enabled: boolean;
  status: string;
  policy: {
    id: string | null;
    max_autonomy_level: 'L0' | 'L1' | 'L2';
    kill_switch_enabled: boolean;
    disabled_tools: string[];
    allowed_tools?: string[];
    policy_config?: Record<string, unknown>;
  };
  runs_count: number;
  pending_approvals_count: number;
}

export interface AgentRuntimeStatus {
  engine: string;
  mode: string;
  configured: boolean;
  provider: string | null;
  model: string | null;
  base_url_configured: boolean;
  rule_based_fallback: boolean;
  required_env: string[];
}

export interface AgentQueryResponse {
  run_id: string | null;
  engine?: string;
  provider?: string;
  model?: string;
  agent_domain: string;
  autonomy_level: string;
  mode: string;
  tenant_id: string;
  answer: string;
  tools_invoked: string[];
  tools_denied: { tool: string; reason: string }[];
  observed_facts: Record<string, unknown>[];
  pending_approval_id: string | null;
  recommended_next_step: string;
  write_executed: boolean;
}

export interface AgentRunRecord {
  id: string;
  agent_id: string;
  trigger_type: string;
  user_request: string;
  final_response: string | null;
  source_references: string[];
  status: string;
  error_message?: string | null;
  token_usage?: number;
  correlation_id?: string | null;
  started_at: string;
  finished_at?: string | null;
}

export interface AgentToolExecutionRecord {
  id: string;
  tool_name: string;
  input_summary: Record<string, unknown>;
  output_summary: Record<string, unknown>;
  duration_ms: number | null;
  status: string;
  error_message: string | null;
  executed_at: string;
}

export interface AgentExecutionLogRecord {
  id: string;
  log_level: string;
  event_name: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface AgentApprovalRecord {
  id: string;
  agent_run_id: string;
  proposed_action: string;
  action_payload?: Record<string, unknown>;
  impact_summary: string;
  requested_by_user_id?: string | null;
  reviewer_user_id?: string | null;
  status: string;
  reviewer_comment: string | null;
  decided_at?: string | null;
  created_at: string;
}

export interface AgentRunDetail {
  run: AgentRunRecord;
  agent: { id: string; agent_key: string; name: string; agent_domain: string } | null;
  tool_executions: AgentToolExecutionRecord[];
  execution_logs: AgentExecutionLogRecord[];
  approvals: AgentApprovalRecord[];
}

export interface AgentRecommendation {
  id: string;
  severity: 'WARNING' | 'OVERDUE' | 'INFO';
  title: string;
  detail: string;
  target: string;
}

export interface StreamAgentHandlers {
  onStatus?: (data: { message: string; provider?: string; model?: string }) => void;
  onToolStart?: (data: { tool: string }) => void;
  onToolEnd?: (data: { tool: string; status: string; duration_ms?: number }) => void;
  onToken?: (text: string) => void;
  onDone?: (data: {
    run_id: string | null;
    provider?: string;
    model?: string;
    autonomy_level: string;
    tools_invoked: string[];
    tools_denied: { tool: string; reason: string }[];
    pending_approval_id: string | null;
    pending_approval_ids?: string[];
    token_usage?: number;
    write_executed: boolean;
  }) => void;
  onError?: (msg: string) => void;
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

async function streamAgent(
  agentDomain: AgentDomain,
  prompt: string,
  tenantId: string | undefined,
  handlers: StreamAgentHandlers,
  history: ChatHistoryTurn[] = [],
): Promise<void> {
  const sessionRes = supabase ? await supabase.auth.getSession() : null;
  const token = sessionRes?.data.session?.access_token;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenantId) headers['X-Tenant-ID'] = tenantId;

  const resp = await fetch(`${API_BASE_URL}/api/v1/agents/query/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ agent_domain: agentDomain, prompt, history }),
  });

  if (!resp.ok || !resp.body) {
    let msg = `Stream failed (${resp.status})`;
    try {
      const errBody = await resp.json();
      msg = errBody?.error?.message || msg;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';

    for (const rawBlock of parts) {
      let eventName = 'message';
      let dataLine = '';
      for (const line of rawBlock.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      try {
        const parsed = JSON.parse(dataLine);
        if (eventName === 'status') handlers.onStatus?.(parsed);
        else if (eventName === 'tool_start') handlers.onToolStart?.(parsed);
        else if (eventName === 'tool_end') handlers.onToolEnd?.(parsed);
        else if (eventName === 'token') handlers.onToken?.(String(parsed.text ?? ''));
        else if (eventName === 'done') handlers.onDone?.(parsed);
        else if (eventName === 'error') handlers.onError?.(parsed.message || 'Streaming error');
      } catch {
        // ignore malformed chunk
      }
    }
  }
}

export const liveApi = {
  getAgentRuntime: (tenantId?: string) =>
    apiRequest<AgentRuntimeStatus>('/api/v1/agents/runtime', { tenantId }),

  listAgents: (tenantId?: string) =>
    apiRequest<{ items: AgentRecord[]; count: number; allowed_domains?: AgentDomain[]; total_pending_approvals?: number; runtime?: AgentRuntimeStatus }>('/api/v1/agents', { tenantId }),

  updateAgentPolicy: (
    agentId: string,
    payload: {
      max_autonomy_level?: 'L0' | 'L1' | 'L2';
      kill_switch_enabled?: boolean;
      disabled_tools?: string[];
      allowed_tools?: string[];
      policy_config?: Record<string, unknown>;
    },
    tenantId?: string,
  ) =>
    apiRequest<Record<string, unknown>>(`/api/v1/agents/${agentId}/policy`, {
      method: 'PATCH',
      tenantId,
      body: JSON.stringify(payload),
    }),

  emergencyStopAgents: (enabled: boolean, tenantId?: string) =>
    apiRequest<{ kill_switch_enabled: boolean; policies_updated: number }>('/api/v1/agents/emergency-stop', {
      method: 'POST',
      tenantId,
      body: JSON.stringify({ enabled }),
    }),

  listAgentTools: (tenantId?: string) =>
    apiRequest<{ tools: AgentToolSpec[] }>('/api/v1/agents/tools', { tenantId }),

  queryAgent: (agentDomain: AgentDomain, prompt: string, tenantId?: string, history: ChatHistoryTurn[] = []) =>
    apiRequest<AgentQueryResponse>('/api/v1/agents/query', {
      method: 'POST',
      tenantId,
      body: JSON.stringify({ agent_domain: agentDomain, prompt, history }),
    }),

  streamAgent,

  listAgentRuns: (tenantId?: string) =>
    apiRequest<{ items: AgentRunRecord[]; count: number }>('/api/v1/agents/runs', { tenantId }),

  getAgentRunDetail: (runId: string, tenantId?: string) =>
    apiRequest<AgentRunDetail>(`/api/v1/agents/runs/${runId}`, { tenantId }),

  retryAgentRun: (runId: string, tenantId?: string) =>
    apiRequest<AgentQueryResponse>(`/api/v1/agents/runs/${runId}/retry`, { method: 'POST', tenantId }),

  cancelAgentRun: (runId: string, tenantId?: string) =>
    apiRequest<AgentRunRecord>(`/api/v1/agents/runs/${runId}/cancel`, { method: 'POST', tenantId }),

  getAutomationStatus: (tenantId?: string) =>
    apiRequest<{
      engine: string;
      n8n_required: boolean;
      scheduler_active: boolean;
      llm_configured: boolean;
      outbox_processed: number;
      outbox_failed: number;
      scheduled_runs: number;
      last_tick_at: string | null;
    }>('/api/v1/agents/automation/status', { tenantId }),

  sweepOutboxNow: (tenantId?: string) =>
    apiRequest<{ processed: number; failed: number; agent_runs_created: string[] }>('/api/v1/agents/automation/run-outbox', {
      method: 'POST',
      tenantId,
    }),

  listDocumentExtractions: (tenantId?: string) =>
    apiRequest<{
      items: {
        id: string;
        document_id: string;
        document_title: string;
        document_type: string;
        extractor_type: string;
        job_status: string;
        review_status: string;
        confidence_score: string | number | null;
        extracted_json: Record<string, unknown>;
        exceptions: { code: string; severity: string; message: string }[];
        created_at: string;
      }[];
      count: number;
    }>('/api/v1/documents/extraction-queue', { tenantId }),

  extractDocument: (documentId: string, inlineText?: string, tenantId?: string) =>
    apiRequest<Record<string, unknown>>(`/api/v1/documents/${documentId}/extract`, {
      method: 'POST',
      tenantId,
      body: JSON.stringify(inlineText ? { inline_text: inlineText } : {}),
    }),

  reviewExtractionJob: (jobId: string, decision: 'approved' | 'rejected' | 'corrected', editsJson: Record<string, unknown> = {}, tenantId?: string) =>
    apiRequest<Record<string, unknown>>(`/api/v1/documents/extractions/${jobId}/review`, {
      method: 'POST',
      tenantId,
      body: JSON.stringify({ decision, edits_json: editsJson }),
    }),

  triggerAgentEvent: (
    eventType: 'stock.below_reorder_point' | 'invoice.overdue' | 'po.delayed' | 'documents.exceptions' | 'scheduled.daily_briefing',
    tenantId?: string,
  ) =>
    apiRequest<AgentQueryResponse>('/api/v1/agents/trigger-event', {
      method: 'POST',
      tenantId,
      body: JSON.stringify({ event_type: eventType, trigger_type: eventType.startsWith('scheduled.') ? 'scheduled' : 'domain_event' }),
    }),

  listAgentApprovals: (tenantId?: string) =>
    apiRequest<{ items: AgentApprovalRecord[]; count: number }>('/api/v1/agents/approvals', { tenantId }),

  decideAgentApproval: (id: string, decision: 'approved' | 'rejected', comment = '', tenantId?: string) =>
    apiRequest<AgentApprovalRecord>(`/api/v1/agents/approvals/${id}/decide`, {
      method: 'POST',
      tenantId,
      body: JSON.stringify({ decision, comment }),
    }),

  getRecommendations: (tenantId?: string) =>
    apiRequest<{ items: AgentRecommendation[]; count: number }>('/api/v1/agents/recommendations', { tenantId }),
};
