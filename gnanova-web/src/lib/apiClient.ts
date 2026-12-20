import { supabase } from './supabase';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL?.trim() || 'http://localhost:8000').replace(/\/$/, '');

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

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { tenantId?: string } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Correlation-ID', crypto.randomUUID());

  if (options.tenantId) {
    headers.set('X-Tenant-ID', options.tenantId);
  }

  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const resp = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const message = json?.error?.message || `API request failed (${resp.status})`;
    throw new Error(message);
  }
  return json as T;
}

export async function fetchBackendHealth(): Promise<BackendHealth | null> {
  try {
    return await apiRequest<BackendHealth>('/api/v1/health');
  } catch {
    return null;
  }
}
