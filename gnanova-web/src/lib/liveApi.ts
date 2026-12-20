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

export interface AgentRecord {
  id: string;
  agent_key: string;
  name: string;
  agent_domain: 'orchestrator' | 'sales' | 'hr' | 'inventory' | 'procurement' | 'finance' | 'documents';
  description: string;
  is_enabled: boolean;
  status: string;
  policy: {
    id: string | null;
    max_autonomy_level: 'L0' | 'L1' | 'L2';
    kill_switch_enabled: boolean;
    disabled_tools: string[];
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
  started_at: string;
}

export interface AgentApprovalRecord {
  id: string;
  agent_run_id: string;
  proposed_action: string;
  impact_summary: string;
  status: string;
  reviewer_comment: string | null;
  created_at: string;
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
    write_executed: boolean;
  }) => void;
  onError?: (msg: string) => void;
}

async function streamAgent(
  agentDomain: 'sales' | 'hr' | 'orchestrator',
  prompt: string,
  tenantId: string | undefined,
  handlers: StreamAgentHandlers,
): Promise<void> {
  const sessionRes = supabase ? await supabase.auth.getSession() : null;
  const token = sessionRes?.data.session?.access_token;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenantId) headers['X-Tenant-ID'] = tenantId;

  const resp = await fetch(`${API_BASE_URL}/api/v1/agents/query/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ agent_domain: agentDomain, prompt }),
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
    apiRequest<{ items: AgentRecord[]; count: number; runtime?: AgentRuntimeStatus }>('/api/v1/agents', { tenantId }),

  updateAgentPolicy: (
    agentId: string,
    payload: { max_autonomy_level?: 'L0' | 'L1' | 'L2'; kill_switch_enabled?: boolean; disabled_tools?: string[] },
    tenantId?: string,
  ) =>
    apiRequest<Record<string, unknown>>(`/api/v1/agents/${agentId}/policy`, {
      method: 'PATCH',
      tenantId,
      body: JSON.stringify(payload),
    }),

  listAgentTools: (tenantId?: string) =>
    apiRequest<{ tools: AgentToolSpec[] }>('/api/v1/agents/tools', { tenantId }),

  queryAgent: (agentDomain: 'sales' | 'hr' | 'orchestrator', prompt: string, tenantId?: string) =>
    apiRequest<AgentQueryResponse>('/api/v1/agents/query', {
      method: 'POST',
      tenantId,
      body: JSON.stringify({ agent_domain: agentDomain, prompt }),
    }),

  streamAgent,

  listAgentRuns: (tenantId?: string) =>
    apiRequest<{ items: AgentRunRecord[]; count: number }>('/api/v1/agents/runs', { tenantId }),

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
