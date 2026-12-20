import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  Landmark,
  Lock,
  Package,
  Plus,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { PageHeader, StatusBadge } from '@/components/common';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import { getRoleCapabilities, RBAC_CONFIG } from '@/config/rbac';
import { formatDateTimeIN, formatINR } from '@/lib/utils';
import { useApp } from '@/services/store';
import { useTheme } from '@/theme/ThemeProvider';
import { RoleCode } from '@/types/domain';

const CHART_PALETTE = ['#14B8A6', '#C6A14A', '#64748B', '#38BDF8', '#94A3B8'];

const DarkGlassTooltip: React.FC<{
  active?: boolean;
  payload?: { name?: string; value?: number; payload?: Record<string, unknown> }[];
  label?: string;
  isCurrency?: boolean;
}> = ({ active, payload, label, isCurrency = true }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const title = label || String(item.payload?.category || item.payload?.name || item.name || '');
  return (
    <div className="rounded-lg bg-surface backdrop-blur-md border border-line px-3 py-2 shadow-elevated text-xs space-y-0.5">
      <div className="text-muted text-[10px] font-mono uppercase">{title}</div>
      {payload.map((entry, idx) => (
        <div key={idx} className="text-ink font-mono font-semibold tabular-nums">
          {payload.length > 1 && entry.name ? `${entry.name}: ` : ''}
          {isCurrency ? formatINR(Number(entry.value || 0)) : Number(entry.value || 0).toLocaleString('en-IN')}
        </div>
      ))}
    </div>
  );
};

