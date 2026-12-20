import { Session, User } from '@supabase/supabase-js';
import { DEMO_TENANT_ID } from '@/data/seedData';
import { DEMO_USERS } from '@/lib/rbac';
import { isLiveBackendConfigured, supabase } from '@/lib/supabase';
import { RoleCode, UserProfile } from '@/types/domain';

export interface AuthSessionResult {
  user: UserProfile;
  session: Session | null;
  tenantId: string;
  requiresEmailConfirmation?: boolean;
}

function buildUserProfileFromAuth(authUser: User, role: RoleCode = 'OWNER_ADMIN'): UserProfile {
  const email = authUser.email || DEMO_USERS[role].email;
  const metaName =
    (authUser.user_metadata?.full_name as string | undefined) ||
    (authUser.user_metadata?.name as string | undefined) ||
    email.split('@')[0];
  const parts = metaName.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : metaName.slice(0, 2).toUpperCase();

  return {
    id: authUser.id,
    email,
    full_name: metaName,
    role,
    department: DEMO_USERS[role].department,
    branch_id: DEMO_USERS[role].branch_id,
    avatar_initials: initials || DEMO_USERS[role].avatar_initials,
  };
}

/** purchase_requisitions.created_by references public.users(id), not auth alone */
export async function ensurePublicUserRecord(profile: Pick<UserProfile, 'id' | 'email' | 'full_name'>): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('users').upsert(
    {
      id: profile.id,
      email: profile.email,
      full_name: profile.full_name,
      is_active: true,
    },
    { onConflict: 'id' }
  );
  if (error) console.warn('[auth] ensurePublicUserRecord:', error.message);
}

async function resolveActiveTenantAndRole(
  authUserId: string,
  fallbackRole: RoleCode = 'OWNER_ADMIN'
): Promise<{ tenantId: string; role: RoleCode }> {
  if (!supabase) return { tenantId: DEMO_TENANT_ID, role: fallbackRole };

  // Check existing memberships first
  const { data: memberships } = await supabase
    .from('memberships')
    .select('tenant_id, role_id, is_active')
    .eq('user_id', authUserId)
    .order('created_at', { ascending: false });

  const activeMembership = (memberships || []).find((m) => m.is_active !== false);
  if (activeMembership?.tenant_id) {
    return {
      tenantId: String(activeMembership.tenant_id),
      role: fallbackRole,
    };
  }

  // Link newly signed-in user to the Aster Trading Demo tenant via RPC
  const { error: joinErr } = await supabase.rpc('rpc_join_demo_tenant');
  if (joinErr) {
    console.warn('rpc_join_demo_tenant note:', joinErr.message);
  }
  return { tenantId: DEMO_TENANT_ID, role: fallbackRole };
}

