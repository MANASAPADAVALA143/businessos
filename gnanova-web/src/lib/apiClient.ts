import { supabase } from './supabase';

const rawBase = import.meta.env.VITE_API_BASE_URL;
export const API_BASE_URL = (rawBase !== undefined ? rawBase.trim() : 'http://localhost:8000').replace(/\/$/, '');

export class ApiError extends Error {
  status: number;
  code: string;
  correlationId?: string;

  constructor(message: string, status: number, code = 'API_ERROR', correlationId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.correlationId = correlationId;
  }
}

export interface BackendHealth {
  status: string;
  service: string;
  environment: string;
  supabase: {
    url: string;
    configured: boolean;
    service_role_configured: boolean;
    auth: { reachable: boolean; auth_status?: number; reason?: string };
    schema: { ready: boolean; status?: number; note?: string };
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError' && !externalSignal?.aborted) {
      throw new ApiError('Request timed out. Please check your connection and try again.', 504, 'REQUEST_TIMEOUT');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { tenantId?: string; timeoutMs?: number } = {},
): Promise<T> {
  const { tenantId, timeoutMs = 20_000, ...fetchOptions } = options;
  const corrId = crypto.randomUUID();

  const buildHeaders = async (forceRefresh = false): Promise<Headers> => {
    const headers = new Headers(fetchOptions.headers);
    if (!headers.has('Content-Type') && fetchOptions.body) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('X-Correlation-ID', corrId);
    if (tenantId) {
      headers.set('X-Tenant-ID', tenantId);
    }
    if (supabase) {
      if (forceRefresh) {
        const { data } = await supabase.auth.refreshSession();
        if (data.session?.access_token) {
          headers.set('Authorization', `Bearer ${data.session.access_token}`);
        }
      } else {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token) {
          headers.set('Authorization', `Bearer ${data.session.access_token}`);
        }
      }
    }
    return headers;
  };

  let resp = await fetchWithTimeout(`${API_BASE_URL}${path}`, { ...fetchOptions, headers: await buildHeaders(false) }, timeoutMs);
  if (resp.status === 401 && supabase) {
    const refreshed = await buildHeaders(true);
    if (refreshed.has('Authorization')) {
      resp = await fetchWithTimeout(`${API_BASE_URL}${path}`, { ...fetchOptions, headers: refreshed }, timeoutMs);
    }
  }

  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const code = json?.error?.code || 'API_ERROR';
    const message = json?.error?.message || `API request failed (${resp.status})`;
    const respCorr = json?.error?.correlation_id || resp.headers.get('X-Correlation-ID') || corrId;
    throw new ApiError(message, resp.status, code, respCorr);
  }
  return json as T;
}

export async function fetchBackendHealth(): Promise<BackendHealth | null> {
  try {
    return await apiRequest<BackendHealth>('/api/v1/health', { timeoutMs: 8_000 });
  } catch {
    return null;
  }
}
