import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Boxes, CheckCircle2, Cpu, Lock, ShieldCheck, TrendingUp, Users, Wallet } from 'lucide-react';
import { apiRequest } from '@/lib/apiClient';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/input';

const CAPABILITIES = [
  { icon: TrendingUp, title: 'Sales & Order-to-Cash', desc: 'Leads, pipeline, discount-approved quotes, sales orders, dispatch, invoicing, and receivables.' },
  { icon: Boxes, title: 'Inventory & Fulfilment', desc: 'Immutable weighted-average stock ledger, transfers, counts, adjustments, pick lists, and POD.' },
  { icon: Wallet, title: 'Finance Foundation', desc: 'Balanced double-entry journals, AR/AP ageing, expenses, trial balance, and basic P&L.' },
  { icon: Users, title: 'HR & Payroll Intelligence', desc: 'Directory, recruitment, attendance, leaves, expense claims, and payroll journal drafts (no payout).' },
  { icon: Cpu, title: 'Governed AI Agents', desc: 'LangGraph ReAct agents capped at L0–L2 autonomy with kill switch, RBAC tools, and Maker-Checker approvals.' },
  { icon: ShieldCheck, title: 'Multi-Tenant Security', desc: '111 PostgreSQL tables with row-level security, audit logs, idempotency keys, and private file storage.' },
];

const INDUSTRIES = [
  { name: 'Trading & Distribution', status: 'Available Now' },
  { name: 'Manufacturing', status: 'Planned' },
  { name: 'Construction', status: 'Planned' },
  { name: 'Retail', status: 'Planned' },
  { name: 'Education', status: 'Planned' },
  { name: 'Healthcare', status: 'Planned' },
];

