import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Boxes,
  Briefcase,
  Building2,
  CalendarClock,
  FileText,
  FolderOpen,
  IndianRupee,
  Plus,
  Receipt,
  ShieldAlert,
  ShoppingCart,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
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
import { useAuth } from '@/hooks/useAuth';
import { useBusinessData } from '@/hooks/useBusinessData';
import { formatINR, formatINRCompact, formatNumber } from '@/lib/utils';
import { KpiCard, LoadingSkeleton, PageHeader, liveQueryFallback } from '@/components/shared/Common';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buildRoleDashboard, resolveDashboardPersona, type IconKey } from './roleDashboard';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function renderIcon(key: IconKey) {
  const cls = 'h-3.5 w-3.5';
  switch (key) {
    case 'revenue':
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
          <polyline points="16 7 22 7 22 13" />
        </svg>
      );
    case 'orders':
      return <ShoppingCart className={cls} />;
    case 'rupee':
      return <IndianRupee className={cls} />;
    case 'boxes':
      return <Boxes className={cls} />;
    case 'shield':
      return <ShieldAlert className={cls} />;
    case 'receipt':
      return <Receipt className={cls} />;
    case 'leads':
      return <UserPlus className={cls} />;
    case 'quotes':
      return <FileText className={cls} />;
    case 'customers':
      return <UserCheck className={cls} />;
    case 'vendors':
      return <Wallet className={cls} />;
    case 'warehouse':
      return <Building2 className={cls} />;
    case 'users':
      return <Users className={cls} />;
    case 'leave':
      return <CalendarClock className={cls} />;
    case 'briefcase':
      return <Briefcase className={cls} />;
    case 'docs':
      return <FolderOpen className={cls} />;
    case 'activity':
      return <Activity className={cls} />;
  }
}

