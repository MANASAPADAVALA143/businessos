import { ENV } from '@/config/env';
import { DEMO_TENANT_ID } from '@/data/seedData';
import { supabase } from '@/lib/supabase';
import { AgentCode } from '@/types/domain';

export class N8nWebhookError extends Error {
  status: number;
  workflow: string;

  constructor(workflow: string, status: number, message: string) {
    super(`[${workflow} HTTP ${status}] ${message}`);
    this.name = 'N8nWebhookError';
    this.status = status;
    this.workflow = workflow;
  }
}

export interface N8nAgentResultBody {
  summary?: string;
  facts?: string[];
  verified_facts?: string[];
  assumptions?: string[];
  recommendations?: string[];
  requires_approval?: boolean;
  proposed_action?: {
    action_type: string;
    summary: string;
    estimated_impact: number;
    requires_approval: boolean;
  } | null;
}

export interface N8nAgentResponse extends N8nAgentResultBody {
  status?: 'COMPLETED' | 'FAILED' | 'AWAITING_APPROVAL';
  approval_id?: string;
  run_id?: string;
  result?: N8nAgentResultBody;
}

export interface N8nDocExtractResponse {
  status?: string;
  extraction_job_id?: string;
  document_id?: string;
  confidence_score?: number;
  validation_exceptions?: string[];
  extracted_payload?: Record<string, unknown>;
}

export interface N8nExecuteAgentResponse {
  status?: string;
  message?: string;
  resulting_entity_no?: string;
}

export interface N8nDemoLeadResponse {
  status?: string;
  message?: string;
  lead_id?: string;
}

const TRANSIENT_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [500, 1500, 3000];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function logWebhookException(workflow: string, status: number, message: string, tenantId?: string): Promise<void> {
  if (!supabase) return;
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user?.id;
    if (!userId) return;
    await supabase.from('audit_events').insert({
      tenant_id: tenantId || DEMO_TENANT_ID,
      actor_type: 'USER',
      actor_id: userId,
      action: 'N8N_WEBHOOK_ERROR',
      entity_type: 'N8N_WORKFLOW',
      after_state: {
        workflow,
        status,
        message: message.slice(0, 240),
        user_email: data.session?.user?.email || null,
      },
    });
  } catch {
    // Best-effort error logging; never mask the original webhook error
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (!supabase) {
    throw new N8nWebhookError('AUTH', 401, 'Supabase client is not configured.');
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    throw new N8nWebhookError('AUTH', 401, error.message);
  }
  const token = data.session?.access_token;
  if (!token) {
    throw new N8nWebhookError(
      'AUTH',
      401,
      'No active Supabase session. Please sign in with a valid Supabase Auth account before calling n8n workflows.'
    );
  }
  return {
    Authorization: `Bearer ${token}`,
    apikey: ENV.supabaseAnonKey,
  };
}

async function postWebhook<T>(params: {
  workflow: string;
  url: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  authenticated: boolean;
}): Promise<T> {
  const { workflow, url, body, timeoutMs, authenticated } = params;
  if (!url) {
    throw new N8nWebhookError(workflow, 400, `Webhook URL is not configured for ${workflow}.`);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(authenticated ? await getAuthHeaders() : {}),
  };

  let lastError: N8nWebhookError | null = null;
  const maxAttempts = RETRY_DELAYS_MS.length + 1; // initial attempt + 3x backoff retries

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawText = await resp.text();
      let parsed: Record<string, unknown> | null = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      if (!resp.ok) {
        const msg =
          (parsed && (String(parsed.error || parsed.message || '') || JSON.stringify(parsed))) ||
          rawText ||
          resp.statusText ||
          'Request failed';
        const err = new N8nWebhookError(workflow, resp.status, msg);
        if (TRANSIENT_STATUS_CODES.has(resp.status) && attempt < RETRY_DELAYS_MS.length) {
          lastError = err;
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        throw err;
      }

      return (parsed || {}) as T;
    } catch (err) {
      if (err instanceof N8nWebhookError) {
        lastError = err;
        if (!TRANSIENT_STATUS_CODES.has(err.status) || attempt >= RETRY_DELAYS_MS.length) {
          break;
        }
      } else if ((err as Error).name === 'AbortError') {
        lastError = new N8nWebhookError(workflow, 408, `Request timed out after ${Math.round(timeoutMs / 1000)}s.`);
        if (attempt >= RETRY_DELAYS_MS.length) break;
      } else {
        lastError = new N8nWebhookError(workflow, 502, (err as Error).message || 'Network failure contacting n8n.');
        if (attempt >= RETRY_DELAYS_MS.length) break;
      }
      await sleep(RETRY_DELAYS_MS[attempt]);
    } finally {
      clearTimeout(timer);
    }
  }

  const finalErr = lastError || new N8nWebhookError(workflow, 502, 'Unknown webhook failure');
  await logWebhookException(workflow, finalErr.status, finalErr.message, body.tenant_id as string | undefined);
  throw finalErr;
}

export const n8nWebhookClient = {
  /** WF02 — Ask Business OS AI Agent (45s timeout, 3x retry on transient errors, authenticated) */
  callAgentWorkflow(payload: {
    tenant_id: string;
    agent_code: AgentCode;
    prompt: string;
  }): Promise<N8nAgentResponse> {
    return postWebhook<N8nAgentResponse>({
      workflow: 'WF02',
      url: ENV.n8n.agentWebhookUrl,
      body: payload,
      timeoutMs: 45_000,
      authenticated: true,
    });
  },

  /** WF03 — Document AI Extraction & 3-Way Match (60s timeout, 3x retry on transient errors, authenticated) */
  callDocExtractWorkflow(payload: {
    tenant_id: string;
    document_id: string;
  }): Promise<N8nDocExtractResponse> {
    return postWebhook<N8nDocExtractResponse>({
      workflow: 'WF03',
      url: ENV.n8n.docExtractWebhookUrl,
      body: payload,
      timeoutMs: 60_000,
      authenticated: true,
    });
  },

  /** WF05 — Execute Approved AI Proposal (15s timeout, 3x retry on transient errors, authenticated) */
  callExecuteApprovedAgentWorkflow(payload: {
    tenant_id: string;
    approval_id: string;
  }): Promise<N8nExecuteAgentResponse> {
    return postWebhook<N8nExecuteAgentResponse>({
      workflow: 'WF05',
      url: ENV.n8n.executeAgentWebhookUrl,
      body: payload,
      timeoutMs: 15_000,
      authenticated: true,
    });
  },

  /** WF06 — Public Website Demo Lead Capture (15s timeout, 3x retry on transient errors, unauthenticated) */
  callDemoLeadWorkflow(payload: {
    company_name: string;
    contact_name: string;
    email: string;
    phone: string;
    industry?: string;
    notes?: string;
  }): Promise<N8nDemoLeadResponse> {
    const prodUrl = ENV.n8n.demoWebhookUrl;
    const body = {
      company_name: payload.company_name,
      contact_name: payload.contact_name,
      email: payload.email,
      phone: payload.phone,
      industry: payload.industry || 'Trading & Distribution',
      notes: payload.notes || '',
      companyName: payload.company_name,
      contactName: payload.contact_name,
      source: 'WEBSITE_DEMO',
      tenant_id: DEMO_TENANT_ID,
    };
    // Production URL (/webhook/WF06) is the Active workflow. Test URL only works after Listen/Execute.
    return postWebhook<N8nDemoLeadResponse>({
      workflow: 'WF06',
      url: prodUrl,
      body,
      timeoutMs: 20_000,
      authenticated: false,
    });
  },
};
