import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { apiRequest, fetchBackendHealth, type BackendHealth } from '@/lib/apiClient';
import { queryClient } from '@/lib/queryClient';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export interface TenantMembership {
  id: string;
  tenant_id: string;
  is_owner: boolean;
  all_branches: boolean;
  status: string;
  tenants?: {
    id: string;
    slug: string;
    display_name: string;
    legal_name?: string;
    base_currency?: string;
    industry_pack?: string;
    timezone?: string;
  } | null;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  isConfigured: boolean;
  isLoading: boolean;
  memberships: TenantMembership[];
  activeTenantId: string | null;
  activeMembership: TenantMembership | null;
  setActiveTenantId: (tenantId: string) => void;
  membershipsLoading: boolean;
  membershipsError: string | null;
  permissions: string[];
  roleCodes: string[];
  roleNames: string[];
  permissionsReady: boolean;
  isOwner: boolean;
  hasPermission: (key: string) => boolean;
  backendHealth: BackendHealth | null;
  refreshHealth: () => Promise<void>;
  refreshMemberships: () => Promise<void>;
  createTenant: (displayName: string, baseCurrency?: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [memberships, setMemberships] = useState<TenantMembership[]>([]);
  const [membershipsLoading, setMembershipsLoading] = useState<boolean>(false);
  const [membershipsError, setMembershipsError] = useState<string | null>(null);
  const [activeTenantId, setActiveTenantIdState] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem('gnanova-active-tenant');
    } catch {
      return null;
    }
  });
  const [backendHealth, setBackendHealth] = useState<BackendHealth | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [roleCodes, setRoleCodes] = useState<string[]>([]);
  const [roleNames, setRoleNames] = useState<string[]>([]);
  const [permissionsReady, setPermissionsReady] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const activeUserIdRef = useRef<string | null>(null);

  const setActiveTenantId = useCallback((tenantId: string) => {
    setActiveTenantIdState(tenantId);
    try {
      window.localStorage.setItem('gnanova-active-tenant', tenantId);
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    const h = await fetchBackendHealth();
    setBackendHealth(h);
  }, []);

  const refreshMemberships = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    if (!data.session?.access_token) {
      setMemberships([]);
      return;
    }
    setMembershipsLoading(true);
    try {
      const me = await apiRequest<{ memberships: TenantMembership[] }>('/api/v1/auth/me');
      const list = me.memberships ?? [];
      setMembershipsError(null);
      setMemberships(list);
      if (list.length > 0) {
        const storedValid = list.some((m) => m.tenant_id === activeTenantId);
        if (!storedValid) {
          setActiveTenantId(list[0].tenant_id);
        }
      } else {
        setActiveTenantIdState(null);
      }
    } catch (err) {
      setMemberships([]);
      setMembershipsError(err instanceof Error ? err.message : 'Unable to load workspace memberships.');
    } finally {
      setMembershipsLoading(false);
    }
  }, [activeTenantId, setActiveTenantId]);

  useEffect(() => {
    refreshHealth();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setUser(data.session?.user ?? null);
      setIsLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user?.id ?? null;
      if (activeUserIdRef.current !== nextUserId) {
        queryClient.clear();
        activeUserIdRef.current = nextUserId;
      }
      setSession(nextSession);
      setUser((prev) => {
        const nextUser = nextSession?.user ?? null;
        if (prev?.id && nextUser?.id && prev.id === nextUser.id) {
          return prev;
        }
        return nextUser;
      });
      if (!nextSession) {
        setMemberships([]);
        setActiveTenantIdState(null);
        setPermissions([]);
        setPermissionsReady(false);
        setIsOwner(false);
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [refreshHealth]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (userId) {
      refreshMemberships();
    }
  }, [userId, refreshMemberships]);

  useEffect(() => {
    if (!userId || !activeTenantId) {
      setPermissions([]);
      setRoleCodes([]);
      setRoleNames([]);
      setIsOwner(false);
      setPermissionsReady(false);
      return;
    }
    let cancelled = false;
    setPermissionsReady(false);
    apiRequest<{ permissions: string[]; is_owner: boolean; role_codes?: string[]; role_names?: string[] }>(
      '/api/v1/auth/context',
      { tenantId: activeTenantId },
    )
      .then((ctx) => {
        if (cancelled) return;
        setPermissions(ctx.permissions ?? []);
        setRoleCodes(ctx.role_codes ?? []);
        setRoleNames(ctx.role_names ?? []);
        setIsOwner(Boolean(ctx.is_owner));
      })
      .catch(() => {
        if (cancelled) return;
        setPermissions([]);
        setRoleCodes([]);
        setRoleNames([]);
        setIsOwner(false);
      })
      .finally(() => {
        if (!cancelled) setPermissionsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, activeTenantId]);

  const createTenant = useCallback(
    async (displayName: string, baseCurrency = 'INR') => {
      const res = await apiRequest<{ tenant: { id: string } }>('/api/v1/auth/onboarding/tenant', {
        method: 'POST',
        body: JSON.stringify({ display_name: displayName, base_currency: baseCurrency }),
      });
      await refreshMemberships();
      setActiveTenantId(res.tenant.id);
    },
    [refreshMemberships, setActiveTenantId],
  );

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }, []);

  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    return { error: error?.message ?? null };
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    queryClient.clear();
    setMemberships([]);
    setActiveTenantIdState(null);
    setPermissions([]);
    setRoleCodes([]);
    setRoleNames([]);
    setPermissionsReady(false);
    setIsOwner(false);
    try {
      window.localStorage.removeItem('gnanova-active-tenant');
    } catch {
      // ignore
    }
  }, []);

  const activeMembership = memberships.find((m) => m.tenant_id === activeTenantId) ?? memberships[0] ?? null;
  const owner = Boolean(isOwner || activeMembership?.is_owner);
  const hasPermission = (key: string) => owner || permissions.includes(key);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        isConfigured: isSupabaseConfigured,
        isLoading,
        memberships,
        activeTenantId: activeMembership?.tenant_id ?? null,
        activeMembership,
        setActiveTenantId,
        membershipsLoading,
        membershipsError,
        permissions,
        roleCodes,
        roleNames,
        permissionsReady,
        isOwner: owner,
        hasPermission,
        backendHealth,
        refreshHealth,
        refreshMemberships,
        createTenant,
        signIn,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