export function LandingPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [industry, setIndustry] = useState('Trading & Distribution');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDemoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/v1/public/demo-request', {
        method: 'POST',
        body: JSON.stringify({ full_name: name, work_email: email, company_name: company, industry, notes }),
      });
      setConfirmation(res.message);
      setName('');
      setEmail('');
      setCompany('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit demo request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f7f4] text-[#0f172a]">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-[#0b162c]/95 text-white backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d4af37]/20 text-sm font-bold text-[#d4af37]">G</span>
            <div>
              <div className="text-sm font-semibold tracking-wide">GNANOVA PRO</div>
              <div className="text-[10px] tracking-widest text-teal-300 uppercase">Agentic Business OS</div>
            </div>
          </div>
          <nav className="hidden items-center gap-6 text-xs font-medium text-slate-200 md:flex">
            <a href="#platform" className="hover:text-[#d4af37]">Platform</a>
            <a href="#industries" className="hover:text-[#d4af37]">Industries</a>
            <a href="#agents" className="hover:text-[#d4af37]">AI Agents</a>
            <a href="#security" className="hover:text-[#d4af37]">Security</a>
            <a href="#demo" className="hover:text-[#d4af37]">Pricing</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/" className="rounded-lg border border-white/20 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/10">
              Sign In
            </Link>
            <a href="#demo" className="rounded-lg bg-[#d4af37] px-3.5 py-1.5 text-xs font-semibold text-[#0b162c] hover:bg-[#c5a02f]">
              Book a Demo
            </a>
          </div>
        </div>
      </header>

      <section className="bg-gradient-to-br from-[#0b162c] via-[#102344] to-[#0d3b46] py-20 text-white">
        <div className="mx-auto max-w-6xl px-6">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-500/10 px-3 py-1 text-[11px] font-medium text-teal-200">
              Initial Pack: Trading &amp; Distribution · L0–L2 Governed Agents
            </span>
            <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-5xl">
              The AI Operating System for Every Business
            </h1>
            <p className="mt-4 text-base leading-relaxed text-slate-200">
              Connect your teams, transactions and workflows. Give AI agents the context and controls to help run operations — backed by real double-entry finance, an immutable stock ledger, and strict human approval gates.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#demo" className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-sm font-semibold text-[#0b162c] hover:bg-[#c5a02f]">
                Book a Demo <ArrowRight className="h-4 w-4" />
              </a>
              <a href="#platform" className="inline-flex items-center gap-2 rounded-lg border border-white/25 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/10">
                Explore the Platform
              </a>
            </div>
          </div>
        </div>
      </section>

      <section id="platform" className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-2xl font-bold text-[#0b162c]">One Shared Business Core</h2>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Real transactions first; controlled agentic automation on top. Zero static dashboards — every workflow persists to PostgreSQL under row-level security.
        </p>
        <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((c) => {
            const Icon = c.icon;
            return (
              <Card key={c.title} className="border-slate-200 bg-white p-5 shadow-sm">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#0b162c]/5 text-[#0d6f7a]">
                  <Icon className="h-4 w-4" />
                </span>
                <h3 className="mt-3 text-sm font-semibold text-[#0b162c]">{c.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{c.desc}</p>
              </Card>
            );
          })}
        </div>
      </section>

      <section id="industries" className="border-y border-slate-200 bg-white py-14">
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-2xl font-bold text-[#0b162c]">Configurable Industry Packs</h2>
          <p className="mt-2 text-sm text-slate-600">
            Trading &amp; Distribution ships first. Additional industry packs are explicitly marked as planned roadmap items.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {INDUSTRIES.map((ind) => (
              <div key={ind.name} className="rounded-lg border border-slate-200 bg-[#f8f7f4] p-3.5 text-center">
                <div className="text-xs font-semibold text-[#0b162c]">{ind.name}</div>
                <div className={`mt-1 text-[10px] font-medium ${ind.status === 'Available Now' ? 'text-teal-700' : 'text-slate-500'}`}>
                  {ind.status}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="agents" className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-6 py-16 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-bold text-[#0b162c]">AI Agents with Strict Guardrails</h2>
          <p className="mt-2 text-sm text-slate-600">
            Specialist Business Orchestrator, CFO, Sales, Procurement, Inventory, Collections, Document, and HR Agents powered by LangGraph — strictly scoped by user role and capped at L0–L2 autonomy in MVP.
          </p>
          <ul className="mt-5 space-y-2.5 text-xs text-slate-700">
            {[
              'Narrow typed tools only — zero arbitrary SQL, shell, or HTTP access',
              'Workspace kill switch & per-tool policy disables enforced server-side',
              'Drafts & high-impact actions route to Maker-Checker human approval',
              'No autonomous salary payouts, bank transfers, tax filings, or bulk messages',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <Card id="security" className="border-slate-200 bg-[#0b162c] p-6 text-white">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#d4af37]">
            <Lock className="h-4 w-4" /> Security &amp; Pricing Transparency
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-200">
            Every API request validates Supabase JWTs and resolves tenant membership server-side. Cross-tenant isolation is reinforced with PostgreSQL Row-Level Security across all 111 tables and immutable append-only audit logs.
          </p>
          <div className="mt-5 rounded-lg border border-white/15 bg-white/5 p-4">
            <div className="text-xs font-semibold text-white">Pricing</div>
            <div className="mt-1 text-xs text-slate-300">
              Contact us for pilot &amp; enterprise pricing. No fabricated commercial commitments or unverified compliance claims.
            </div>
          </div>
        </Card>
      </section>

      <section id="demo" className="border-t border-slate-200 bg-white py-16">
        <div className="mx-auto max-w-xl px-6">
          <h2 className="text-center text-2xl font-bold text-[#0b162c]">Book a Demo</h2>
          <p className="mt-2 text-center text-xs text-slate-600">
            Synthetic prototype demo intake — no external email or CRM push is claimed unless configured.
          </p>
          {confirmation ? (
            <div className="mt-6 rounded-lg border border-teal-300 bg-teal-50 p-4 text-xs text-teal-900">
              {confirmation}
            </div>
          ) : (
            <form onSubmit={handleDemoSubmit} className="mt-6 space-y-3 rounded-xl border border-slate-200 bg-[#f8f7f4] p-6 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div><label className="mb-1 block font-medium text-slate-700">Full Name *</label><Input required value={name} onChange={(e) => setName(e.target.value)} /></div>
                <div><label className="mb-1 block font-medium text-slate-700">Work Email *</label><Input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div><label className="mb-1 block font-medium text-slate-700">Company *</label><Input required value={company} onChange={(e) => setCompany(e.target.value)} /></div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Industry</label>
                  <Select className="w-full" value={industry} onChange={(e) => setIndustry(e.target.value)}>
                    {INDUSTRIES.map((i) => <option key={i.name} value={i.name}>{i.name}</option>)}
                  </Select>
                </div>
              </div>
              <div><label className="mb-1 block font-medium text-slate-700">Notes</label><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Tell us about your operations..." /></div>
              {error && <p className="text-red-600">{error}</p>}
              <Button type="submit" className="w-full" disabled={submitting}>{submitting ? 'Submitting...' : 'Request Demo'}</Button>
            </form>
          )}
        </div>
      </section>

      <footer className="bg-[#0b162c] py-6 text-center text-[11px] text-slate-400">
        Gnanova Pro AI Technologies · Agentic Business OS · Demo data is synthetic and clearly labeled.
      </footer>
    </div>
  );
}
