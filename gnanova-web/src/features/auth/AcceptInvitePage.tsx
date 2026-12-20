import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Layers, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { apiRequest } from '@/lib/apiClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user, signIn, signUp, signOut, refreshMemberships, setActiveTenantId } = useAuth();
  const token = params.get('token') ?? '';

  const [mode, setMode] = useState<'signin' | 'signup'>('signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = mode === 'signin' ? await signIn(email, password) : await signUp(email, password, fullName);
      if (res.error) setErrorMsg(res.error);
    } finally {
      setLoading(false);
    }
  };

  const handleAccept = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ accepted: boolean; tenant_id: string }>('/api/v1/team/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      await refreshMemberships();
      setActiveTenantId(res.tenant_id);
      setAccepted(true);
      setTimeout(() => navigate('/'), 900);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not accept invitation.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-md rounded-xl border border-border-subtle bg-surface p-7 shadow-[var(--shadow-lg)]">
        <div className="mb-5 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-600 text-white">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[14px] font-semibold text-ink-primary">Join Gnanova Workspace</div>
            <div className="text-[11px] text-ink-muted">Secure one-time team invitation</div>
          </div>
        </div>

        {!token ? (
          <div className="text-[12.5px] text-ink-muted">Missing invitation token. Please open the full link shared by your workspace owner.</div>
        ) : accepted ? (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-500" />
            <div className="text-[14px] font-semibold text-ink-primary">Welcome aboard!</div>
            <div className="text-[12px] text-ink-muted">Redirecting to your workspace...</div>
          </div>
        ) : !user ? (
          <form onSubmit={handleAuth} className="space-y-3">
            <p className="text-[12.5px] text-ink-secondary">Sign in or create an account with the invited email address to join the workspace.</p>
            <div className="flex rounded-md border border-border-subtle bg-surface-subtle p-0.5 text-[12px]">
              <button type="button" onClick={() => setMode('signup')} className={`flex-1 rounded py-1 font-medium ${mode === 'signup' ? 'bg-surface shadow-sm' : 'text-ink-muted'}`}>Sign Up</button>
              <button type="button" onClick={() => setMode('signin')} className={`flex-1 rounded py-1 font-medium ${mode === 'signin' ? 'bg-surface shadow-sm' : 'text-ink-muted'}`}>Sign In</button>
            </div>
            {mode === 'signup' && (
              <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full name" />
            )}
            <Input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Invited email address" />
            <Input required type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
            {errorMsg && <div className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--status-error-text)]">{errorMsg}</div>}
            <Button type="submit" className="w-full" disabled={loading}>{loading ? 'Please wait...' : mode === 'signup' ? 'Create Account' : 'Sign In'}</Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-3 text-[12px]">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
                <span className="truncate">Signed in as <strong>{user.email}</strong></span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={async () => {
                  setErrorMsg(null);
                  setLoading(true);
                  try {
                    await signOut();
                  } finally {
                    setLoading(false);
                  }
                }}
                disabled={loading}
              >
                <LogOut className="h-3.5 w-3.5" /> Switch Account
              </Button>
            </div>
            {errorMsg && <div className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--status-error-text)]">{errorMsg}</div>}
            <Button className="w-full" onClick={handleAccept} disabled={loading}>
              {loading ? 'Joining workspace...' : 'Accept Invitation & Join'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
