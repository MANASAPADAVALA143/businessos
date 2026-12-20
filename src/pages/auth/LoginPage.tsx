import React, { useState } from 'react';
import { ArrowLeft, Building2, CheckCircle2, Lock, ShieldCheck, Sparkles, UserPlus } from 'lucide-react';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Modal, Select, Textarea } from '@/components/ui';
import { DEMO_USERS, ROLE_META } from '@/lib/rbac';
import { useApp } from '@/services/store';
import { RoleCode } from '@/types/domain';
import { ThemeToggle } from '@/theme/ThemeProvider';

export const LoginPage: React.FC<{
  path?: string;
  onNavigate: (path: string) => void;
}> = ({ path = '/login', onNavigate }) => {
  const { loginWithEmail, loginDemo, createTenantWorkspace, joinDemoTenant, submitDemoLead, isLiveMode, isSyncing } =
    useApp();

  const [authMode, setAuthMode] = useState<'signin' | 'signup'>(isLiveMode ? 'signup' : 'signin');
  const [selectedRole, setSelectedRole] = useState<RoleCode>('OWNER_ADMIN');
  const [fullName, setFullName] = useState('');
  const [loginEmail, setLoginEmail] = useState(isLiveMode ? '' : DEMO_USERS.OWNER_ADMIN.email);
  const [loginPassword, setLoginPassword] = useState(isLiveMode ? '' : '••••••••••••');

  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [leadForm, setLeadForm] = useState({
    company_name: '',
    contact_name: '',
    email: '',
    phone: '',
    industry: 'Trading & Distribution',
    notes: '',
  });
  const [leadError, setLeadError] = useState<string | null>(null);
  const [leadSubmitted, setLeadSubmitted] = useState(false);

  const [wsForm, setWsForm] = useState({
    legal_name: '',
    display_name: '',
    tax_no: '',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
  });

  const handleDemoSignIn = async (role: RoleCode = selectedRole) => {
    const ok = await loginDemo(role, loginEmail || undefined, loginPassword || undefined);
    if (ok) onNavigate('/app/dashboard');
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLiveMode) {
      const ok = await loginWithEmail(loginEmail, loginPassword, authMode, fullName, selectedRole);
      if (ok) onNavigate('/app/dashboard');
      return;
    }
    await handleDemoSignIn(selectedRole);
  };

  if (path === '/onboarding') {
    return (
      <div className="min-h-screen bg-canvas bg-arch-grid flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl space-y-5">
          <button
            onClick={() => onNavigate('/login')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-[#D4AF37] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Sign Up / Sign In
          </button>

          <Card className="shadow-elevated">
            <CardHeader>
              <div>
                <CardTitle className="text-lg">Company Onboarding Wizard</CardTitle>
                <p className="text-xs text-muted mt-0.5">
                  Create a new tenant workspace or join the seeded Aster Trading Demo.
                </p>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="p-4 rounded-xl bg-[#0F766E]/15 border border-[#14B8A6]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-ink">Aster Trading &amp; Distribution Pvt Ltd</div>
                  <div className="text-xs text-teal-700 dark:text-teal-300">
                    Pre-seeded with 40 SKUs, 20 customers, 10 vendors, O2C/P2P &amp; AI proposals
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    const ok = await joinDemoTenant();
                    if (ok) onNavigate('/app/dashboard');
                  }}
                >
                  Join Aster Trading Demo
                </Button>
              </div>

              <form
                className="space-y-4 border-t border-line pt-5"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await createTenantWorkspace(wsForm);
                  if (ok) onNavigate('/app/dashboard');
                }}
              >
                <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-muted">
                  Or Create New Tenant Workspace
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">Legal Name *</label>
                    <Input
                      required
                      placeholder="e.g. Deccan Traders Pvt Ltd"
                      value={wsForm.legal_name}
                      onChange={(e) => setWsForm({ ...wsForm, legal_name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">Display Name *</label>
                    <Input
                      required
                      placeholder="e.g. Deccan Traders"
                      value={wsForm.display_name}
                      onChange={(e) => setWsForm({ ...wsForm, display_name: e.target.value })}
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">GSTIN / Tax No *</label>
                    <Input
                      required
                      placeholder="36AAACD1234F1Z5"
                      value={wsForm.tax_no}
                      onChange={(e) => setWsForm({ ...wsForm, tax_no: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">Base Currency</label>
                    <Select value={wsForm.currency} onChange={(e) => setWsForm({ ...wsForm, currency: e.target.value })}>
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                      <option value="AED">AED</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">Timezone</label>
                    <Select value={wsForm.timezone} onChange={(e) => setWsForm({ ...wsForm, timezone: e.target.value })}>
                      <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                      <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                    </Select>
                  </div>
                </div>
                <Button type="submit" variant="gold" className="w-full">
                  Create Workspace
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas bg-arch-grid flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-4xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-ink">
            <div className="w-9 h-9 rounded-lg bg-[#0D152B] border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M12 2.5L20.5 7.5V16.5L12 21.5L3.5 16.5V7.5L12 2.5Z" />
                <path d="M12 12L20.5 7.5M12 12V21.5M12 12L3.5 7.5" strokeOpacity="0.6" />
              </svg>
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight font-display">
                GNANOVA <span className="text-[#D4AF37] font-semibold">OS</span>
              </div>
              <div className="text-[10px] text-muted uppercase tracking-[0.14em]">Agentic Business Suite</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="bg-surface border-line text-ink hover:bg-hover"
              onClick={() => {
                setLeadSubmitted(false);
                setLeadError(null);
                setDemoModalOpen(true);
              }}
            >
              Book a Demo
            </Button>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-stretch">
          {/* Left Architectural Guarantees & Quick Personas */}
          <div className="lg:col-span-5 bg-[#0D152B] text-white rounded-xl p-7 flex flex-col justify-between border border-white/10 shadow-elevated">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#D4AF37]">
                <Lock className="w-3.5 h-3.5" />
                Enterprise Workspace Access
              </div>
              <h1 className="text-xl font-bold font-display">Aster Trading &amp; Distribution</h1>
              <p className="text-xs text-muted leading-relaxed">
                {isLiveMode
                  ? 'Live Supabase Auth + n8n Workflows active. Create an account, sign in, or test RBAC personas linked to the demo tenant.'
                  : 'Sign in as any of the 7 seeded personas to inspect RBAC guards, Maker-Checker approvals, and double-entry ledgers.'}
              </p>

              <div className="space-y-2 pt-2 border-t border-line text-[11px] text-muted">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                  Maker-Checker Segregation of Duties
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                  Double-Entry Validation (Debit = Credit)
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                  Row-Level Tenant Isolation (RLS)
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-5 mt-5 border-t border-line">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted mb-2">
                Quick Demo Personas
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(ROLE_META) as RoleCode[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    disabled={isSyncing}
                    onClick={() => {
                      setSelectedRole(role);
                      void handleDemoSignIn(role);
                    }}
                    className="text-left px-2.5 py-2 rounded-lg bg-black/30 hover:bg-white/10 border border-white/10 hover:border-[#D4AF37]/50 transition-colors disabled:opacity-50"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white truncate">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] shrink-0" />
                      <span className="truncate">{ROLE_META[role].label}</span>
                    </div>
                    <div className="text-[10px] text-muted truncate pl-3 font-mono">{DEMO_USERS[role].full_name}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Spacious Sign-Up / Sign-In Card */}
          <Card className="lg:col-span-7 flex flex-col justify-center shadow-elevated">
            <CardHeader>
              <div>
                <CardTitle className="text-lg">
                  {authMode === 'signup' ? 'Create Account — Gnanova OS' : 'Sign in to Gnanova Business OS'}
                </CardTitle>
                <p className="text-xs text-muted mt-0.5">
                  {isLiveMode ? 'Connected to Supabase Auth & n8n Cloud' : 'Local Stateful Demo Mode Active'}
                </p>
              </div>
              <div className="flex rounded-lg bg-elevated border border-line p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMode('signup')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    authMode === 'signup' ? 'bg-elevated text-ink shadow-sm' : 'text-muted hover:text-ink'
                  }`}
                >
                  Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    authMode === 'signin' ? 'bg-elevated text-ink shadow-sm' : 'text-muted hover:text-ink'
                  }`}
                >
                  Sign In
                </button>
              </div>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={handleFormSubmit}>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">Workspace Persona / Role</label>
                  <Select
                    value={selectedRole}
                    onChange={(e) => {
                      const r = e.target.value as RoleCode;
                      setSelectedRole(r);
                      if (!isLiveMode) setLoginEmail(DEMO_USERS[r].email);
                    }}
                  >
                    {(Object.keys(ROLE_META) as RoleCode[]).map((r) => (
                      <option key={r} value={r}>
                        {DEMO_USERS[r].full_name} — {ROLE_META[r].label}
                      </option>
                    ))}
                  </Select>
                </div>

                {authMode === 'signup' && isLiveMode && (
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">Full Name</label>
                    <Input
                      required
                      placeholder="e.g. Aarav Sharma"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-muted mb-1">Email</label>
                  <Input
                    type="email"
                    required={isLiveMode}
                    placeholder="you@company.com"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted mb-1">Password</label>
                  <Input
                    type="password"
                    required={isLiveMode}
                    placeholder="Enter your Supabase password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                  />
                </div>

                <Button type="submit" variant="gold" className="w-full" disabled={isSyncing}>
                  {authMode === 'signup' ? <UserPlus className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                  {isSyncing
                    ? 'Connecting...'
                    : authMode === 'signup'
                    ? isLiveMode
                      ? 'Create Account & Join Demo Tenant'
                      : 'Sign Up & Launch Demo Workspace'
                    : isLiveMode
                    ? 'Sign In to Live Workspace'
                    : 'Launch Interactive Workspace'}
                </Button>

                <button
                  type="button"
                  onClick={() => onNavigate('/onboarding')}
                  className="w-full text-center text-xs text-teal-400 hover:text-teal-300 hover:underline font-medium flex items-center justify-center gap-1 pt-1"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  Open Company Onboarding Wizard
                </button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>

      <Modal open={demoModalOpen} onClose={() => setDemoModalOpen(false)} title="Book a Demo (WF06 Lead Capture)">
        {leadSubmitted ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 text-[#14B8A6] mx-auto" />
            <h3 className="font-bold text-ink">Demo Request Confirmed</h3>
            <p className="text-xs text-muted">
              WF06 production webhook accepted the lead. Check n8n Executions (not Listen for test event).
            </p>
            <Button variant="secondary" onClick={() => setDemoModalOpen(false)}>
              Close
            </Button>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setLeadError(null);
              if (!leadForm.company_name.trim() || !leadForm.contact_name.trim() || !leadForm.email.trim()) {
                setLeadError('Company Name, Contact Name, and Work Email are required.');
                return;
              }
              try {
                await submitDemoLead(leadForm);
                setLeadSubmitted(true);
              } catch (err) {
                setLeadError((err as Error).message);
              }
            }}
          >
            {leadError && (
              <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
                {leadError}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Company Name *</label>
                <Input
                  required
                  value={leadForm.company_name}
                  onChange={(e) => setLeadForm({ ...leadForm, company_name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Contact Name *</label>
                <Input
                  required
                  value={leadForm.contact_name}
                  onChange={(e) => setLeadForm({ ...leadForm, contact_name: e.target.value })}
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Work Email *</label>
                <Input
                  type="email"
                  required
                  value={leadForm.email}
                  onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Phone *</label>
                <Input
                  required
                  value={leadForm.phone}
                  onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Industry</label>
              <Input
                value={leadForm.industry}
                onChange={(e) => setLeadForm({ ...leadForm, industry: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Notes</label>
              <Textarea
                rows={2}
                value={leadForm.notes}
                onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })}
              />
            </div>
            <p className="text-[11px] text-muted">
              Posts to n8n production <span className="font-mono">/webhook/WF06</span>. In n8n open{' '}
              <strong>Executions</strong> — not “Listen for test event” (that is Test URL only).
            </p>
            <Button type="submit" variant="gold" className="w-full">
              Submit Demo Request (WF06)
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
};
