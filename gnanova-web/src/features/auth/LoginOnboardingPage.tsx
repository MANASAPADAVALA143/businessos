import { useState } from 'react';
import {
  ArrowRight,
  Bot,
  Boxes,
  Building2,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Layers,
  Lock,
  LogOut,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DEMO_ROLE_ACCOUNTS } from '@/features/auth/demoRoles';

const CAPABILITIES = [
  { icon: TrendingUp, title: 'Order-to-Cash', desc: 'Leads, quotes, orders, dispatch, invoices & AR' },
  { icon: Boxes, title: 'Weighted Avg Inventory', desc: 'Immutable stock ledger with reservation locks' },
  { icon: Database, title: 'Double-Entry Finance', desc: 'Balanced journals, reversals & open-item aging' },
  { icon: Users, title: 'Multi-User HR & Teams', desc: 'Hashed invites, RBAC & isolated compensation' },
];

export function LoginOnboardingPage() {
  const { user, signIn, signUp, signOut, createTenant, backendHealth } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [submitting, setSubmitting] = useState(false);
  const [demoLoadingEmail, setDemoLoadingEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const demoEmail = import.meta.env.VITE_DEMO_EMAIL?.trim() || '';
  const demoPassword = import.meta.env.VITE_DEMO_PASSWORD || '';
  const demoEnabled = Boolean(demoEmail && demoPassword);
  const demoBusy = Boolean(demoLoadingEmail);

  const handleDemoLogin = async (email: string, label: string) => {
    if (!demoEnabled) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setMode('signin');
    setEmail(email);
    setPassword('');
    setDemoLoadingEmail(email);
    try {
      const res = await signIn(email, demoPassword);
      if (res.error) {
        setErrorMsg(
          `${label} demo (${email}) could not sign in: ${res.error}. Run gnanova-api/scripts/seed_demo_role_users.py, then try again.`,
        );
      }
    } finally {
      setDemoLoadingEmail(null);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const res = mode === 'signin' ? await signIn(email, password) : await signUp(email, password, fullName);
      if (res.error) {
        setErrorMsg(res.error);
      } else if (mode === 'signup') {
        setInfoMsg('Account created. If email confirmation is enabled in Supabase, confirm your email then sign in.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await createTenant(companyName.trim(), currency);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  const apiOk = backendHealth?.status === 'ok';
  const authOk = backendHealth?.supabase.auth.reachable;
  const dbOk = backendHealth?.supabase.schema.ready;

  return (
    <div className="min-h-screen w-full bg-[#070D19] text-slate-100 flex flex-col">
      {/* Subtle Top Brand Header */}
      <header className="relative z-10 flex h-16 items-center justify-between border-b border-white/[0.08] px-6 lg:px-12 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-teal-500 text-white shadow-md">
            <Layers className="h-4.5 w-4.5" />
          </div>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-tight text-white">Gnanova</div>
            <div className="text-[10px] font-medium uppercase tracking-[0.16em] text-[#D4AF6A]">
              Agentic Business OS
            </div>
          </div>
        </div>
        <div className="hidden items-center gap-2 text-[11.5px] text-slate-300 sm:flex">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1">
            <span className={`h-1.5 w-1.5 rounded-full ${apiOk ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            API {apiOk ? 'Online' : 'Starting'}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1">
            <span className={`h-1.5 w-1.5 rounded-full ${authOk ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            Auth {authOk ? 'Connected' : 'Checking'}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1">
            <span className={`h-1.5 w-1.5 rounded-full ${dbOk ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            Postgres RLS {dbOk ? 'Ready' : 'Pending'}
          </span>
        </div>
      </header>

      {/* Main Centered Split Hero + Auth Stage */}
      <div className="relative flex flex-1 items-start overflow-y-auto lg:items-center">
        {/* Subtle architectural grid & ambient glow */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage: 'radial-gradient(#ffffff 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="pointer-events-none absolute top-1/4 left-[18%] h-[420px] w-[420px] rounded-full bg-blue-600/18 blur-[120px]" />
        <div className="pointer-events-none absolute bottom-[10%] right-[16%] h-[380px] w-[380px] rounded-full bg-teal-500/14 blur-[120px]" />
        <div className="pointer-events-none absolute top-[18%] right-[28%] h-[220px] w-[220px] rounded-full bg-[#D4AF6A]/10 blur-[100px]" />

        <div className="relative mx-auto grid w-full max-w-[1240px] grid-cols-1 items-center gap-10 px-6 py-10 lg:grid-cols-[1.15fr_460px] lg:gap-16 lg:px-10">
        {/* Left Product Showcase */}
        <div className="flex flex-col justify-center">
          <div className="max-w-[580px] space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF6A]/35 bg-[#D4AF6A]/10 px-3 py-1 text-[11.5px] font-medium text-[#E5C98E]">
              <ShieldCheck className="h-3.5 w-3.5" /> Multi-Tenant SaaS · Trading &amp; Distribution
            </div>

            <h1 className="text-[32px] sm:text-[42px] font-semibold tracking-[-0.03em] leading-[1.1] text-white">
              Run your entire business on one{' '}
              <span className="bg-gradient-to-r from-blue-400 via-teal-300 to-[#E5C98E] bg-clip-text text-transparent">
                governed AI OS
              </span>
            </h1>

            <p className="text-[15px] leading-relaxed text-slate-300/90 max-w-lg">
              Sales, procurement, inventory, double-entry finance, HR, and approvals in one workspace — with human-in-the-loop AI assistants that never bypass permissions.
            </p>

            {/* Capability Grid */}
            <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
              {CAPABILITIES.map(({ icon: Icon, title, desc }) => (
                <div
                  key={title}
                  className="group rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5 transition-colors hover:border-white/[0.16] hover:bg-white/[0.05]"
                >
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-500/15 text-blue-300">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-[13px] font-semibold text-white">{title}</span>
                  </div>
                  <p className="text-[12px] leading-snug text-slate-400">{desc}</p>
                </div>
              ))}
            </div>

            {/* Trust Architecture Bar */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 text-[11.5px] text-slate-300">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <Lock className="h-3.5 w-3.5 text-teal-400" /> 111 RLS-isolated tables
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <Bot className="h-3.5 w-3.5 text-[#D4AF6A]" /> L0–L2 typed AI tools (zero SQL)
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-400" /> Maker-Checker &amp; audit trail
              </span>
            </div>
          </div>
        </div>

        {/* Right Crisp Auth / Onboarding Panel */}
        <div className="flex w-full items-center justify-center">
          <div className="w-full max-w-[460px] rounded-2xl border border-white/10 bg-[#0F172A]/95 p-7 shadow-[0_24px_64px_rgba(0,0,0,0.5)] backdrop-blur-xl">
            {!user ? (
              <>
                <div className="mb-5">
                  <h2 className="text-[20px] font-semibold tracking-tight text-white">
                    {mode === 'signin' ? 'Welcome back' : 'Create your account'}
                  </h2>
                  <p className="mt-1 text-[12.5px] text-slate-400">
                    {mode === 'signin'
                      ? 'Sign in to open your live company workspace.'
                      : 'Start a clean, isolated company database in seconds.'}
                  </p>
                </div>

                {/* Segmented Mode Control (subtle active surface so CTA owns focus) */}
                <div className="mb-5 grid grid-cols-2 rounded-lg border border-white/10 bg-[#080E1C] p-1 text-[12.5px]">
                  <button
                    type="button"
                    onClick={() => { setMode('signin'); setErrorMsg(null); setInfoMsg(null); }}
                    className={`h-[34px] rounded-md font-medium transition-all ${mode === 'signin' ? 'border border-white/10 bg-white/10 text-white shadow-sm' : 'border border-transparent text-slate-400 hover:text-slate-200'}`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMode('signup'); setErrorMsg(null); setInfoMsg(null); }}
                    className={`h-[34px] rounded-md font-medium transition-all ${mode === 'signup' ? 'border border-white/10 bg-white/10 text-white shadow-sm' : 'border border-transparent text-slate-400 hover:text-slate-200'}`}
                  >
                    Sign Up
                  </button>
                </div>

                <form onSubmit={handleAuth} className="space-y-4">
                  {mode === 'signup' && (
                    <div className="space-y-1.5">
                      <label htmlFor="login-fullname" className="text-[12px] font-medium text-slate-300">
                        Full Name
                      </label>
                      <Input
                        id="login-fullname"
                        name="fullName"
                        autoComplete="name"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Aarav Sharma"
                        className="h-[40px] border-white/15 bg-[#080E1C] text-white placeholder:text-slate-500 hover:border-white/25 focus:border-blue-500"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="login-email" className="text-[12px] font-medium text-slate-300">
                      Work Email
                    </label>
                    <Input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="h-[40px] border-white/15 bg-[#080E1C] text-white placeholder:text-slate-500 hover:border-white/25 focus:border-blue-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="login-password" className="text-[12px] font-medium text-slate-300">
                      Password
                    </label>
                    <div className="relative">
                      <Input
                        id="login-password"
                        name="password"
                        type={showPwd ? 'text' : 'password'}
                        autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="h-[40px] border-white/15 bg-[#080E1C] pr-10 text-white placeholder:text-slate-500 hover:border-white/25 focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                        aria-label={showPwd ? 'Hide password' : 'Show password'}
                      >
                        {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
                      {errorMsg}
                    </div>
                  )}
                  {infoMsg && (
                    <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-300">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{infoMsg}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    className="mt-1 h-[44px] w-full bg-gradient-to-r from-blue-600 to-blue-500 text-[13.5px] font-semibold text-white shadow-lg shadow-blue-600/20 hover:from-blue-500 hover:to-blue-400"
                    disabled={submitting || demoBusy}
                  >
                    {submitting ? 'Authenticating...' : mode === 'signin' ? 'Sign In to Workspace' : 'Create Account'}
                    <ArrowRight className="h-4 w-4" />
                  </Button>

                  {mode === 'signin' && demoEnabled && (
                    <div className="pt-2">
                      <div className="relative mb-3 flex items-center justify-center">
                        <div className="w-full border-t border-white/10" />
                        <span className="bg-[#0F172A] px-2.5 text-[10.5px] uppercase tracking-wider text-slate-500">
                          or
                        </span>
                        <div className="w-full border-t border-white/10" />
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => void handleDemoLogin(demoEmail, 'Owner')}
                        disabled={submitting || demoBusy}
                        className="h-[40px] w-full border border-[#D4AF6A]/40 bg-[#D4AF6A]/10 text-[12.5px] font-medium text-[#E5C98E] hover:bg-[#D4AF6A]/20"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {demoLoadingEmail === demoEmail ? 'Signing in as Owner...' : 'Owner Demo Login'}
                      </Button>
                      <p className="mt-3 text-center text-[11px] font-medium uppercase tracking-wider text-slate-500">
                        Test by role (8 Blueprint Personas)
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {DEMO_ROLE_ACCOUNTS.map((role, idx) => (
                          <Button
                            key={role.code}
                            type="button"
                            variant="secondary"
                            title={`${role.scope} (${role.email})`}
                            onClick={() => void handleDemoLogin(role.email, role.label)}
                            disabled={submitting || demoBusy}
                            className={`h-auto flex-col items-start gap-0.5 border border-white/10 bg-white/[0.04] px-3 py-2 text-left hover:bg-white/[0.08] ${
                              idx === DEMO_ROLE_ACCOUNTS.length - 1 ? 'col-span-2 items-center text-center' : ''
                            }`}
                          >
                            <span className="text-[12px] font-semibold text-slate-100">
                              {demoLoadingEmail === role.email ? 'Signing in...' : role.label}
                            </span>
                            <span className="text-[10px] font-normal text-slate-400">{role.scope}</span>
                          </Button>
                        ))}
                      </div>
                      <p className="mt-2 text-center text-[11px] text-slate-500">
                        Each button opens Gnanova Demo Traders with that role’s live permissions.
                      </p>
                    </div>
                  )}
                </form>

                <p className="mt-4 text-center text-[11.5px] text-slate-400">
                  Protected by company sign-in and role-based access.
                </p>
              </>
            ) : (
              <>
                <div className="mb-5 flex items-start justify-between gap-2">
                  <div>
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-teal-400">
                      <Building2 className="h-4 w-4" /> Step 2 · Workspace Setup
                    </div>
                    <h2 className="text-[20px] font-semibold tracking-tight text-white">Create your company</h2>
                    <p className="mt-1 text-[12.5px] text-slate-400">
                      Signed in as <strong className="text-slate-200">{user.email}</strong>
                    </p>
                  </div>
                  <button
                    onClick={signOut}
                    title="Sign out"
                    className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>

                <form onSubmit={handleCreateTenant} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="onboard-company" className="text-[12px] font-medium text-slate-300">
                      Company Name
                    </label>
                    <Input
                      id="onboard-company"
                      name="companyName"
                      required
                      minLength={2}
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="e.g. Bharat Industrial Traders Pvt Ltd"
                      className="border-white/15 bg-[#080E1C] text-white placeholder:text-slate-500 hover:border-white/25 focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="onboard-currency" className="text-[12px] font-medium text-slate-300">
                      Base Currency
                    </label>
                    <select
                      id="onboard-currency"
                      name="baseCurrency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="flex h-9 w-full rounded-lg border border-white/15 bg-[#080E1C] px-3 text-[13px] text-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    >
                      <option value="INR">INR — Indian Rupee (₹)</option>
                      <option value="USD">USD — US Dollar ($)</option>
                      <option value="AED">AED — UAE Dirham</option>
                      <option value="EUR">EUR — Euro (€)</option>
                    </select>
                  </div>

                  {errorMsg && (
                    <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
                      {errorMsg}
                    </div>
                  )}

                  <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3 text-[11.5px] leading-relaxed text-slate-400">
                    Provisions HQ branch, Main Warehouse, 10 RBAC roles, UOMs, GST tax codes, Chart of Accounts, open period, leave types, and AI agent policies — <span className="text-slate-200">zero fake data</span>.
                  </div>

                  <Button
                    type="submit"
                    className="h-10 w-full bg-gradient-to-r from-blue-600 to-teal-500 text-white shadow-lg shadow-blue-600/20 hover:opacity-95"
                    disabled={submitting}
                  >
                    {submitting ? 'Provisioning workspace...' : 'Launch Workspace'}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