const DonutBreakdown: React.FC<{
  data: { name: string; amount: number }[];
  isCurrency?: boolean;
}> = ({ data, isCurrency = true }) => {
  const coloredData = data.map((item, idx) => ({
    ...item,
    color: CHART_PALETTE[idx % CHART_PALETTE.length],
  }));
  const activeSlices = coloredData.filter((d) => d.amount > 0);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4 h-full w-full">
      <div className="flex-1 w-full h-48 sm:h-full min-w-[140px]">
        {activeSlices.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted font-mono">
            No active balance
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={activeSlices}
                dataKey="amount"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius="48%"
                outerRadius="72%"
                paddingAngle={2}
                label={false}
                labelLine={false}
              >
                {activeSlices.map((entry, idx) => (
                  <Cell key={idx} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip content={<DarkGlassTooltip isCurrency={isCurrency} />} />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="w-full sm:w-[215px] shrink-0 space-y-2.5 sm:pr-1">
        {coloredData.map((item) => (
          <div key={item.name} className="flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
              <span className="text-muted truncate">{item.name}</span>
            </div>
            <span className="font-mono font-semibold tabular-nums text-ink shrink-0">
              {isCurrency ? formatINR(item.amount) : item.amount.toLocaleString('en-IN')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

interface RoleKpi {
  label: string;
  value: string;
  subValue?: string;
  badge: string;
  badgeTone: 'emerald' | 'amber' | 'rose' | 'slate';
  icon: React.FC<{ className?: string }>;
}

interface RoleStrip {
  title: string;
  description: string;
  accentClass: string;
  titleClass: string;
  actionLabel: string;
  actionPath: string;
}

interface RoleCta {
  label: string;
  path: string;
  variant: 'outline' | 'secondary' | 'gold' | 'primary';
  icon: React.FC<{ className?: string }>;
}

export const DashboardPage: React.FC<{
  onNavigate: (path: string) => void;
  onAskCoPilot?: (prompt: string) => void;
}> = ({ onNavigate }) => {
  const { db, user } = useApp();
  const { chart } = useTheme();
  const role: RoleCode = user.role;
  const roleCfg = RBAC_CONFIG[role];
  const capabilities = getRoleCapabilities(role);

  const metrics = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const activeTenant = db.tenants.find((t) => t.id === db.activeTenantId) || db.tenants[0];

    const openArInvoices = db.sales_invoices.filter((i) => i.balance_due > 0);
    const totalOpenAr = openArInvoices.reduce((s, i) => s + i.balance_due, 0);
    const overdueInvoices = openArInvoices.filter((i) => i.status === 'OVERDUE' || (i.due_date && i.due_date < todayStr));
    const overdueArTotal = overdueInvoices.reduce((s, i) => s + i.balance_due, 0);
    const currentArTotal = Math.max(0, totalOpenAr - overdueArTotal);

    const totalRevenue = db.sales_invoices
      .filter((i) => ['POSTED', 'PARTIAL', 'COMPLETED'].includes(i.status))
      .reduce((s, i) => s + i.grand_total, 0);
    const totalCollected = db.sales_invoices.reduce((s, i) => s + i.amount_paid, 0);
    const cashBalance = db.bank_accounts.reduce((s, b) => s + b.gl_balance, 0);
    const bankVariance = db.bank_accounts.reduce(
      (s, b) => s + Math.abs(b.bank_statement_balance - b.gl_balance),
      0
    );

    const lowStockItems = db.items.filter((item) => {
      const itemBalances = db.stock_balances.filter((b) => b.item_id === item.id);
      if (itemBalances.length === 0) return false;
      return itemBalances.some((b) => b.available_qty <= item.reorder_point);
    });

    const totalOnHandUnits = db.stock_balances.reduce((s, b) => s + b.on_hand_qty, 0);
    const totalReservedUnits = db.stock_balances.reduce((s, b) => s + b.reserved_qty, 0);

    const pendingApprovals = db.approval_tasks.filter((t) => t.status === 'PENDING');
    const pendingAi = db.agent_approvals.filter((a) => a.status === 'PENDING');
    const reviewedAiApproved = db.agent_approvals.filter((a) => a.status === 'APPROVED').length;
    const reviewedAiRejected = db.agent_approvals.filter((a) => a.status === 'REJECTED').length;

    const mismatchBills = db.supplier_invoices.filter(
      (b) => b.match_status !== 'MATCHED' && b.match_status !== 'OVERRIDE_APPROVED'
    );
    const draftBills = db.supplier_invoices.filter((b) => b.status === 'DRAFT' || b.status === 'NEEDS_REVIEW');
    const openExtractionJobs = db.extraction_jobs.filter((j) => j.status === 'NEEDS_REVIEW' || j.status === 'PROCESSING');

    const openQuotes = db.quotations.filter((q) => ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(q.status));
    const readyToConvertQuotes = db.quotations.filter((q) => q.status === 'APPROVED');
    const openQuotesValue = openQuotes.reduce((s, q) => s + q.grand_total, 0);
    const confirmedOrders = db.sales_orders.filter((so) => so.status !== 'CANCELLED');
    const ordersAwaitingDispatch = db.sales_orders.filter((so) => so.status === 'APPROVED' || so.status === 'PICKED');
    const nearCreditCustomers = db.customers.filter(
      (c) => c.credit_limit > 0 && c.outstanding_ar >= c.credit_limit * 0.7
    );

    const openPos = db.purchase_orders.filter((p) => p.status !== 'RECEIVED');
    const openPoValue = openPos.reduce((s, p) => s + p.grand_total, 0);
    const pendingPrs = db.purchase_requisitions.filter((p) => p.status === 'DRAFT' || p.status === 'SUBMITTED');
    const draftGrns = db.goods_receipts.filter((g) => g.status === 'DRAFT');
    const openApTotal = db.vendors.reduce((s, v) => s + v.outstanding_ap, 0);

    return {
      activeTenant,
      totalOpenAr,
      overdueInvoices,
      overdueArTotal,
      currentArTotal,
      totalRevenue,
      totalCollected,
      cashBalance,
      bankVariance,
      lowStockItems,
      totalOnHandUnits,
      totalReservedUnits,
      pendingApprovals,
      pendingAi,
      reviewedAiApproved,
      reviewedAiRejected,
      mismatchBills,
      draftBills,
      openExtractionJobs,
      openQuotes,
      readyToConvertQuotes,
      openQuotesValue,
      confirmedOrders,
      ordersAwaitingDispatch,
      nearCreditCustomers,
      openPos,
      openPoValue,
      pendingPrs,
      draftGrns,
      openApTotal,
    };
  }, [db]);

  // Shared domain chart datasets
  const categoryStockData = Object.values(
    db.items.reduce<Record<string, { category: string; value: number; onHand: number; reserved: number }>>((acc, item) => {
      const bals = db.stock_balances.filter((b) => b.item_id === item.id);
      const onHand = bals.reduce((s, b) => s + b.on_hand_qty, 0);
      const reserved = bals.reduce((s, b) => s + b.reserved_qty, 0);
      const val = onHand * item.standard_cost;
      const key = item.category.split(' ')[0];
      if (!acc[key]) acc[key] = { category: key, value: 0, onHand: 0, reserved: 0 };
      acc[key].value += val;
      acc[key].onHand += onHand;
      acc[key].reserved += reserved;
      return acc;
    }, {})
  );

  const arPipelineData = [
    { name: 'Collected', amount: metrics.totalCollected },
    { name: 'Overdue AR', amount: metrics.overdueArTotal },
    { name: 'Current AR', amount: metrics.currentArTotal },
    { name: 'Open Quotes', amount: metrics.openQuotesValue },
  ];

  const topCustomersData = [...db.customers]
    .sort((a, b) => b.outstanding_ar - a.outstanding_ar)
    .slice(0, 5)
    .map((c) => ({ name: c.name.split(' ')[0], value: c.outstanding_ar || c.credit_limit * 0.25 }));

  const lowStockChartData = metrics.lowStockItems.slice(0, 6).map((item) => {
    const avail = db.stock_balances
      .filter((b) => b.item_id === item.id)
      .reduce((s, b) => s + b.available_qty, 0);
    return { name: item.sku, available: avail, reorder: item.reorder_point };
  });

  const vendorPayablesData = [...db.vendors]
    .sort((a, b) => b.outstanding_ap - a.outstanding_ap)
    .slice(0, 5)
    .map((v) => ({ name: v.name.split(' ')[0], value: v.outstanding_ap }));

  const stockMovementChartData = [
    {
      name: 'Inbound (GRN/Ret)',
      value: db.stock_movements.filter((m) => m.qty_delta > 0).reduce((s, m) => s + m.qty_delta, 0),
    },
    {
      name: 'Outbound (Dispatch)',
      value: db.stock_movements.filter((m) => m.qty_delta < 0).reduce((s, m) => s + Math.abs(m.qty_delta), 0),
    },
  ];

  const liquidityData = [
    { name: 'Cash & Bank', amount: metrics.cashBalance },
    { name: 'Open AR', amount: metrics.totalOpenAr },
    { name: 'Open AP', amount: metrics.openApTotal },
  ];

  const auditDomainData = Object.entries(
    db.audit_events.reduce<Record<string, number>>((acc, ev) => {
      const key = ev.entity_type || 'SYSTEM';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {})
  )
    .slice(0, 6)
    .map(([name, value]) => ({ name: name.replace(/_/g, ' ').slice(0, 14), value }));

  const autonomyDistData = ['L0', 'L1', 'L2', 'L3'].map((lvl) => ({
    name: lvl,
    amount: db.agent_policies.filter((p) => p.max_autonomy === lvl).length,
  }));

  // Role-tailored CTAs, KPIs, Action Strips, and Chart Specs
  const roleView: {
    ctas: RoleCta[];
    kpis: RoleKpi[];
    strips: RoleStrip[];
    leftChart: { title: string; unit: string; render: () => React.ReactNode };
    rightChart: { title: string; unit: string; render: () => React.ReactNode };
  } = (() => {
    switch (role) {
      case 'SALES':
        return {
          ctas: [
            { label: '+ New Quotation', path: '/app/sales/quotations', variant: 'secondary', icon: Plus },
          ],
          kpis: [
            {
              label: 'Open Quotations Value',
              value: formatINR(metrics.openQuotesValue),
              badge: `${metrics.openQuotes.length} active quotes`,
              badgeTone: 'emerald',
              icon: TrendingUp,
            },
            {
              label: 'Confirmed Sales Orders (MTD)',
              value: String(metrics.confirmedOrders.length),
              badge: `${metrics.ordersAwaitingDispatch.length} pending dispatch`,
              badgeTone: 'slate',
              icon: Package,
            },
            {
              label: 'Open Customer Receivables',
              value: formatINR(metrics.totalOpenAr),
              badge: `${metrics.overdueInvoices.length} overdue (${metrics.overdueInvoices.map((i) => i.invoice_no).join(', ') || 'None'})`,
              badgeTone: metrics.overdueInvoices.length > 0 ? 'rose' : 'emerald',
              icon: IndianRupee,
            },
            {
              label: 'Customers Near Credit Limit',
              value: String(metrics.nearCreditCustomers.length),
              subValue: `/ ${db.customers.length}`,
              badge: metrics.nearCreditCustomers.length > 0 ? 'Review credit exposure' : 'All within credit limits',
              badgeTone: metrics.nearCreditCustomers.length > 0 ? 'amber' : 'emerald',
              icon: AlertTriangle,
            },
          ],
          strips: [
            {
              title: `Quotations Ready to Convert (${metrics.readyToConvertQuotes.length})`,
              description:
                metrics.readyToConvertQuotes.length > 0
                  ? `${metrics.readyToConvertQuotes[0].quote_no} (${metrics.readyToConvertQuotes[0].customer_name}) approved for Sales Order conversion`
                  : 'Create or submit quotations for approval.',
              accentClass: 'border-l-[#0F766E]',
              titleClass: 'text-[#0F766E] dark:text-teal-300',
              actionLabel: 'Convert to Order',
              actionPath: '/app/sales/quotations',
            },
            {
              title: `Overdue Customer Invoices (${metrics.overdueInvoices.length})`,
              description:
                metrics.overdueInvoices.length > 0
                  ? `${metrics.overdueInvoices.map((i) => i.invoice_no).join(', ')} • ${formatINR(metrics.overdueArTotal)} past due`
                  : 'No overdue customer invoices.',
              accentClass: 'border-l-rose-600',
              titleClass: 'text-rose-700 dark:text-rose-400',
              actionLabel: 'View Invoices',
              actionPath: '/app/sales/invoices',
            },
          ],
          leftChart: {
            title: 'O2C Receivables & Pipeline Breakdown',
            unit: 'INR',
            render: () => <DonutBreakdown data={arPipelineData} isCurrency />,
          },
          rightChart: {
            title: 'Top Customers by Open Exposure',
            unit: 'INR',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topCustomersData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                  <Tooltip content={<DarkGlassTooltip />} cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }} />
                  <Bar dataKey="value" fill="#14B8A6" radius={[4, 4, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
        };

      case 'PROCUREMENT':
        return {
          ctas: [
            { label: '+ New Requisition', path: '/app/procurement/requisitions', variant: 'secondary', icon: Plus },
          ],
          kpis: [
            {
              label: 'Open Purchase Orders Value',
              value: formatINR(metrics.openPoValue),
              badge: `${metrics.openPos.length} active POs`,
              badgeTone: 'slate',
              icon: ShoppingCart,
            },
            {
              label: 'Pending Requisitions',
              value: String(metrics.pendingPrs.length),
              badge: `${db.purchase_requisitions.length} total PRs`,
              badgeTone: metrics.pendingPrs.length > 0 ? 'amber' : 'emerald',
              icon: Clock,
            },
            {
              label: 'SKUs Below Reorder Point',
              value: String(metrics.lowStockItems.length),
              subValue: `/ ${db.items.length}`,
              badge: 'Replenishment needed',
              badgeTone: metrics.lowStockItems.length > 0 ? 'amber' : 'emerald',
              icon: Package,
            },
            {
              label: '3-Way Match Variances',
              value: String(metrics.mismatchBills.length),
              badge: metrics.mismatchBills.length > 0 ? `${metrics.mismatchBills[0].bill_no} flagged` : 'All matched',
              badgeTone: metrics.mismatchBills.length > 0 ? 'rose' : 'emerald',
              icon: AlertTriangle,
            },
          ],
          strips: [
            {
              title: `3-Way Match Variance Inspector (${metrics.mismatchBills.length})`,
              description:
                metrics.mismatchBills.length > 0
                  ? `${metrics.mismatchBills[0].bill_no}: ${formatINR(metrics.mismatchBills[0].variance_amount)} variance vs GRN`
                  : 'No 3-way match variances detected.',
              accentClass: 'border-l-rose-600',
              titleClass: 'text-rose-700 dark:text-rose-400',
              actionLabel: 'Inspect Bill',
              actionPath: '/app/documents/extraction',
            },
            {
              title: `AI Replenishment Drafts (${metrics.pendingAi.length})`,
              description:
                metrics.pendingAi.length > 0
                  ? `${metrics.pendingAi[0].title} (${metrics.pendingAi[0].agent_code || 'AI_AGENT'})`
                  : 'No pending AI replenishment drafts.',
              accentClass: 'border-l-[#D4AF37]',
              titleClass: 'text-[#8A6A1F] dark:text-[#E5CC83]',
              actionLabel: 'Review Drafts',
              actionPath: '/app/ai/review-queue',
            },
          ],
          leftChart: {
            title: 'Low-Stock SKUs vs Reorder Point',
            unit: 'UNITS',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={lowStockChartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <Tooltip content={<DarkGlassTooltip isCurrency={false} />} />
                  <Bar dataKey="available" name="Available" fill="#14B8A6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="reorder" name="Reorder Point" fill="#C6A14A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
          rightChart: {
            title: 'Open Payables by Vendor',
            unit: 'INR',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={vendorPayablesData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                  <Tooltip content={<DarkGlassTooltip />} />
                  <Bar dataKey="value" fill="#64748B" radius={[4, 4, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
        };

      case 'WAREHOUSE':
        return {
          ctas: [
            { label: 'Open Shipments', path: '/app/delivery/shipments', variant: 'secondary', icon: Truck },
            { label: 'Post GRN', path: '/app/procurement/grn', variant: 'outline', icon: Package },
          ],
          kpis: [
            {
              label: 'Orders Awaiting Dispatch',
              value: String(metrics.ordersAwaitingDispatch.length),
              badge: `${db.pick_lists.filter((p) => p.status === 'OPEN').length} open pick lists`,
              badgeTone: metrics.ordersAwaitingDispatch.length > 0 ? 'amber' : 'emerald',
              icon: Truck,
            },
            {
              label: 'Pending Inward GRNs',
              value: String(metrics.draftGrns.length),
              badge: `${db.goods_receipts.length} total receipts`,
              badgeTone: metrics.draftGrns.length > 0 ? 'amber' : 'emerald',
              icon: Package,
            },
            {
              label: 'Low-Stock SKUs',
              value: String(metrics.lowStockItems.length),
              subValue: `/ ${db.items.length}`,
              badge: 'Below reorder threshold',
              badgeTone: metrics.lowStockItems.length > 0 ? 'rose' : 'emerald',
              icon: AlertTriangle,
            },
            {
              label: 'Total On-Hand Units',
              value: metrics.totalOnHandUnits.toLocaleString('en-IN'),
              badge: `${metrics.totalReservedUnits.toLocaleString('en-IN')} reserved`,
              badgeTone: 'slate',
              icon: CheckCircle2,
            },
          ],
          strips: [
            {
              title: `Sales Orders Ready for Pick & Dispatch (${metrics.ordersAwaitingDispatch.length})`,
              description:
                metrics.ordersAwaitingDispatch.length > 0
                  ? `${metrics.ordersAwaitingDispatch[0].order_no} (${metrics.ordersAwaitingDispatch[0].customer_name}) ready for dispatch`
                  : 'All approved orders have been dispatched.',
              accentClass: 'border-l-[#0F766E]',
              titleClass: 'text-[#0F766E] dark:text-teal-300',
              actionLabel: 'Pick Lists',
              actionPath: '/app/delivery/pick-lists',
            },
            {
              title: `Low-Stock Replenishment Alerts (${metrics.lowStockItems.length})`,
              description:
                metrics.lowStockItems.length > 0
                  ? `${metrics.lowStockItems.slice(0, 3).map((i) => i.sku).join(', ')} at or below reorder point`
                  : 'Warehouse stock healthy.',
              accentClass: 'border-l-[#D4AF37]',
              titleClass: 'text-[#8A6A1F] dark:text-[#E5CC83]',
              actionLabel: 'Check Balances',
              actionPath: '/app/inventory/items',
            },
          ],
          leftChart: {
            title: 'Stock On-Hand vs Reserved by Category',
            unit: 'UNITS',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryStockData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <Tooltip content={<DarkGlassTooltip isCurrency={false} />} />
                  <Bar dataKey="onHand" name="On Hand" fill="#14B8A6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="reserved" name="Reserved" fill="#C6A14A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
          rightChart: {
            title: 'Recent Stock Movements (IN vs OUT)',
            unit: 'UNITS',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stockMovementChartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <Tooltip content={<DarkGlassTooltip isCurrency={false} />} />
                  <Bar dataKey="value" fill="#64748B" radius={[4, 4, 0, 0]} maxBarSize={56} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
        };

      case 'FINANCE_MAKER':
        return {
          ctas: [
            { label: 'Upload Supplier Bill (AI OCR)', path: '/app/documents/library', variant: 'secondary', icon: FileText },
            { label: 'Record Receipt', path: '/app/sales/invoices', variant: 'outline', icon: Receipt },
          ],
          kpis: [
            {
              label: 'Unbilled / Draft Supplier Bills',
              value: String(metrics.draftBills.length),
              badge: `${db.supplier_invoices.length} total bills`,
              badgeTone: metrics.draftBills.length > 0 ? 'amber' : 'emerald',
              icon: FileText,
            },
            {
              label: 'Open Accounts Receivable',
              value: formatINR(metrics.totalOpenAr),
              badge: `${metrics.overdueInvoices.length} overdue`,
              badgeTone: metrics.overdueInvoices.length > 0 ? 'rose' : 'emerald',
              icon: IndianRupee,
            },
            {
              label: 'Bank Recon Variance',
              value: formatINR(metrics.bankVariance),
              badge: `${db.receipts.length} recorded receipts`,
              badgeTone: metrics.bankVariance > 0 ? 'amber' : 'emerald',
              icon: Landmark,
            },
            {
              label: 'Docs Awaiting AI OCR Review',
              value: String(metrics.openExtractionJobs.length),
              badge: 'WF03 Document AI',
              badgeTone: metrics.openExtractionJobs.length > 0 ? 'amber' : 'emerald',
              icon: Bot,
            },
          ],
          strips: [
            {
              title: `Document Extraction Review Queue (${metrics.openExtractionJobs.length})`,
              description:
                metrics.openExtractionJobs.length > 0
                  ? `${metrics.openExtractionJobs[0].file_name} (${Math.round(metrics.openExtractionJobs[0].confidence_score * 100)}% confidence)`
                  : 'All extracted supplier bills reviewed.',
              accentClass: 'border-l-[#0F766E]',
              titleClass: 'text-[#0F766E] dark:text-teal-300',
              actionLabel: 'Review Queue',
              actionPath: '/app/documents/extraction',
            },
            {
              title: `3-Way Match Exceptions (${metrics.mismatchBills.length})`,
              description:
                metrics.mismatchBills.length > 0
                  ? `${metrics.mismatchBills[0].bill_no}: ${formatINR(metrics.mismatchBills[0].variance_amount)} variance vs GRN`
                  : 'All supplier bills matched.',
              accentClass: 'border-l-rose-600',
              titleClass: 'text-rose-700 dark:text-rose-400',
              actionLabel: 'View Bills',
              actionPath: '/app/procurement/invoices',
            },
          ],
          leftChart: {
            title: 'AR Ageing Breakdown (Current vs Overdue)',
            unit: 'INR',
            render: () => (
              <DonutBreakdown
                data={[
                  { name: 'Current AR', amount: metrics.currentArTotal },
                  { name: 'Overdue AR', amount: metrics.overdueArTotal },
                  { name: 'Collected', amount: metrics.totalCollected },
                ]}
                isCurrency
              />
            ),
          },
          rightChart: {
            title: 'Invoiced vs Collected (MTD)',
            unit: 'INR',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={[
                    { name: 'Invoiced MTD', value: metrics.totalRevenue },
                    { name: 'Collected', value: metrics.totalCollected },
                    { name: 'Open AR', value: metrics.totalOpenAr },
                  ]}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                  <Tooltip content={<DarkGlassTooltip />} />
                  <Bar dataKey="value" fill="#14B8A6" radius={[4, 4, 0, 0]} maxBarSize={52} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
        };

      case 'FINANCE_APPROVER':
        return {
          ctas: [
            { label: 'Open Approval Inbox', path: '/app/workflows/inbox', variant: 'secondary', icon: CheckCircle2 },
            { label: 'Review AI Queue', path: '/app/ai/review-queue', variant: 'outline', icon: Bot },
          ],
          kpis: [
            {
              label: 'Cash & Bank Position',
              value: formatINR(metrics.cashBalance),
              badge: `${db.bank_accounts.length} active accounts`,
              badgeTone: 'emerald',
              icon: Landmark,
            },
            {
              label: 'Pending Maker-Checker Approvals',
              value: String(metrics.pendingApprovals.length),
              badge: 'Awaiting sign-off',
              badgeTone: metrics.pendingApprovals.length > 0 ? 'amber' : 'emerald',
              icon: Clock,
            },
            {
              label: 'Pending AI Agent Proposals',
              value: String(metrics.pendingAi.length),
              badge: 'L2 HITL Review Queue',
              badgeTone: metrics.pendingAi.length > 0 ? 'amber' : 'emerald',
              icon: Bot,
            },
            {
              label: 'Overdue Receivables',
              value: formatINR(metrics.overdueArTotal),
              badge: `${metrics.overdueInvoices.length} overdue invoices`,
              badgeTone: metrics.overdueInvoices.length > 0 ? 'rose' : 'emerald',
              icon: AlertTriangle,
            },
          ],
          strips: [
            {
              title: `Workflow Approval Inbox (${metrics.pendingApprovals.length})`,
              description:
                metrics.pendingApprovals.length > 0
                  ? `${metrics.pendingApprovals[0].entity_no} awaiting Maker-Checker sign-off`
                  : 'All Maker-Checker tasks processed.',
              accentClass: 'border-l-[#0F766E]',
              titleClass: 'text-[#0F766E] dark:text-teal-300',
              actionLabel: 'Approve',
              actionPath: '/app/workflows/inbox',
            },
            {
              title: `AI Human Review Queue (${metrics.pendingAi.length})`,
              description:
                metrics.pendingAi.length > 0
                  ? metrics.pendingAi[0].title
                  : 'All AI proposals reviewed.',
              accentClass: 'border-l-[#D4AF37]',
              titleClass: 'text-[#8A6A1F] dark:text-[#E5CC83]',
              actionLabel: 'Review',
              actionPath: '/app/ai/review-queue',
            },
            {
              title: `3-Way Match Variance (${metrics.mismatchBills.length})`,
              description:
                metrics.mismatchBills.length > 0
                  ? `${metrics.mismatchBills[0].bill_no}: ${formatINR(metrics.mismatchBills[0].variance_amount)} variance vs GRN`
                  : 'All supplier bills matched.',
              accentClass: 'border-l-rose-600',
              titleClass: 'text-rose-700 dark:text-rose-400',
              actionLabel: 'Inspect',
              actionPath: '/app/procurement/invoices',
            },
          ],
          leftChart: {
            title: 'Cash & AR/AP Liquidity Position',
            unit: 'INR',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={liquidityData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                  <Tooltip content={<DarkGlassTooltip />} />
                  <Bar dataKey="amount" fill="#14B8A6" radius={[4, 4, 0, 0]} maxBarSize={52} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
          rightChart: {
            title: 'O2C Collections Breakdown',
            unit: 'INR',
            render: () => <DonutBreakdown data={arPipelineData} isCurrency />,
          },
        };

      case 'AUDITOR':
        return {
          ctas: [
            { label: 'Full Audit Trail', path: '/app/admin/audit-logs', variant: 'primary', icon: ShieldCheck },
            { label: 'AI Run Logs', path: '/app/ai/runs', variant: 'outline', icon: Bot },
          ],
          kpis: [
            {
              label: 'Total Audit Events Logged',
              value: String(db.audit_events.length),
              badge: 'Append-only ledger',
              badgeTone: 'slate',
              icon: ShieldCheck,
            },
            {
              label: 'Completed AI Agent Runs',
              value: String(db.agent_runs.length),
              badge: `${db.agent_policies.filter((p) => p.is_enabled).length} active policies`,
              badgeTone: 'emerald',
              icon: Bot,
            },
            {
              label: 'Approved vs Rejected HITL',
              value: `${metrics.reviewedAiApproved} / ${metrics.reviewedAiRejected}`,
              badge: `${metrics.pendingAi.length} pending`,
              badgeTone: 'slate',
              icon: CheckCircle2,
            },
            {
              label: '3-Way Match Exceptions',
              value: String(metrics.mismatchBills.length),
              badge: metrics.mismatchBills.length > 0 ? 'Exception flagged' : 'Clean',
              badgeTone: metrics.mismatchBills.length > 0 ? 'rose' : 'emerald',
              icon: AlertTriangle,
            },
          ],
          strips: [
            {
              title: `Recent AI Agent Runs & Policy Checks (${db.agent_runs.length})`,
              description:
                db.agent_runs.length > 0
                  ? `${db.agent_runs[0].agent_code}: "${db.agent_runs[0].prompt.slice(0, 64)}"`
                  : 'No agent runs recorded yet.',
              accentClass: 'border-l-[#0F766E]',
              titleClass: 'text-[#0F766E] dark:text-teal-300',
              actionLabel: 'Inspect Runs',
              actionPath: '/app/ai/runs',
            },
            {
              title: `Immutable Audit Trail Feed (${db.audit_events.length})`,
              description:
                db.audit_events.length > 0
                  ? `${db.audit_events[0].action} • ${db.audit_events[0].entity_no} by ${db.audit_events[0].actor_name}`
                  : 'No audit events recorded.',
              accentClass: 'border-l-[#D4AF37]',
              titleClass: 'text-[#8A6A1F] dark:text-[#E5CC83]',
              actionLabel: 'Full Log',
              actionPath: '/app/admin/audit-logs',
            },
          ],
          leftChart: {
            title: 'Audit Events by Domain',
            unit: 'EVENTS',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={auditDomainData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <Tooltip content={<DarkGlassTooltip isCurrency={false} />} />
                  <Bar dataKey="value" fill="#64748B" radius={[4, 4, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
          rightChart: {
            title: 'AI Agent Autonomy Distribution (L0–L3)',
            unit: 'AGENTS',
            render: () => <DonutBreakdown data={autonomyDistData} isCurrency={false} />,
          },
        };

      case 'OWNER_ADMIN':
      default:
        return {
          ctas: [
            { label: 'O2C Quotations', path: '/app/sales/quotations', variant: 'secondary', icon: TrendingUp },
          ],
          kpis: [
            {
              label: 'Invoiced Revenue (MTD)',
              value: formatINR(metrics.totalRevenue),
              badge: `${db.sales_invoices.length} invoices • ${db.receipts.length} receipts`,
              badgeTone: 'emerald',
              icon: IndianRupee,
            },
            {
              label: 'Open Accounts Receivable',
              value: formatINR(metrics.totalOpenAr),
              badge: `${metrics.overdueInvoices.length} overdue (${metrics.overdueInvoices.map((i) => i.invoice_no).join(', ') || 'None'})`,
              badgeTone: metrics.overdueInvoices.length > 0 ? 'rose' : 'emerald',
              icon: AlertTriangle,
            },
            {
              label: 'Low-Stock Alerts',
              value: String(metrics.lowStockItems.length),
              subValue: `/ ${db.items.length} SKUs`,
              badge: 'At or below reorder threshold',
              badgeTone: metrics.lowStockItems.length > 0 ? 'amber' : 'emerald',
              icon: Package,
            },
            {
              label: 'Cash & Bank Position',
              value: formatINR(metrics.cashBalance),
              badge: `${metrics.pendingApprovals.length} workflow • ${metrics.pendingAi.length} AI pending`,
              badgeTone: 'slate',
              icon: CheckCircle2,
            },
          ],
          strips: [
            {
              title: `AI Review Queue (${metrics.pendingAi.length})`,
              description: metrics.pendingAi.length > 0 ? metrics.pendingAi[0].title : 'All AI proposals reviewed.',
              accentClass: 'border-l-[#D4AF37]',
              titleClass: 'text-[#8A6A1F] dark:text-[#E5CC83]',
              actionLabel: 'Review',
              actionPath: '/app/ai/review-queue',
            },
            {
              title: `3-Way Match Variance (${metrics.mismatchBills.length})`,
              description:
                metrics.mismatchBills.length > 0
                  ? `${metrics.mismatchBills[0].bill_no}: ${formatINR(metrics.mismatchBills[0].variance_amount)} variance vs GRN`
                  : 'All supplier bills matched.',
              accentClass: 'border-l-rose-600',
              titleClass: 'text-rose-700 dark:text-rose-400',
              actionLabel: 'Inspect',
              actionPath: '/app/documents/extraction',
            },
            {
              title: `Workflow Inbox (${metrics.pendingApprovals.length})`,
              description:
                metrics.pendingApprovals.length > 0
                  ? `${metrics.pendingApprovals[0].entity_no} awaiting Maker-Checker sign-off`
                  : 'No pending approvals.',
              accentClass: 'border-l-[#0F766E]',
              titleClass: 'text-[#0F766E] dark:text-teal-300',
              actionLabel: 'Approve',
              actionPath: '/app/workflows/inbox',
            },
          ],
          leftChart: {
            title: 'Inventory Valuation by Category (INR)',
            unit: 'WEIGHTED AVG',
            render: () => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryStockData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                  <Tooltip content={<DarkGlassTooltip />} cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }} />
                  <Bar dataKey="value" fill="#14B8A6" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            ),
          },
          rightChart: {
            title: 'O2C Receivables & Pipeline Breakdown',
            unit: 'INR',
            render: () => <DonutBreakdown data={arPipelineData} isCurrency />,
          },
        };
    }
  })();

  const badgeToneClass: Record<RoleKpi['badgeTone'], string> = {
    emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    amber: 'bg-[#C6A14A]/15 text-[#A98635] dark:text-[#E5CC83] border-[#C6A14A]/35',
    rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    slate: 'bg-hover text-muted border-line',
  };

  return (
    <div className="space-y-6">
      {capabilities.isReadOnly && (
        <div className="px-4 py-2.5 rounded-lg bg-obsidian-900 text-slate-200 border border-[#C6A14A]/30 flex items-center gap-2.5 text-xs">
          <Lock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
          <span>
            <strong className="text-white">Auditor Mode (Read-Only):</strong> All ledger, workflow, and AI execution logs are immutable.
          </span>
        </div>
      )}

      <PageHeader
        title={roleCfg.deskTitle}
        description={`${roleCfg.deskSubtitle} • ${metrics.activeTenant?.display_name || 'Aster Trading & Distribution'}`}
        badge={roleCfg.label}
        actions={
          <div className="flex gap-2">
            {roleView.ctas.map((cta) => {
              const Icon = cta.icon;
              return (
                <Button key={cta.label} variant={cta.variant} size="sm" onClick={() => onNavigate(cta.path)}>
                  <Icon className="w-4 h-4" /> {cta.label}
                </Button>
              );
            })}
          </div>
        }
      />

      {/* Uniform High-Craft KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {roleView.kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label}>
              <CardContent className="pt-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8A6A1F] dark:text-[#C6A14A]">
                    {kpi.label}
                  </span>
                  <Icon className="w-4 h-4 text-[#D4AF37]/70" />
                </div>
                <div className="text-[26px] leading-tight font-bold font-mono tabular-nums text-ink">
                  {kpi.value}
                  {kpi.subValue && <span className="text-sm font-normal text-muted ml-1">{kpi.subValue}</span>}
                </div>
                <div>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${badgeToneClass[kpi.badgeTone]}`}>
                    {kpi.badge}
                  </span>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Sleek Left-Accented Action Queue Strips */}
      <div className={`grid gap-5 ${roleView.strips.length === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'}`}>
        {roleView.strips.map((strip) => (
          <Card key={strip.title} className={`border-l-4 ${strip.accentClass}`}>
            <CardContent className="pt-4 pb-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className={`text-[11px] font-mono font-semibold uppercase tracking-wider ${strip.titleClass}`}>
                  {strip.title}
                </div>
                <p className="text-xs text-muted mt-1 truncate">{strip.description}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => onNavigate(strip.actionPath)}>
                {strip.actionLabel} <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Role-Specific Cohesive Charts */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader>
            <CardTitle>{roleView.leftChart.title}</CardTitle>
            <span className="text-[11px] font-mono text-muted">{roleView.leftChart.unit}</span>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">{roleView.leftChart.render()}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{roleView.rightChart.title}</CardTitle>
            <span className="text-[11px] font-mono text-muted">{roleView.rightChart.unit}</span>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">{roleView.rightChart.render()}</div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Immutable Audit Feed */}
      <Card>
        <CardHeader>
          <CardTitle>Recent Immutable Audit Trail</CardTitle>
          {role === 'OWNER_ADMIN' || role === 'FINANCE_APPROVER' || role === 'AUDITOR' ? (
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/app/admin/audit-logs')}>
              View All
            </Button>
          ) : (
            <span className="text-[11px] font-mono text-muted">READ-ONLY FEED</span>
          )}
        </CardHeader>
        <CardContent className="p-3 space-y-2">
          {db.audit_events.slice(0, 6).map((ev) => (
            <div
              key={ev.id}
              className="px-4 py-3 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-row border border-line text-ink"
            >
              <div className="flex items-center gap-3 min-w-0">
                <StatusBadge status={ev.action} />
                <span className="font-mono font-semibold text-ink">{ev.entity_no}</span>
                <span className="text-muted truncate">{ev.details}</span>
              </div>
              <div className="text-muted shrink-0 flex items-center gap-2 font-mono text-[11px]">
                <span>{ev.actor_name}</span>
                <span>•</span>
                <span>{formatDateTimeIN(ev.created_at)}</span>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};

export const TasksPage: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { db } = useApp();
  const pendingApprovals = db.approval_tasks.filter((t) => t.status === 'PENDING');
  const pendingAi = db.agent_approvals.filter((a) => a.status === 'PENDING');
  const openPickLists = db.pick_lists.filter((p) => p.status === 'OPEN');

  return (
    <div className="space-y-6">
      <PageHeader title="My Tasks & Operational Alerts" description="Unified action queue across Workflows, Warehouse Pick Lists, and AI Proposals" />
      <div className="grid lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#C6A14A]" /> Workflow Approvals ({pendingApprovals.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {pendingApprovals.map((t) => (
              <div key={t.id} className="p-3 rounded-lg bg-elevated border border-line text-xs space-y-1.5">
                <div className="font-semibold text-ink">{t.title}</div>
                <div className="text-muted font-mono">Initiated by {t.initiator_name} • {formatINR(t.amount)}</div>
                <Button size="sm" variant="outline" onClick={() => onNavigate('/app/workflows/inbox')}>Open Inbox</Button>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#14B8A6]" /> AI Review Queue ({pendingAi.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {pendingAi.map((a) => (
              <div key={a.id} className="p-3 rounded-lg bg-elevated border border-line text-xs space-y-1.5">
                <div className="font-semibold text-ink">{a.title}</div>
                <div className="text-muted font-mono">{a.agent_code} • Est. {formatINR(a.estimated_amount)}</div>
                <Button size="sm" variant="outline" onClick={() => onNavigate('/app/ai/review-queue')}>Review Proposal</Button>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Package className="w-4 h-4 text-muted" /> Open Pick Lists ({openPickLists.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {openPickLists.map((p) => (
              <div key={p.id} className="p-3 rounded-lg bg-elevated border border-line text-xs space-y-1.5">
                <div className="font-semibold font-mono text-ink">{p.pick_no} → {p.order_no}</div>
                <div className="text-muted">Assigned: {p.assigned_to}</div>
                <Button size="sm" variant="outline" onClick={() => onNavigate('/app/delivery/pick-lists')}>Open Pick Lists</Button>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