function ChartTooltip({
  active,
  payload,
  label,
  isCurrency,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
  isCurrency: boolean;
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
            <span className="font-semibold text-slate-50 tabular-nums">
              {isCurrency ? formatINR(Number(entry.value ?? 0)) : formatNumber(Number(entry.value ?? 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const GRID_COLS_CLASS: Record<number, string> = {
  1: 'lg:grid-cols-1',
  2: 'lg:grid-cols-2',
  3: 'lg:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'xl:grid-cols-6',
};

export default function CommandCentrePage() {
  const { data, isLoading, isError, error, refetch } = useBusinessData();
  const { user, activeMembership, isOwner, roleCodes, hasPermission, permissionsReady } = useAuth();
  const navigate = useNavigate();

  const persona = useMemo(
    () => resolveDashboardPersona(isOwner, roleCodes, hasPermission),
    [isOwner, roleCodes, hasPermission],
  );

  const spec = useMemo(() => {
    if (!data || !permissionsReady) return null;
    return buildRoleDashboard(persona, data, hasPermission);
  }, [data, permissionsReady, persona, hasPermission]);

  const liveFallback = liveQueryFallback({ isLoading, isError, data, error, refetch });
  if (liveFallback || !data || !spec) return liveFallback ?? <LoadingSkeleton />;

  const companyName = activeMembership?.tenants?.display_name || 'Your Workspace';
  const currency = activeMembership?.tenants?.base_currency || 'INR';
  const firstName = ((user?.user_metadata?.full_name as string | undefined) || user?.email?.split('@')[0] || 'there').split(' ')[0];

  const isBrandNew =
    data.leads.length === 0 &&
    data.products.length === 0 &&
    data.invoices.length === 0 &&
    data.employees.length === 0 &&
    data.purchaseOrders.length === 0;

  const kpiGridClass =
    spec.kpis.length >= 6
      ? 'grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6'
      : spec.kpis.length === 4
        ? 'grid grid-cols-2 gap-3 lg:grid-cols-4'
        : `grid grid-cols-2 gap-3 md:grid-cols-3 ${GRID_COLS_CLASS[spec.kpis.length] ?? 'xl:grid-cols-5'}`;

  const flowColsClass = GRID_COLS_CLASS[spec.flowStages.length] ?? 'lg:grid-cols-5';
  const hasBothCharts = Boolean(spec.barChart && spec.pieChart);

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${getGreeting()}, ${firstName}`}
        description={`${companyName} · ${currency} · ${spec.subtitle}`}
        actions={
          <>
            {spec.actions.map((action) => (
              <Button key={action.label} variant={action.variant === 'primary' ? 'default' : 'secondary'} onClick={() => navigate(action.to)}>
                {renderIcon(action.icon)} {action.label}
                {typeof action.badge === 'number' && action.badge > 0 && (
                  <span className="ml-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-warning-text)]">
                    {action.badge}
                  </span>
                )}
              </Button>
            ))}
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
                No demo data is loaded. Start adding real business records in {companyName}.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {hasPermission('sales.write') && (
                <Button variant="secondary" onClick={() => navigate('/sales/leads')}>
                  <UserPlus className="h-3.5 w-3.5 text-brand-accent" /> Add First Lead
                </Button>
              )}
              {hasPermission('inventory.read') && (
                <Button variant="secondary" onClick={() => navigate('/inventory/products')}>
                  <Boxes className="h-3.5 w-3.5 text-teal-600" /> Add Products
                </Button>
              )}
              {(hasPermission('users.invite') || hasPermission('users.read')) && (
                <Button variant="secondary" onClick={() => navigate('/admin/users')}>
                  <Plus className="h-3.5 w-3.5 text-amber-600" /> Invite Team
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Role-Specific KPI Cards */}
      {spec.kpis.length > 0 && (
        <div className={kpiGridClass}>
          {spec.kpis.map((kpi) => (
            <KpiCard
              key={kpi.label}
              label={kpi.label}
              value={kpi.value}
              valueTitle={kpi.valueTitle}
              sublabel={kpi.sublabel}
              icon={renderIcon(kpi.icon)}
              to={kpi.to}
            />
          ))}
        </div>
      )}

      {/* Role-Specific Flow Strip */}
      {spec.flowStages.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5">
            <div className="text-[12.5px] font-semibold text-ink-primary">{spec.flowTitle}</div>
            <span className="text-[11px] text-ink-muted">Live counts from this workspace</span>
          </div>
          <div className={`grid grid-cols-2 divide-y divide-border-subtle sm:grid-cols-3 lg:divide-x lg:divide-y-0 ${flowColsClass}`}>
            {spec.flowStages.map((stage, idx) => (
              <button
                key={stage.label}
                onClick={() => navigate(stage.to)}
                className="group relative flex flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-surface-hover"
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-ink-muted">
                  <span className="flex items-center gap-1.5 text-brand-accent">
                    {renderIcon(stage.icon)}
                    <span className="text-ink-muted">{stage.label}</span>
                  </span>
                  {idx < spec.flowStages.length - 1 && (
                    <ArrowRight className="hidden h-3 w-3 text-ink-muted/60 transition-transform group-hover:translate-x-0.5 lg:block" />
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-[16px] font-semibold text-ink-primary tabular-nums">{stage.count}</span>
                  <span className="text-[11.5px] text-ink-muted tabular-nums">{stage.valueText}</span>
                </div>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* Role-Specific Charts Row */}
      {(spec.barChart || spec.pieChart) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {spec.barChart && (
            <Card className={hasBothCharts ? 'lg:col-span-2' : 'lg:col-span-3'}>
              <CardHeader>
                <div>
                  <CardTitle>{spec.barChart.title}</CardTitle>
                  <p className="text-[11.5px] text-ink-muted">{spec.barChart.subtitle}</p>
                </div>
              </CardHeader>
              <CardContent className="h-64 pt-2">
                {spec.barChart.data.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle text-center px-4">
                    <Receipt className="h-6 w-6 text-ink-muted/60" />
                    <div className="text-[13px] font-medium text-ink-primary">{spec.barChart.emptyTitle}</div>
                    <p className="max-w-xs text-[11.5px] text-ink-muted">{spec.barChart.emptyDesc}</p>
                    {spec.barChart.emptyCta && spec.barChart.emptyTo && (
                      <Button variant="secondary" size="sm" onClick={() => navigate(spec.barChart!.emptyTo!)}>
                        {spec.barChart.emptyCta}
                      </Button>
                    )}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={spec.barChart.data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={4}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: 'var(--chart-axis)', fontSize: 11.5 }} axisLine={{ stroke: 'var(--chart-grid)' }} tickLine={false} />
                      <YAxis
                        tickFormatter={(v: number) => (spec.barChart?.isCurrency ? formatINRCompact(v) : formatNumber(v))}
                        tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip content={<ChartTooltip isCurrency={spec.barChart.isCurrency} />} cursor={{ fill: 'var(--brand-soft)' }} />
                      <Bar dataKey="primary" name={spec.barChart.primaryLabel} fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={40} />
                      {spec.barChart.secondaryLabel && (
                        <Bar dataKey="secondary" name={spec.barChart.secondaryLabel} fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={40} />
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          )}

          {spec.pieChart && (
            <Card className={hasBothCharts ? '' : 'lg:col-span-3'}>
              <CardHeader>
                <div>
                  <CardTitle>{spec.pieChart.title}</CardTitle>
                  <p className="text-[11.5px] text-ink-muted">{spec.pieChart.subtitle}</p>
                </div>
              </CardHeader>
              <CardContent className="min-h-[18rem] pt-1 pb-4">
                {spec.pieChart.slices.length === 0 ? (
                  <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle text-center px-4">
                    <Boxes className="h-6 w-6 text-ink-muted/60" />
                    <div className="text-[13px] font-medium text-ink-primary">{spec.pieChart.emptyTitle}</div>
                    <p className="text-[11.5px] text-ink-muted">{spec.pieChart.emptyDesc}</p>
                    {spec.pieChart.emptyCta && spec.pieChart.emptyTo && (
                      <Button variant="secondary" size="sm" onClick={() => navigate(spec.pieChart!.emptyTo!)}>
                        {spec.pieChart.emptyCta}
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="relative h-[168px] w-full shrink-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={spec.pieChart.slices}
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
                            {spec.pieChart.slices.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val: number, name: string) => [
                              spec.pieChart?.isCurrency ? formatINR(Number(val)) : formatNumber(Number(val)),
                              name,
                            ]}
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
                        <span className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">{spec.pieChart.centerLabel}</span>
                        <span className="text-[14px] font-semibold text-ink-primary tabular-nums">{spec.pieChart.centerValue}</span>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {spec.pieChart.slices.map((slice) => (
                        <div key={slice.name} className="flex items-center justify-between gap-2 text-[12px]">
                          <span className="flex items-center gap-2 text-ink-secondary truncate">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: slice.color }} />
                            <span className="truncate">{slice.name}</span>
                          </span>
                          <span className="shrink-0 font-medium text-ink-primary tabular-nums">
                            {spec.pieChart?.isCurrency ? formatINRCompact(slice.value) : formatNumber(slice.value)}{' '}
                            <span className="text-ink-muted font-normal">({slice.pct}%)</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Role-Specific Bottom Operational Widgets */}
      {spec.widgets.length > 0 && (
        <div className={`grid grid-cols-1 gap-4 ${GRID_COLS_CLASS[Math.min(3, spec.widgets.length)] ?? 'lg:grid-cols-3'}`}>
          {spec.widgets.map((widget) => (
            <Card key={widget.title} className="flex flex-col">
              <CardHeader>
                <CardTitle>{widget.title}</CardTitle>
                {widget.actionLabel && widget.actionTo && (
                  <button
                    onClick={() => navigate(widget.actionTo!)}
                    className="text-[11.5px] font-medium text-brand-accent hover:underline"
                  >
                    {widget.actionLabel}
                  </button>
                )}
              </CardHeader>
              <CardContent className="flex-1 space-y-2.5">
                {widget.rows.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2 last:border-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      {row.dot && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-accent ring-4 ring-brand-soft" />}
                      <div className="min-w-0">
                        <div className="truncate text-[12.5px] font-medium text-ink-primary">{row.primary}</div>
                        <div className="truncate text-[11px] text-ink-muted">{row.secondary}</div>
                      </div>
                    </div>
                    {row.actionLabel && row.actionTo ? (
                      <Button variant="secondary" size="sm" onClick={() => navigate(row.actionTo!)}>
                        {row.actionLabel}
                      </Button>
                    ) : row.value ? (
                      <span
                        className={`shrink-0 text-[11.5px] font-semibold tabular-nums ${
                          row.tone === 'danger'
                            ? 'text-red-600'
                            : row.tone === 'warning'
                              ? 'text-[var(--status-warning-text)]'
                              : 'text-ink-primary'
                        }`}
                      >
                        {row.value}
                      </span>
                    ) : null}
                  </div>
                ))}
                {widget.rows.length === 0 && (
                  <div className="flex flex-col items-center gap-1.5 py-6 text-center text-[12px] text-ink-muted">
                    <AlertTriangle className="h-4 w-4 opacity-40" />
                    <span>{widget.emptyText}</span>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