export const authService = {
  async getCurrentSession(): Promise<AuthSessionResult | null> {
    if (!isLiveBackendConfigured || !supabase) return null;

    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user) return null;

    const { tenantId, role } = await resolveActiveTenantAndRole(data.session.user.id);
    const user = buildUserProfileFromAuth(data.session.user, role);
    await ensurePublicUserRecord(user);
    return {
      user,
      session: data.session,
      tenantId,
    };
  },

  async signInWithPassword(email: string, password: string, preferredRole: RoleCode = 'OWNER_ADMIN'): Promise<AuthSessionResult> {
    if (!isLiveBackendConfigured || !supabase) {
      return {
        user: DEMO_USERS[preferredRole],
        session: null,
        tenantId: DEMO_TENANT_ID,
      };
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      throw new Error('Please enter both email and password.');
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data.session || !data.user) {
      throw new Error(error?.message || 'Sign-in failed. Check your Supabase Auth credentials.');
    }

    const { tenantId, role } = await resolveActiveTenantAndRole(data.user.id, preferredRole);
    const user = buildUserProfileFromAuth(data.user, preferredRole || role);
    await ensurePublicUserRecord(user);
    return {
      user,
      session: data.session,
      tenantId,
    };
  },

  async signUpWithPassword(
    email: string,
    password: string,
    fullName?: string,
    preferredRole: RoleCode = 'OWNER_ADMIN'
  ): Promise<AuthSessionResult> {
    if (!isLiveBackendConfigured || !supabase) {
      return {
        user: { ...DEMO_USERS[preferredRole], email, full_name: fullName || DEMO_USERS[preferredRole].full_name },
        session: null,
        tenantId: DEMO_TENANT_ID,
      };
    }

    const cleanEmail = email.trim();
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          full_name: fullName || cleanEmail.split('@')[0],
        },
      },
    });

    if (error) {
      throw new Error(error.message);
    }

    if (!data.session || !data.user) {
      return {
        user: DEMO_USERS[preferredRole],
        session: null,
        tenantId: DEMO_TENANT_ID,
        requiresEmailConfirmation: true,
      };
    }

    const { tenantId, role } = await resolveActiveTenantAndRole(data.user.id, preferredRole);
    const user = buildUserProfileFromAuth(data.user, preferredRole || role);
    await ensurePublicUserRecord(user);
    return {
      user,
      session: data.session,
      tenantId,
    };
  },

  async signInAsDemoPersona(
    role: RoleCode,
    emailInput?: string,
    passwordInput?: string
  ): Promise<AuthSessionResult> {
    if (!isLiveBackendConfigured || !supabase) {
      return {
        user: DEMO_USERS[role],
        session: null,
        tenantId: DEMO_TENANT_ID,
      };
    }

    // If a valid Supabase session is already active, preserve its JWT and link demo tenant
    const { data: existing } = await supabase.auth.getSession();
    if (existing.session?.user && (!emailInput || emailInput.trim() === existing.session.user.email || emailInput.trim() === DEMO_USERS[role].email)) {
      const { tenantId } = await resolveActiveTenantAndRole(existing.session.user.id, role);
      const user = { ...buildUserProfileFromAuth(existing.session.user, role), role };
      await ensurePublicUserRecord(user);
      return {
        user,
        session: existing.session,
        tenantId,
      };
    }

    const candidateEmail = (emailInput || DEMO_USERS[role].email).trim();
    const candidatePassword = passwordInput && passwordInput !== '••••••••••••' ? passwordInput : 'GnanovaDemo#2026!';

    const signInRes = await supabase.auth.signInWithPassword({
      email: candidateEmail,
      password: candidatePassword,
    });

    if (!signInRes.error && signInRes.data.session && signInRes.data.user) {
      const { tenantId } = await resolveActiveTenantAndRole(signInRes.data.user.id, role);
      const user = buildUserProfileFromAuth(signInRes.data.user, role);
      await ensurePublicUserRecord(user);
      return {
        user,
        session: signInRes.data.session,
        tenantId,
      };
    }

    // Auto-register demo persona if not yet created in Supabase Auth
    const signUpRes = await supabase.auth.signUp({
      email: candidateEmail,
      password: candidatePassword,
      options: {
        data: { full_name: DEMO_USERS[role].full_name, demo_role: role },
      },
    });

    if (signUpRes.error) {
      throw new Error(
        `Supabase Auth required (${signInRes.error?.message || signUpRes.error.message}). Enter a confirmed Supabase user email & password to sign in.`
      );
    }

    if (!signUpRes.data.session || !signUpRes.data.user) {
      throw new Error(
        `Account ${candidateEmail} requires email confirmation in Supabase Auth before receiving a live JWT. Sign in with a confirmed email & password or enable email autoconfirm.`
      );
    }

    const { tenantId } = await resolveActiveTenantAndRole(signUpRes.data.user.id, role);
    return {
      user: buildUserProfileFromAuth(signUpRes.data.user, role),
      session: signUpRes.data.session,
      tenantId,
    };
  },

  async joinDemoTenant(): Promise<void> {
    if (!isLiveBackendConfigured || !supabase) return;
    const { error } = await supabase.rpc('rpc_join_demo_tenant');
    if (error) throw new Error(error.message);
  },

  async signOut(): Promise<void> {
    if (!isLiveBackendConfigured || !supabase) return;
    await supabase.auth.signOut();
  },
};
