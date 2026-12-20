import { useState } from 'react';
import { CheckCircle2, Cloud, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspace } from '@/hooks/useWorkspace';
import { API_BASE_URL } from '@/lib/apiClient';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export function AuthModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, backendHealth, refreshHealth, signIn, signUp, signOut } = useAuth();
  const { pushToast } = useWorkspace();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = mode === 'signin' ? await signIn(email, password) : await signUp(email, password, fullName);
      if (res.error) {
        setErrorMsg(res.error);
      } else {
        pushToast(
          mode === 'signin' ? 'Signed in to Supabase' : 'Account created',
          mode === 'signin' ? `Authenticated as ${email}` : 'Check your email if confirmation is enabled.',
          'success',
        );
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const apiOnline = Boolean(backendHealth?.status === 'ok');
  const authReachable = Boolean(backendHealth?.supabase.auth.reachable);
  const schemaReady = Boolean(backendHealth?.supabase.schema.ready);

  return (
    <Dialog open={open} onClose={onClose} title="Supabase Auth & Backend Status">
      <div className="space-y-4">
        {/* Live Stack Status */}
        <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 space-y-2 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink-primary flex items-center gap-1.5">
              <Cloud className="h-3.5 w-3.5 text-brand-accent" /> Live Stack Health
            </span>
            <button
              type="button"
              onClick={() => refreshHealth()}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-accent hover:underline"
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1.5 text-[11.5px]">
            <div className="flex items-center justify-between">
              <span className="text-ink-muted">FastAPI Backend ({API_BASE_URL})</span>
              <span className={apiOnline ? 'font-medium text-emerald-600' : 'font-medium text-amber-600'}>
                {apiOnline ? 'Online' : 'Offline'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-muted">Supabase Auth</span>
              <span className={authReachable ? 'font-medium text-emerald-600' : 'font-medium text-amber-600'}>
                {authReachable ? 'Connected' : 'Unreachable'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-muted">Database Schema (111 tables)</span>
              <span className={schemaReady ? 'font-medium text-emerald-600' : 'font-medium text-amber-600'}>
                {schemaReady ? 'Ready' : 'Pending SQL Migration'}
              </span>
            </div>
          </div>
          {apiOnline && !schemaReady && (
            <div className="mt-1 flex items-start gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2 text-[11px] text-[var(--status-warning-text)]">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Run <code>database/SUPABASE_SCHEMA.sql</code>, <code>DATABASE_INDEXES.sql</code>, and{' '}
                <code>RLS_POLICIES.sql</code> in Supabase SQL Editor to activate live multi-tenant tables.
              </span>
            </div>
          )}
        </div>

        {/* Auth Panel */}
        {user ? (
          <div className="space-y-3 rounded-lg border border-border-subtle p-3.5">
            <div className="flex items-center gap-2 text-emerald-600 text-[12.5px] font-medium">
              <CheckCircle2 className="h-4 w-4" />
              Signed in via Supabase Auth
            </div>
            <div className="text-[12px] text-ink-secondary">
              <div><span className="text-ink-muted">Email:</span> {user.email}</div>
              <div className="font-mono text-[11px] text-ink-muted truncate mt-0.5">UID: {user.id}</div>
            </div>
            <Button
              variant="secondary"
              className="w-full"
              onClick={async () => {
                await signOut();
                pushToast('Signed out', 'Signed out of Supabase.', 'info');
                onClose();
              }}
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex rounded-md border border-border-subtle bg-surface-subtle p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() => { setMode('signin'); setErrorMsg(null); }}
                className={`flex-1 rounded py-1.5 font-medium transition-colors ${mode === 'signin' ? 'bg-surface text-ink-primary shadow-sm' : 'text-ink-muted'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setErrorMsg(null); }}
                className={`flex-1 rounded py-1.5 font-medium transition-colors ${mode === 'signup' ? 'bg-surface text-ink-primary shadow-sm' : 'text-ink-muted'}`}
              >
                Create Account
              </button>
            </div>

            {mode === 'signup' && (
              <div className="space-y-1">
                <label htmlFor="auth-fullname" className="text-[11.5px] font-medium text-ink-secondary">Full Name</label>
                <Input
                  id="auth-fullname"
                  name="fullName"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aarav Sharma"
                />
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="auth-email" className="text-[11.5px] font-medium text-ink-secondary">Work Email</label>
              <Input
                id="auth-email"
                name="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-password" className="text-[11.5px] font-medium text-ink-secondary">Password</label>
              <Input
                id="auth-password"
                name="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>

            {errorMsg && (
              <div className="rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--status-error-text)]">
                {errorMsg}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Please wait...' : mode === 'signin' ? 'Sign In with Supabase' : 'Sign Up with Supabase'}
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}
