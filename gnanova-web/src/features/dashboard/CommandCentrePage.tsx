import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  FileText,
  IndianRupee,
  Plus,
  Receipt,
  ShieldAlert,
  ShoppingCart,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBusinessData } from '@/hooks/useBusinessData';
import { formatActionLabel, formatINR, formatINRCompact, formatNumber } from '@/lib/utils';
import { KpiCard, LoadingSkeleton, PageHeader, liveQueryFallback } from '@/components/shared/Common';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

const CHART_PALETTE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function RevenueTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div
      className="rounded-lg border px-3 py-2 text-slate-50 shadow-[var(--shadow-sm)]"
      style={{ backgroundColor: 'var(--chart-tooltip-bg)', borderColor: 'var(--chart-tooltip-border)' }}
    >
      <div className="mb-1.5 text-[11.5px] font-semibold text-slate-50">{label}</div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-4 text-[11.5px]">
            <span className="flex items-center gap-1.5 text-slate-300">
              <span className="h-2 w-2 rounded-sm ring-1 ring-white/20" style={{ backgroundColor: entry.color }} />
              {entry.name}
            </span>
            <span className="font-semibold text-slate-50 tabular-nums">{formatINR(Number(entry.value ?? 0))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CommandCentrePage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { user, activeMembership } = useAuth();
  const navigate = useNavigate();

  const metrics = useMemo(() => {
    if (!data) return null;

    const totalRevenue = data.invoices.reduce((sum, i) => sum + i.total, 0);
    const totalCollected = data.invoices.reduce((sum, i) => sum + i.paid, 0);
    const collectionRate = totalRevenue > 0 ? Math.round((totalCollected / totalRevenue) * 100) : 0;
    const outstandingAR = data.invoices.reduce((sum, i) => sum + i.balance, 0);
    const invValue = data.products.reduce((sum, p) => sum + p.onHand * p.unitCost, 0);
    const pendingApprovals = data.approvals.filter((a) => a.status === 'PENDING');
    const overdueInvoices = data.invoices.filter((i) => i.status === 'OVERDUE');
    const openPOs = data.purchaseOrders.filter((p) => p.status === 'OPEN');

    const lowStock = data.products
      .filter((p) => p.reorderPoint > 0 && p.available <= p.reorderPoint)
      .map((p) => ({ ...p, ratio: Math.max(0, Math.min(1, p.available / p.reorderPoint)) }))
      .sort((a, b) => a.ratio - b.ratio);

    // Group real invoices by month (zero fabricated bars!)
    const monthMap = new Map<string, { label: string; invoiced: number; collected: number }>();
    for (const inv of data.invoices) {
      const m = inv.date ? inv.date.slice(0, 7) : 'Unknown';
      const cur = monthMap.get(m) ?? { label: m, invoiced: 0, collected: 0 };
      cur.invoiced += inv.total;
      cur.collected += inv.paid;
      monthMap.set(m, cur);
    }
    const revenueSeries = Array.from(monthMap.values()).sort((a, b) => a.label.localeCompare(b.label));

    // Live inventory value by category from real products
    const catTotals = new Map<string, number>();
    for (const p of data.products) {
      const val = p.onHand * p.unitCost;
      if (val > 0) {
        catTotals.set(p.category, (catTotals.get(p.category) ?? 0) + val);
      }
    }
    const sortedCats = Array.from(catTotals.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
    const topCats = sortedCats.slice(0, 4);
    const otherTotal = sortedCats.slice(4).reduce((s, c) => s + c.value, 0);
    const mergedCats = otherTotal > 0 ? [...topCats, { name: 'Other Categories', value: otherTotal }] : topCats;
    const categorySeries = mergedCats.map((item, idx) => ({
      ...item,
      pct: invValue > 0 ? Math.round((item.value / invValue) * 100) : 0,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }));

    const spine = [
      { label: 'Leads', count: data.leads.length, value: data.leads.reduce((s, l) => s + l.value, 0), icon: UserPlus, to: '/sales/leads' },
      { label: 'Quotations', count: data.quotations.length, value: data.quotations.reduce((s, q) => s + q.total, 0), icon: FileText, to: '/sales/quotations' },
      { label: 'Sales Orders', count: data.salesOrders.length, value: data.salesOrders.reduce((s, o) => s + o.total, 0), icon: ShoppingCart, to: '/sales/orders' },
      { label: 'Invoices', count: data.invoices.length, value: totalRevenue, icon: Receipt, to: '/sales/invoices' },
      { label: 'Collected', count: data.invoices.filter((i) => i.paid > 0).length, value: totalCollected, icon: Wallet, to: '/sales/invoices' },
    ];

    return {
      totalRevenue,
      totalCollected,
      collectionRate,
      outstandingAR,
      invValue,
      pendingApprovals,
      overdueInvoices,
      openPOs,
      lowStock,
      revenueSeries,
      categorySeries,
      activity: data.auditLogs.slice(0, 6),
      spine,
    };
  }, [data]);

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback || !metrics) return liveFallback ?? <LoadingSkeleton />;
  if (!data) return <LoadingSkeleton />;

  const companyName = activeMembership?.tenants?.display_name || 'Your Workspace';
  const currency = activeMembership?.tenants?.base_currency || 'INR';
  const firstName = ((user?.user_metadata?.full_name as string | undefined) || user?.email?.split('@')[0] || 'there').split(' ')[0];

  const isBrandNew = data.leads.length === 0 && data.products.length === 0 && data.invoices.length === 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${getGreeting()}, ${firstName}`}
        description={`${companyName} · ${currency} · Live company workspace`}
        actions={
          <>
            <Button onClick={() => navigate('/sales/leads')}>
              <Plus className="h-3.5 w-3.5" /> New Lead
            </Button>
            <Button variant="secondary" onClick={() => navigate('/approvals')}>
              <ShieldAlert className="h-3.5 w-3.5" /> Approvals
              {metrics.pendingApprovals.length > 0 && (
                <span className="ml-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-warning-text)]">
                  {metrics.pendingApprovals.length}
                </span>
              )}
            </Button>
          </>
        }
      />

      {isBrandNew && (
        <Card className="overflow-hidden border-brand-accent/25 bg-gradient-to-r from-brand-soft via-surface to-surface">
          <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-lg">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-brand-accent">
                Getting Started
              </div>
              <h2 className="mt-0.5 text-[16px] font-semibold text-ink-primary">
                Your live workspace is ready — set up your first records
              </h2>
              <p className="mt-1 text-[12.5px] text-ink-secondary">
                No demo data is loaded. Start adding real business records or invite teammates into {companyName}.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Button variant="secondary" onClick={() => navigate('/sales/leads')}>
                <UserPlus className="h-3.5 w-3.5 text-brand-accent" /> Add First Lead
              </Button>
              <Button variant="secondary" onClick={() => navigate('/inventory/products')}>
                <Boxes className="h-3.5 w-3.5 text-teal-600" /> Add Products
              </Button>
              <Button variant="secondary" onClick={() => navigate('/admin/users')}>
                <Plus className="h-3.5 w-3.5 text-amber-600" /> Invite Team
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Live KPI Cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Invoiced Revenue"
          value={formatINRCompact(metrics.totalRevenue)}
          valueTitle={formatINR(metrics.totalRevenue)}
          sublabel={`${metrics.collectionRate}% collected`}
          icon={<TrendingUpIcon />}
          to="/sales/invoices"
        />
        <KpiCard
          label="Sales Orders"
          value={formatNumber(data.salesOrders.length)}
          sublabel={`${data.salesOrders.filter((o) => o.status === 'APPROVED').length} confirmed`}
          icon={<ShoppingCart className="h-3.5 w-3.5" />}
          to="/sales/orders"
        />
        <KpiCard
          label="Outstanding AR"
          value={formatINRCompact(metrics.outstandingAR)}
          valueTitle={formatINR(metrics.outstandingAR)}
          sublabel={`${metrics.overdueInvoices.length} overdue`}
          icon={<IndianRupee className="h-3.5 w-3.5" />}
          to="/sales/invoices"
        />
        <KpiCard
          label="Inventory Value"
          value={formatINRCompact(metrics.invValue)}
          valueTitle={formatINR(metrics.invValue)}
          sublabel={`${data.products.length} SKUs · ${metrics.lowStock.length} low`}
          icon={<Boxes className="h-3.5 w-3.5" />}
          to="/inventory/products"
        />
        <KpiCard
          label="Pending Approvals"
          value={formatNumber(metrics.pendingApprovals.length)}
          sublabel="Maker-Checker queue"
          icon={<ShieldAlert className="h-3.5 w-3.5" />}
          to="/approvals"
        />
        <KpiCard
          label="Purchase Orders"
          value={formatNumber(data.purchaseOrders.length)}
          sublabel={`${metrics.openPOs.length} open POs`}
          icon={<Receipt className="h-3.5 w-3.5" />}
          to="/procurement/orders"
        />
      </div>

      {/* Live Trading & Distribution Flow */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5">
          <div className="text-[12.5px] font-semibold text-ink-primary">Trading &amp; Distribution Flow</div>
          <span className="text-[11px] text-ink-muted">Live counts from this workspace</span>
        </div>
        <div className="grid grid-cols-2 divide-y divide-border-subtle sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
          {metrics.spine.map((stage, idx) => {
            const Icon = stage.icon;
            return (
              <button
                key={stage.label}
                onClick={() => navigate(stage.to)}
                className="group relative flex flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-surface-hover"
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-ink-muted">
                  <span className="flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 text-brand-accent" />
                    {stage.label}
                  </span>
                  {idx < metrics.spine.length - 1 && (
                    <ArrowRight className="hidden h-3 w-3 text-ink-muted/60 transition-transform group-hover:translate-x-0.5 lg:block" />
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-[16px] font-semibold text-ink-primary tabular-nums">{stage.count}</span>
                  <span className="text-[11.5px] text-ink-muted tabular-nums">{formatINRCompact(stage.value)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Live Charts Row (Clean empty states when DB has no rows yet) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Invoiced vs. Collected</CardTitle>
              <p className="text-[11.5px] text-ink-muted">Grouped live from posted invoices</p>
            </div>
          </CardHeader>
          <CardContent className="h-64 pt-2">
            {metrics.revenueSeries.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle text-center">
                <Receipt className="h-6 w-6 text-ink-muted/60" />
                <div className="text-[13px] font-medium text-ink-primary">No invoices recorded yet</div>
                <p className="max-w-xs text-[11.5px] text-ink-muted">
                  Once you create and post sales invoices, monthly revenue and collections will chart here automatically.
                </p>
                <Button variant="secondary" size="sm" onClick={() => navigate('/sales/leads')}>
                  Start with a Lead
                </Button>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.revenueSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: 'var(--chart-axis)', fontSize: 11.5 }} axisLine={{ stroke: 'var(--chart-grid)' }} tickLine={false} />
                  <YAxis tickFormatter={(v: number) => formatINRCompact(v)} tick={{ fill: 'var(--chart-axis)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<RevenueTooltip />} cursor={{ fill: 'var(--brand-soft)' }} />
                  <Bar dataKey="invoiced" name="Invoiced" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  <Bar dataKey="collected" name="Collected" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Inventory Value by Category</CardTitle>
              <p className="text-[11.5px] text-ink-muted">Live from {data.products.length} products</p>
            </div>
          </CardHeader>
          <CardContent className="min-h-[18rem] pt-1 pb-4">
            {metrics.categorySeries.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle text-center px-4">
                <Boxes className="h-6 w-6 text-ink-muted/60" />
                <div className="text-[13px] font-medium text-ink-primary">No stocked inventory yet</div>
                <p className="text-[11.5px] text-ink-muted">Add products and post opening stock movements to see valuation.</p>
                <Button variant="secondary" size="sm" onClick={() => navigate('/inventory/products')}>
                  Go to Products
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="relative h-[168px] w-full shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.categorySeries}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={68}
                        paddingAngle={2}
                        stroke="var(--chart-stroke)"
                        strokeWidth={2}
                      >
                        {metrics.categorySeries.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: number, name: string) => [formatINR(Number(val)), name]}
                        contentStyle={{
                          backgroundColor: 'var(--chart-tooltip-bg)',
                          borderColor: 'var(--chart-tooltip-border)',
                          borderRadius: '8px',
                          fontSize: '12px',
                          color: '#f8fafc',
                        }}
                        itemStyle={{ color: '#f8fafc' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">Total</span>
                    <span className="text-[14px] font-semibold text-ink-primary tabular-nums">{formatINRCompact(metrics.invValue)}</span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {metrics.categorySeries.map((cat) => (
                    <div key={cat.name} className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="flex items-center gap-2 text-ink-secondary truncate">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: cat.color }} />
                        <span className="truncate">{cat.name}</span>
                      </span>
                      <span className="shrink-0 font-medium text-ink-primary tabular-nums">
                        {formatINRCompact(cat.value)} <span className="text-ink-muted font-normal">({cat.pct}%)</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Operational Widgets */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>Low-Stock Alerts</CardTitle>
            <button onClick={() => navigate('/inventory/products')} className="text-[11.5px] font-medium text-brand-accent hover:underline">
              View all
            </button>
          </CardHeader>
          <CardContent className="flex-1 space-y-2.5">
            {metrics.lowStock.slice(0, 6).map((p) => (
              <div key={p.sku} className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2 last:border-0 last:pb-0">
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-medium text-ink-primary">{p.name}</div>
                  <div className="font-mono-num text-[10.5px] text-ink-muted">{p.sku} · {p.warehouse}</div>
                </div>
                <span className="text-[11.5px] font-semibold text-red-600 tabular-nums">{p.available} / {p.reorderPoint}</span>
              </div>
            ))}
            {metrics.lowStock.length === 0 && (
              <div className="py-6 text-center text-[12px] text-ink-muted">No low-stock alerts.</div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>Pending Approvals</CardTitle>
            <button onClick={() => navigate('/approvals')} className="text-[11.5px] font-medium text-brand-accent hover:underline">
              Open queue
            </button>
          </CardHeader>
          <CardContent className="flex-1 space-y-2.5">
            {metrics.pendingApprovals.slice(0, 6).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2 last:border-0 last:pb-0">
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-medium text-ink-primary">{a.type} · {a.ref}</div>
                  <div className="truncate text-[11px] text-ink-muted">{a.reason}</div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => navigate('/approvals')}>Review</Button>
              </div>
            ))}
            {metrics.pendingApprovals.length === 0 && (
              <div className="flex flex-col items-center gap-1.5 py-6 text-center text-[12px] text-ink-muted">
                <AlertTriangle className="h-4 w-4 opacity-40" />
                <span>No pending approvals.</span>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>Audit Activity</CardTitle>
            <button onClick={() => navigate('/admin/audit-logs')} className="text-[11.5px] font-medium text-brand-accent hover:underline">
              Audit logs
            </button>
          </CardHeader>
          <CardContent className="flex-1 space-y-2.5">
            {metrics.activity.map((log, i) => (
              <div key={`${log.time}-${i}`} className="flex items-start gap-2.5 border-b border-border-subtle pb-2 last:border-0 last:pb-0">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-accent ring-4 ring-brand-soft" />
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-medium text-ink-primary">{formatActionLabel(log.action)}</div>
                  <div className="truncate text-[11px] text-ink-muted">{log.resource} · {log.time}</div>
                </div>
              </div>
            ))}
            {metrics.activity.length === 0 && (
              <div className="py-6 text-center text-[12px] text-ink-muted">No audit events recorded yet.</div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function TrendingUpIcon() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
      <polyline points="16 7 22 7 22 13" />
    </svg>
  );
}
