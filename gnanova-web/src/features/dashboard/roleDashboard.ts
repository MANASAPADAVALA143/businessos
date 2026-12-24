import { formatActionLabel, formatINRCompact, formatNumber } from '@/lib/utils';
import type { DemoDatabase, LeadStage } from '@/types';

export type DashboardPersona =
  | 'owner'
  | 'salesperson'
  | 'sales_manager'
  | 'procurement_manager'
  | 'warehouse_manager'
  | 'finance_manager'
  | 'hr_manager'
  | 'employee'
  | 'approver'
  | 'auditor'
  | 'custom';

export type IconKey =
  | 'revenue'
  | 'orders'
  | 'rupee'
  | 'boxes'
  | 'shield'
  | 'receipt'
  | 'leads'
  | 'quotes'
  | 'customers'
  | 'vendors'
  | 'warehouse'
  | 'users'
  | 'leave'
  | 'briefcase'
  | 'docs'
  | 'activity';

export interface DashboardAction {
  label: string;
  to: string;
  variant: 'primary' | 'secondary';
  icon: IconKey;
  badge?: number;
}

export interface DashboardKpi {
  label: string;
  value: string;
  valueTitle?: string;
  sublabel: string;
  icon: IconKey;
  to?: string;
}

export interface FlowStage {
  label: string;
  count: number;
  valueText: string;
  icon: IconKey;
  to: string;
}

export interface BarChartConfig {
  title: string;
  subtitle: string;
  primaryLabel: string;
  secondaryLabel?: string;
  isCurrency: boolean;
  data: { label: string; primary: number; secondary?: number }[];
  emptyTitle: string;
  emptyDesc: string;
  emptyCta?: string;
  emptyTo?: string;
}

export interface PieChartConfig {
  title: string;
  subtitle: string;
  centerLabel: string;
  centerValue: string;
  isCurrency: boolean;
  slices: { name: string; value: number; pct: number; color: string }[];
  emptyTitle: string;
  emptyDesc: string;
  emptyCta?: string;
  emptyTo?: string;
}

export interface WidgetRow {
  id: string;
  primary: string;
  secondary: string;
  value?: string;
  tone?: 'danger' | 'warning' | 'neutral';
  actionLabel?: string;
  actionTo?: string;
  dot?: boolean;
}

export interface DashboardWidget {
  title: string;
  actionLabel?: string;
  actionTo?: string;
  emptyText: string;
  rows: WidgetRow[];
}

export interface RoleDashboardSpec {
  persona: DashboardPersona;
  subtitle: string;
  actions: DashboardAction[];
  kpis: DashboardKpi[];
  flowTitle: string;
  flowStages: FlowStage[];
  barChart?: BarChartConfig;
  pieChart?: PieChartConfig;
  widgets: DashboardWidget[];
}

const CHART_PALETTE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

const LEAD_STAGES: LeadStage[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'];

export function resolveDashboardPersona(
  isOwner: boolean,
  roleCodes: string[],
  hasPermission: (key: string) => boolean,
): DashboardPersona {
  if (isOwner || roleCodes.includes('owner')) return 'owner';
  const priority: DashboardPersona[] = [
    'sales_manager',
    'salesperson',
    'procurement_manager',
    'warehouse_manager',
    'finance_manager',
    'hr_manager',
    'approver',
    'auditor',
    'employee',
  ];
  for (const code of priority) {
    if (roleCodes.includes(code)) return code;
  }
  if (hasPermission('audit.read') && hasPermission('finance.read')) return 'auditor';
  if (hasPermission('finance.read') && hasPermission('invoices.read')) return 'finance_manager';
  if (hasPermission('sales.read') && hasPermission('sales_orders.read')) return 'sales_manager';
  if (hasPermission('sales.read')) return 'salesperson';
  if (hasPermission('procurement.read')) return 'procurement_manager';
  if (hasPermission('inventory.read')) return 'warehouse_manager';
  if (hasPermission('hr.employees.manage') || hasPermission('hr.payroll.review')) return 'hr_manager';
  if (hasPermission('workflows.act')) return 'approver';
  if (hasPermission('hr.leave.read')) return 'employee';
  return 'custom';
}

function buildPieSlices(
  entries: { name: string; value: number }[],
  limit = 4,
): { name: string; value: number; pct: number; color: string }[] {
  const nonZero = entries.filter((e) => e.value > 0).sort((a, b) => b.value - a.value);
  const total = nonZero.reduce((s, e) => s + e.value, 0);
  if (total <= 0) return [];
  const top = nonZero.slice(0, limit);
  const rest = nonZero.slice(limit).reduce((s, e) => s + e.value, 0);
  const merged = rest > 0 ? [...top, { name: 'Other', value: rest }] : top;
  return merged.map((item, idx) => ({
    ...item,
    pct: Math.round((item.value / total) * 100),
    color: CHART_PALETTE[idx % CHART_PALETTE.length],
  }));
}

function buildInventoryPie(data: DemoDatabase, canViewInventory: boolean): PieChartConfig | undefined {
  if (!canViewInventory) return undefined;
  const invValue = data.products.reduce((sum, p) => sum + p.onHand * p.unitCost, 0);
  const catTotals = new Map<string, number>();
  for (const p of data.products) {
    const val = p.onHand * p.unitCost;
    if (val > 0) catTotals.set(p.category, (catTotals.get(p.category) ?? 0) + val);
  }
  return {
    title: 'Inventory Value by Category',
    subtitle: `Live from ${data.products.length} products`,
    centerLabel: 'Total',
    centerValue: formatINRCompact(invValue),
    isCurrency: true,
    slices: buildPieSlices(Array.from(catTotals.entries()).map(([name, value]) => ({ name, value }))),
    emptyTitle: 'No stocked inventory yet',
    emptyDesc: 'Add products and post opening stock movements to see valuation.',
    emptyCta: 'Go to Products',
    emptyTo: '/inventory/products',
  };
}

function buildInvoicedBar(data: DemoDatabase, canWriteSales: boolean): BarChartConfig {
  const monthMap = new Map<string, { label: string; primary: number; secondary: number }>();
  for (const inv of data.invoices) {
    const m = inv.date ? inv.date.slice(0, 7) : 'Unknown';
    const cur = monthMap.get(m) ?? { label: m, primary: 0, secondary: 0 };
    cur.primary += inv.total;
    cur.secondary += inv.paid;
    monthMap.set(m, cur);
  }
  return {
    title: 'Invoiced vs. Collected',
    subtitle: 'Grouped live from posted invoices',
    primaryLabel: 'Invoiced',
    secondaryLabel: 'Collected',
    isCurrency: true,
    data: Array.from(monthMap.values()).sort((a, b) => a.label.localeCompare(b.label)),
    emptyTitle: 'No invoices recorded yet',
    emptyDesc: 'Once sales invoices are posted, monthly revenue and collections chart here automatically.',
    emptyCta: canWriteSales ? 'Start with a Lead' : undefined,
    emptyTo: canWriteSales ? '/sales/leads' : undefined,
  };
}

function buildLowStockWidget(data: DemoDatabase, to = '/inventory/products'): DashboardWidget {
  const lowStock = data.products
    .filter((p) => p.reorderPoint > 0 && p.available <= p.reorderPoint)
    .map((p) => ({ ...p, ratio: Math.max(0, Math.min(1, p.available / p.reorderPoint)) }))
    .sort((a, b) => a.ratio - b.ratio);
  return {
    title: 'Low-Stock Alerts',
    actionLabel: 'View all',
    actionTo: to,
    emptyText: 'No low-stock alerts.',
    rows: lowStock.slice(0, 6).map((p) => ({
      id: p.sku,
      primary: p.name,
      secondary: `${p.sku} · ${p.warehouse}`,
      value: `${p.available} / ${p.reorderPoint}`,
      tone: 'danger',
    })),
  };
}

function buildApprovalsWidget(data: DemoDatabase): DashboardWidget {
  const pending = data.approvals.filter((a) => a.status === 'PENDING');
  return {
    title: 'Pending Approvals',
    actionLabel: 'Open queue',
    actionTo: '/approvals',
    emptyText: 'No pending approvals.',
    rows: pending.slice(0, 6).map((a) => ({
      id: a.id,
      primary: `${a.type} · ${a.ref}`,
      secondary: a.reason,
      actionLabel: 'Review',
      actionTo: '/approvals',
    })),
  };
}

export function buildRoleDashboard(
  persona: DashboardPersona,
  data: DemoDatabase,
  hasPermission: (key: string) => boolean,
): RoleDashboardSpec {
  const totalRevenue = data.invoices.reduce((s, i) => s + i.total, 0);
  const totalCollected = data.invoices.reduce((s, i) => s + i.paid, 0);
  const collectionRate = totalRevenue > 0 ? Math.round((totalCollected / totalRevenue) * 100) : 0;
  const outstandingAR = data.invoices.reduce((s, i) => s + i.balance, 0);
  const invValue = data.products.reduce((s, p) => s + p.onHand * p.unitCost, 0);
  const pendingApprovals = data.approvals.filter((a) => a.status === 'PENDING');
  const overdueInvoices = data.invoices.filter((i) => i.status === 'OVERDUE');
  const openPOs = data.purchaseOrders.filter((p) => p.status === 'OPEN');
  const lowStockCount = data.products.filter((p) => p.reorderPoint > 0 && p.available <= p.reorderPoint).length;

  // 1. SALESPERSON — Blueprint Sec 3.2-3.3 & Master Prompt Part 2 Sec 11-16
  // Pipeline, Opportunities, Follow-ups (due/overdue), Quotations, Customers & Catalog
  if (persona === 'salesperson') {
    const opportunities = data.opportunities ?? [];
    const followUps = data.followUps ?? [];
    const openLeads = data.leads.filter((l) => l.status !== 'WON' && l.status !== 'LOST');
    const qualifiedLeads = data.leads.filter((l) => ['QUALIFIED', 'PROPOSAL', 'WON'].includes(l.status));
    const openOpps = opportunities.filter((o) => o.stage !== 'WON' && o.stage !== 'LOST');
    const wonOpps = opportunities.filter((o) => o.stage === 'WON');
    const lostOpps = opportunities.filter((o) => o.stage === 'LOST');
    const wonLeads = data.leads.filter((l) => l.status === 'WON');
    const lostLeads = data.leads.filter((l) => l.status === 'LOST');

    const hasOpps = opportunities.length > 0;
    const pipelineValue = hasOpps
      ? openOpps.reduce((s, o) => s + o.amount, 0)
      : openLeads.reduce((s, l) => s + l.value, 0);
    const openCount = hasOpps ? openOpps.length : openLeads.length;
    const wonCount = hasOpps ? wonOpps.length : wonLeads.length;
    const lostCount = hasOpps ? lostOpps.length : lostLeads.length;
    const totalForRate = hasOpps ? opportunities.length : data.leads.length;
    const winRate = totalForRate > 0 ? Math.round((wonCount / totalForRate) * 100) : 0;

    const pendingFollowUps = followUps.filter((f) => f.status === 'PENDING');
    const overdueFollowUps = pendingFollowUps.filter((f) => f.isOverdue);
    const todayStr = new Date().toISOString().slice(0, 10);
    const fallbackLeadFollowUps = openLeads.filter((l) => l.nextFollowUp !== '—');
    const fallbackOverdue = fallbackLeadFollowUps.filter((l) => l.nextFollowUp < todayStr);
    const dueCount = followUps.length > 0 ? pendingFollowUps.length : fallbackLeadFollowUps.length;
    const overdueCount = followUps.length > 0 ? overdueFollowUps.length : fallbackOverdue.length;

    const quoteTotal = data.quotations.reduce((s, q) => s + q.total, 0);
    const draftQuotes = data.quotations.filter((q) => q.status === 'DRAFT').length;
    const approvedQuotes = data.quotations.filter((q) => q.status === 'APPROVED').length;
    const openQuotes = data.quotations.filter((q) => q.status !== 'CONVERTED');

    const quoteStatusTotals = new Map<string, number>();
    for (const q of data.quotations) {
      quoteStatusTotals.set(q.status, (quoteStatusTotals.get(q.status) ?? 0) + (q.total || 1));
    }

    const oppStages = ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON'] as const;
    const stageChartData = hasOpps
      ? (['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const)
          .map((stage) => ({
            label: stage,
            primary: opportunities.filter((o) => o.stage === stage).reduce((s, o) => s + o.amount, 0),
          }))
          .filter((d) => d.primary > 0)
      : LEAD_STAGES.map((stage) => ({
          label: stage,
          primary: data.leads.filter((l) => l.status === stage).reduce((s, l) => s + l.value, 0),
        })).filter((d) => d.primary > 0);

    const sortedFollowUps = [...pendingFollowUps].sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      return a.dueDate.localeCompare(b.dueDate);
    });

    const priorityLeads = [...openLeads]
      .sort((a, b) => {
        const priRank = { High: 0, Medium: 1, Low: 2 }[a.priority] - { High: 0, Medium: 1, Low: 2 }[b.priority];
        if (priRank !== 0) return priRank;
        return b.value - a.value;
      })
      .slice(0, 6);

    return {
      persona,
      subtitle: 'Salesperson Workspace · Pipeline, Follow-ups & Quotations',
      actions: [
        ...(hasPermission('sales.write') ? [{ label: 'New Lead', to: '/sales/leads', variant: 'primary' as const, icon: 'leads' as const }] : []),
        { label: 'Follow-ups', to: '/sales/follow-ups', variant: 'secondary', icon: 'leave', badge: overdueCount },
        ...(hasPermission('quotations.read') ? [{ label: 'Quotations', to: '/sales/quotations', variant: 'secondary' as const, icon: 'quotes' as const }] : []),
      ],
      kpis: [
        {
          label: 'Pipeline Value',
          value: formatINRCompact(pipelineValue),
          sublabel: `${openCount} open ${hasOpps ? 'opportunities' : 'leads'}`,
          icon: 'revenue',
          to: '/sales/opportunities',
        },
        {
          label: 'Leads & Qualified',
          value: formatNumber(data.leads.length),
          sublabel: `${qualifiedLeads.length} qualified`,
          icon: 'leads',
          to: '/sales/leads',
        },
        {
          label: 'Follow-ups Due',
          value: formatNumber(dueCount),
          sublabel: `${overdueCount} overdue`,
          icon: 'leave',
          to: '/sales/follow-ups',
        },
        {
          label: 'Quotations',
          value: formatINRCompact(quoteTotal),
          sublabel: `${draftQuotes} draft · ${approvedQuotes} approved`,
          icon: 'quotes',
          to: '/sales/quotations',
        },
        {
          label: 'Win Rate',
          value: `${winRate}%`,
          sublabel: `${wonCount} won · ${lostCount} lost`,
          icon: 'orders',
          to: '/sales/opportunities',
        },
        {
          label: 'Customers',
          value: formatNumber(data.customers.length),
          sublabel: `${data.products.length} catalog SKUs`,
          icon: 'customers',
          to: '/sales/customers',
        },
      ],
      flowTitle: hasOpps ? 'Opportunity Pipeline (Est. Value)' : 'Sales Funnel',
      flowStages: hasOpps
        ? oppStages.map((stage) => {
            const items = opportunities.filter((o) => o.stage === stage);
            return {
              label: stage.charAt(0) + stage.slice(1).toLowerCase(),
              count: items.length,
              valueText: formatINRCompact(items.reduce((s, o) => s + o.amount, 0)),
              icon: stage === 'WON' ? 'revenue' : 'leads',
              to: '/sales/opportunities',
            };
          })
        : (['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON'] as LeadStage[]).map((stage) => {
            const items = data.leads.filter((l) => l.status === stage);
            return {
              label: stage.charAt(0) + stage.slice(1).toLowerCase(),
              count: items.length,
              valueText: formatINRCompact(items.reduce((s, l) => s + l.value, 0)),
              icon: stage === 'WON' ? 'revenue' : 'leads',
              to: stage === 'NEW' || stage === 'CONTACTED' ? '/sales/leads' : '/sales/opportunities',
            };
          }),
      barChart: {
        title: 'Pipeline Value by Stage',
        subtitle: hasOpps
          ? `Estimated deal value across ${opportunities.length} opportunities`
          : `Live across ${data.leads.length} leads`,
        primaryLabel: 'Pipeline Value',
        isCurrency: true,
        data: stageChartData,
        emptyTitle: 'No deals in pipeline yet',
        emptyDesc: 'Add your first lead or opportunity to track stage-by-stage value.',
        emptyCta: hasPermission('sales.write') ? 'Add First Lead' : undefined,
        emptyTo: '/sales/leads',
      },
      pieChart: {
        title: 'Quotations by Status',
        subtitle: `Live from ${data.quotations.length} quotations`,
        centerLabel: 'Quoted',
        centerValue: formatINRCompact(quoteTotal),
        isCurrency: true,
        slices: buildPieSlices(Array.from(quoteStatusTotals.entries()).map(([name, value]) => ({ name, value }))),
        emptyTitle: 'No quotations created yet',
        emptyDesc: 'Prepare draft quotations for qualified customers.',
        emptyCta: 'Open Quotations',
        emptyTo: '/sales/quotations',
      },
      widgets: [
        {
          title: 'Follow-ups Due & Overdue',
          actionLabel: 'All follow-ups',
          actionTo: '/sales/follow-ups',
          emptyText: 'No pending follow-ups.',
          rows: (sortedFollowUps.length > 0
            ? sortedFollowUps.slice(0, 6).map((f) => ({
                id: f.id,
                primary: f.title,
                secondary: `${f.channel} · ${f.priority} · Due ${f.dueDate}`,
                value: f.isOverdue ? 'OVERDUE' : f.dueDate,
                tone: (f.isOverdue ? 'danger' : 'neutral') as 'danger' | 'neutral',
              }))
            : priorityLeads.map((l) => ({
                id: l.id,
                primary: l.company,
                secondary: `${l.contact || l.source} · ${l.status}`,
                value: l.nextFollowUp !== '—' ? l.nextFollowUp : formatINRCompact(l.value),
                tone: (l.priority === 'High' ? 'warning' : 'neutral') as 'warning' | 'neutral',
              }))),
        },
        {
          title: 'Open Quotations',
          actionLabel: 'View all',
          actionTo: '/sales/quotations',
          emptyText: 'No open quotations.',
          rows: openQuotes.slice(0, 6).map((q) => ({
            id: q.id,
            primary: `${q.id} · ${q.customer}`,
            secondary: `${q.date} · ${q.status}`,
            value: formatINRCompact(q.total),
          })),
        },
        {
          title: 'Priority Leads & Opportunities',
          actionLabel: 'View leads',
          actionTo: '/sales/leads',
          emptyText: 'No open leads.',
          rows: (openOpps.length > 0
            ? openOpps.slice(0, 6).map((o) => ({
                id: o.id,
                primary: `${o.title} · ${o.customer}`,
                secondary: `${o.stage} · ${o.probability}% prob · Close ${o.expectedCloseDate}`,
                value: formatINRCompact(o.amount),
              }))
            : priorityLeads.map((l) => ({
                id: l.id,
                primary: l.company,
                secondary: `${l.contact || l.source} · ${l.status}`,
                value: formatINRCompact(l.value),
                tone: (l.priority === 'High' ? 'warning' : 'neutral') as 'warning' | 'neutral',
              }))),
        },
      ],
    };
  }

  // 2. SALES — Master Prompt Part 2 Sec 11-18 + Blueprint Order-to-Cash
  // Leads, Opportunities, Follow-ups, Quotations, Orders, Revenue & Customer Intelligence
  if (persona === 'sales_manager') {
    const opportunities = data.opportunities ?? [];
    const followUps = data.followUps ?? [];
    const openLeads = data.leads.filter((l) => l.status !== 'WON' && l.status !== 'LOST');
    const qualifiedLeads = data.leads.filter((l) => ['QUALIFIED', 'PROPOSAL', 'WON'].includes(l.status));
    const openOpps = opportunities.filter((o) => o.stage !== 'WON' && o.stage !== 'LOST');
    const hasOpps = opportunities.length > 0;
    const openPipeline = hasOpps
      ? openOpps.reduce((s, o) => s + o.amount, 0)
      : openLeads.reduce((s, l) => s + l.value, 0);
    const pendingFollowUps = followUps.filter((f) => f.status === 'PENDING');
    const overdueFollowUps = pendingFollowUps.filter((f) => f.isOverdue);
    const sortedFollowUps = [...pendingFollowUps].sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      return a.dueDate.localeCompare(b.dueDate);
    });
    const topCustomers = [...data.customers].sort((a, b) => b.totalPurchases - a.totalPurchases);
    const stageChartData = hasOpps
      ? (['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const)
          .map((stage) => ({
            label: stage,
            primary: opportunities.filter((o) => o.stage === stage).reduce((s, o) => s + o.amount, 0),
          }))
          .filter((d) => d.primary > 0)
      : LEAD_STAGES.map((stage) => ({
          label: stage,
          primary: data.leads.filter((l) => l.status === stage).reduce((s, l) => s + l.value, 0),
        })).filter((d) => d.primary > 0);
    const quoteStatusTotals = new Map<string, number>();
    for (const q of data.quotations) {
      quoteStatusTotals.set(q.status, (quoteStatusTotals.get(q.status) ?? 0) + (q.total || 1));
    }
    const quoteTotal = data.quotations.reduce((s, q) => s + q.total, 0);

    return {
      persona,
      subtitle: 'Sales Workspace · Pipeline, Follow-ups, Quotations & Order-to-Cash',
      actions: [
        { label: 'New Lead', to: '/sales/leads', variant: 'primary', icon: 'leads' },
        { label: 'Follow-ups', to: '/sales/follow-ups', variant: 'secondary', icon: 'leave', badge: overdueFollowUps.length },
        { label: 'Quotations', to: '/sales/quotations', variant: 'secondary', icon: 'quotes' },
        { label: 'Sales Orders', to: '/sales/orders', variant: 'secondary', icon: 'orders' },
      ],
      kpis: [
        { label: 'Pipeline Value', value: formatINRCompact(openPipeline), sublabel: `${hasOpps ? openOpps.length : openLeads.length} open · ${qualifiedLeads.length} qualified`, icon: 'leads', to: '/sales/opportunities' },
        { label: 'Follow-ups Due', value: formatNumber(pendingFollowUps.length), sublabel: `${overdueFollowUps.length} overdue`, icon: 'leave', to: '/sales/follow-ups' },
        { label: 'Quotations', value: formatINRCompact(quoteTotal), sublabel: `${data.quotations.length} quotes (${data.quotations.filter((q) => q.status === 'DRAFT').length} draft)`, icon: 'quotes', to: '/sales/quotations' },
        { label: 'Sales Orders', value: formatNumber(data.salesOrders.length), sublabel: `${data.salesOrders.filter((o) => o.status === 'APPROVED').length} confirmed`, icon: 'orders', to: '/sales/orders' },
        { label: 'Invoiced Revenue', value: formatINRCompact(totalRevenue), sublabel: `${collectionRate}% collected`, icon: 'revenue', to: '/sales/invoices' },
        { label: 'Outstanding AR', value: formatINRCompact(outstandingAR), sublabel: `${overdueInvoices.length} overdue invoices`, icon: 'rupee', to: '/sales/invoices' },
      ],
      flowTitle: 'Quote-to-Cash Flow',
      flowStages: [
        { label: 'Leads', count: data.leads.length, valueText: formatINRCompact(data.leads.reduce((s, l) => s + l.value, 0)), icon: 'leads', to: '/sales/leads' },
        { label: 'Quotations', count: data.quotations.length, valueText: formatINRCompact(quoteTotal), icon: 'quotes', to: '/sales/quotations' },
        { label: 'Sales Orders', count: data.salesOrders.length, valueText: formatINRCompact(data.salesOrders.reduce((s, o) => s + o.total, 0)), icon: 'orders', to: '/sales/orders' },
        { label: 'Invoices', count: data.invoices.length, valueText: formatINRCompact(totalRevenue), icon: 'receipt', to: '/sales/invoices' },
        { label: 'Collected', count: data.invoices.filter((i) => i.paid > 0).length, valueText: formatINRCompact(totalCollected), icon: 'rupee', to: '/sales/invoices' },
      ],
      barChart: {
        title: 'Pipeline Value by Stage',
        subtitle: hasOpps
          ? `Estimated deal value across ${opportunities.length} opportunities`
          : `Live across ${data.leads.length} leads`,
        primaryLabel: 'Pipeline Value',
        isCurrency: true,
        data: stageChartData,
        emptyTitle: 'No deals in pipeline yet',
        emptyDesc: 'Add your first lead or opportunity to track stage-by-stage value.',
        emptyCta: 'Add Lead',
        emptyTo: '/sales/leads',
      },
      pieChart: {
        title: 'Quotations by Status',
        subtitle: `Live from ${data.quotations.length} quotations`,
        centerLabel: 'Quoted',
        centerValue: formatINRCompact(quoteTotal),
        isCurrency: true,
        slices: buildPieSlices(Array.from(quoteStatusTotals.entries()).map(([name, value]) => ({ name, value }))),
        emptyTitle: 'No quotations created yet',
        emptyDesc: 'Prepare draft quotations for qualified customers.',
        emptyCta: 'Open Quotations',
        emptyTo: '/sales/quotations',
      },
      widgets: [
        {
          title: 'Follow-ups Due & Overdue',
          actionLabel: 'All follow-ups',
          actionTo: '/sales/follow-ups',
          emptyText: 'No pending follow-ups.',
          rows: sortedFollowUps.slice(0, 6).map((f) => ({
            id: f.id,
            primary: f.title,
            secondary: `${f.channel} · ${f.priority} · Due ${f.dueDate}`,
            value: f.isOverdue ? 'OVERDUE' : f.dueDate,
            tone: f.isOverdue ? 'danger' : 'neutral',
          })),
        },
        {
          title: 'Top Customers by Revenue',
          actionLabel: 'Intelligence',
          actionTo: '/sales/intelligence',
          emptyText: 'No customer revenue yet.',
          rows: topCustomers.slice(0, 6).map((c) => ({
            id: c.id,
            primary: c.name,
            secondary: `${c.classification} · ${c.overdueDays > 0 ? `${c.overdueDays}d overdue` : c.status}`,
            value: formatINRCompact(c.totalPurchases),
            tone: c.overdueDays > 0 ? 'warning' : 'neutral',
          })),
        },
        {
          title: 'Open Quotations',
          actionLabel: 'Quotations',
          actionTo: '/sales/quotations',
          emptyText: 'No open quotations.',
          rows: data.quotations.filter((q) => q.status !== 'CONVERTED').slice(0, 6).map((q) => ({
            id: q.id,
            primary: `${q.id} · ${q.customer}`,
            secondary: `${q.date} · ${q.status}`,
            value: formatINRCompact(q.total),
          })),
        },
      ],
    };
  }

  // 3. PROCUREMENT MANAGER — PRs, Vendors, POs, GRNs & Reordering
  if (persona === 'procurement_manager') {
    const submittedPRs = data.purchaseRequests.filter((p) => p.status === 'SUBMITTED' || p.status === 'DRAFT');
    const openPoValue = openPOs.reduce((s, p) => s + p.total, 0);
    const totalPayable = data.vendors.reduce((s, v) => s + v.payable, 0);
    const spendByVendor = new Map<string, number>();
    for (const po of data.purchaseOrders) {
      spendByVendor.set(po.vendor, (spendByVendor.get(po.vendor) ?? 0) + po.total);
    }
    return {
      persona,
      subtitle: 'Procurement Desk · Requisitions, Vendors, POs & Receiving',
      actions: [
        { label: 'New Requisition', to: '/procurement', variant: 'primary', icon: 'receipt' },
        { label: 'Purchase Orders', to: '/procurement/orders', variant: 'secondary', icon: 'orders' },
        { label: 'Approvals', to: '/approvals', variant: 'secondary', icon: 'shield', badge: pendingApprovals.length },
      ],
      kpis: [
        { label: 'Open POs', value: formatNumber(openPOs.length), sublabel: `${formatINRCompact(openPoValue)} committed`, icon: 'orders', to: '/procurement/orders' },
        { label: 'Purchase Requests', value: formatNumber(data.purchaseRequests.length), sublabel: `${submittedPRs.length} pending action`, icon: 'receipt', to: '/procurement' },
        { label: 'Goods Receipts', value: formatNumber(data.goodsReceipts.length), sublabel: `${data.goodsReceipts.filter((g) => g.status === 'NEEDS_REVIEW').length} needs review`, icon: 'boxes', to: '/procurement/grn' },
        { label: 'Active Vendors', value: formatNumber(data.vendors.length), sublabel: `${formatINRCompact(totalPayable)} payable`, icon: 'vendors', to: '/procurement/vendors' },
        { label: 'Low-Stock SKUs', value: formatNumber(lowStockCount), sublabel: 'Reorder candidates', icon: 'warehouse', to: '/inventory/products' },
        { label: 'Pending Approvals', value: formatNumber(pendingApprovals.length), sublabel: 'Procurement queue', icon: 'shield', to: '/approvals' },
      ],
      flowTitle: 'Procure-to-Stock Flow',
      flowStages: [
        { label: 'Requisitions', count: data.purchaseRequests.length, valueText: formatINRCompact(data.purchaseRequests.reduce((s, r) => s + r.estTotal, 0)), icon: 'receipt', to: '/procurement' },
        { label: 'Purchase Orders', count: data.purchaseOrders.length, valueText: formatINRCompact(data.purchaseOrders.reduce((s, p) => s + p.total, 0)), icon: 'orders', to: '/procurement/orders' },
        { label: 'Goods Receipts', count: data.goodsReceipts.length, valueText: `${data.goodsReceipts.reduce((s, g) => s + g.qtyReceived, 0)} units`, icon: 'boxes', to: '/procurement/grn' },
        { label: 'Stock Value', count: data.products.length, valueText: formatINRCompact(invValue), icon: 'warehouse', to: '/inventory/products' },
      ],
      barChart: {
        title: 'PO Spend by Vendor',
        subtitle: `Across ${data.purchaseOrders.length} purchase orders`,
        primaryLabel: 'PO Value',
        isCurrency: true,
        data: Array.from(spendByVendor.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([label, primary]) => ({ label, primary })),
        emptyTitle: 'No purchase orders yet',
        emptyDesc: 'Raise a purchase requisition or PO to track vendor spend.',
        emptyCta: 'Go to Procurement',
        emptyTo: '/procurement',
      },
      pieChart: buildInventoryPie(data, true),
      widgets: [
        buildLowStockWidget(data),
        {
          title: 'Open Purchase Orders',
          actionLabel: 'All POs',
          actionTo: '/procurement/orders',
          emptyText: 'No open purchase orders.',
          rows: openPOs.slice(0, 6).map((po) => ({
            id: po.id,
            primary: `${po.id} · ${po.vendor}`,
            secondary: `Expected ${po.expected} · GRN ${po.grnStatus}`,
            value: formatINRCompact(po.total),
          })),
        },
        buildApprovalsWidget(data),
      ],
    };
  }

  // 4. WAREHOUSE MANAGER — Stock, Fulfilment, Pick Lists, Dispatch & Movements
  if (persona === 'warehouse_manager') {
    const toFulfil = data.salesOrders.filter((o) => o.fulfilment === 'PENDING' || o.fulfilment === 'PACKING');
    const dispatched = data.salesOrders.filter((o) => o.fulfilment === 'DISPATCHED' || o.fulfilment === 'DELIVERED');
    const totalUnits = data.products.reduce((s, p) => s + p.onHand, 0);
    const reservedUnits = data.products.reduce((s, p) => s + p.reserved, 0);
    const moveCounts = new Map<string, number>();
    for (const m of data.stockMovements) {
      moveCounts.set(m.type, (moveCounts.get(m.type) ?? 0) + 1);
    }
    return {
      persona,
      subtitle: 'Warehouse & Fulfilment · Stock, Pick Lists & Dispatch',
      actions: [
        { label: 'Stock Movements', to: '/inventory/movements', variant: 'primary', icon: 'boxes' },
        { label: 'Pick Lists', to: '/operations/pick-lists', variant: 'secondary', icon: 'orders' },
        { label: 'Dispatch', to: '/operations/dispatch', variant: 'secondary', icon: 'warehouse' },
      ],
      kpis: [
        { label: 'Inventory Value', value: formatINRCompact(invValue), sublabel: `${data.products.length} SKUs · ${lowStockCount} low`, icon: 'boxes', to: '/inventory/products' },
        { label: 'On-Hand Units', value: formatNumber(totalUnits), sublabel: `${formatNumber(reservedUnits)} reserved`, icon: 'warehouse', to: '/inventory/products' },
        { label: 'Orders to Fulfil', value: formatNumber(toFulfil.length), sublabel: 'Pending / packing', icon: 'orders', to: '/operations/pick-lists' },
        { label: 'Dispatched Orders', value: formatNumber(dispatched.length), sublabel: 'Dispatched & delivered', icon: 'revenue', to: '/operations/dispatch' },
        { label: 'Low-Stock Alerts', value: formatNumber(lowStockCount), sublabel: 'Below reorder point', icon: 'shield', to: '/inventory/products' },
        { label: 'Stock Movements', value: formatNumber(data.stockMovements.length), sublabel: 'Recent ledger postings', icon: 'activity', to: '/inventory/movements' },
      ],
      flowTitle: 'Fulfilment Pipeline',
      flowStages: [
        { label: 'Pending', count: data.salesOrders.filter((o) => o.fulfilment === 'PENDING').length, valueText: 'To pick', icon: 'orders', to: '/operations/pick-lists' },
        { label: 'Packing', count: data.salesOrders.filter((o) => o.fulfilment === 'PACKING').length, valueText: 'In progress', icon: 'boxes', to: '/operations/pick-lists' },
        { label: 'Dispatched', count: data.salesOrders.filter((o) => o.fulfilment === 'DISPATCHED').length, valueText: 'In transit', icon: 'warehouse', to: '/operations/dispatch' },
        { label: 'Delivered', count: data.salesOrders.filter((o) => o.fulfilment === 'DELIVERED').length, valueText: 'Completed', icon: 'revenue', to: '/operations/deliveries' },
      ],
      barChart: {
        title: 'Stock Movements by Type',
        subtitle: `Last ${data.stockMovements.length} ledger movements`,
        primaryLabel: 'Movements',
        isCurrency: false,
        data: Array.from(moveCounts.entries()).map(([label, primary]) => ({ label, primary })),
        emptyTitle: 'No stock movements recorded yet',
        emptyDesc: 'Post opening stock, receipts, or transfers to populate warehouse activity.',
        emptyCta: 'Post Movement',
        emptyTo: '/inventory/movements',
      },
      pieChart: buildInventoryPie(data, true),
      widgets: [
        buildLowStockWidget(data),
        {
          title: 'Orders Awaiting Fulfilment',
          actionLabel: 'Pick lists',
          actionTo: '/operations/pick-lists',
          emptyText: 'All orders fulfilled.',
          rows: toFulfil.slice(0, 6).map((o) => ({
            id: o.id,
            primary: `${o.id} · ${o.customer}`,
            secondary: `${o.warehouse} · ${o.fulfilment} · Stock ${o.stockStatus}`,
            value: formatINRCompact(o.total),
          })),
        },
        {
          title: 'Recent Stock Movements',
          actionLabel: 'Ledger',
          actionTo: '/inventory/movements',
          emptyText: 'No stock movements yet.',
          rows: data.stockMovements.slice(0, 6).map((m) => ({
            id: `${m.id}-${m.sku}`,
            primary: `${m.sku} · ${formatActionLabel(m.type)}`,
            secondary: `${m.warehouse} · ${m.date}`,
            value: `${m.qty > 0 ? '+' : ''}${m.qty}`,
            tone: m.qty < 0 ? 'warning' : 'neutral',
          })),
        },
      ],
    };
  }

  // 5. FINANCE MAKER — Blueprint Sec 15: AR receipts, AP bills, expenses & journal drafts
  if (persona === 'finance_manager') {
    const totalPayables = data.vendors.reduce((s, v) => s + v.payable, 0);
    const apExceptions = data.supplierBills.filter((b) => b.status === 'MISMATCH_EXCEPTION');
    const draftJournals = data.journals.filter((j) => j.status === 'PENDING_APPROVAL' || j.status === 'DRAFT');
    const totalExpenses = data.expenses.reduce((s, e) => s + e.amount, 0);
    const expByCat = new Map<string, number>();
    for (const e of data.expenses) {
      expByCat.set(e.category, (expByCat.get(e.category) ?? 0) + e.amount);
    }
    return {
      persona,
      subtitle: 'Finance Maker Desk · Receivables, Payables, Expenses & Journal Drafts',
      actions: [
        { label: 'Receivables (AR)', to: '/finance/ar', variant: 'primary', icon: 'rupee' },
        { label: 'Payables (AP)', to: '/finance/ap', variant: 'secondary', icon: 'receipt' },
        { label: 'Journals', to: '/finance/journals', variant: 'secondary', icon: 'docs' },
        { label: 'Expenses', to: '/finance/expenses', variant: 'secondary', icon: 'vendors' },
      ],
      kpis: [
        { label: 'Invoiced Revenue', value: formatINRCompact(totalRevenue), sublabel: `${collectionRate}% collected`, icon: 'revenue', to: '/finance/ar' },
        { label: 'Outstanding AR', value: formatINRCompact(outstandingAR), sublabel: `${overdueInvoices.length} overdue invoices`, icon: 'rupee', to: '/finance/ar' },
        { label: 'Accounts Payable', value: formatINRCompact(totalPayables), sublabel: `${apExceptions.length} bill exceptions`, icon: 'receipt', to: '/finance/ap' },
        { label: 'Journal Entries', value: formatNumber(data.journals.length), sublabel: `${draftJournals.length} draft / pending post`, icon: 'docs', to: '/finance/journals' },
        { label: 'Expenses', value: formatINRCompact(totalExpenses), sublabel: `${data.expenses.length} recorded`, icon: 'vendors', to: '/finance/expenses' },
        { label: 'Submitted Approvals', value: formatNumber(pendingApprovals.length), sublabel: 'Awaiting Finance Approver', icon: 'shield', to: '/approvals' },
      ],
      flowTitle: 'Finance & Ledger Flow',
      flowStages: [
        { label: 'Invoiced', count: data.invoices.length, valueText: formatINRCompact(totalRevenue), icon: 'receipt', to: '/finance/ar' },
        { label: 'Collected', count: data.invoices.filter((i) => i.paid > 0).length, valueText: formatINRCompact(totalCollected), icon: 'rupee', to: '/finance/ar' },
        { label: 'Overdue AR', count: overdueInvoices.length, valueText: formatINRCompact(overdueInvoices.reduce((s, i) => s + i.balance, 0)), icon: 'shield', to: '/finance/ar' },
        { label: 'Payables (AP)', count: data.supplierBills.length, valueText: formatINRCompact(totalPayables), icon: 'vendors', to: '/finance/ap' },
      ],
      barChart: buildInvoicedBar(data, false),
      pieChart: {
        title: 'Expenses by Category',
        subtitle: `Live from ${data.expenses.length} expense records`,
        centerLabel: 'Total',
        centerValue: formatINRCompact(totalExpenses),
        isCurrency: true,
        slices: buildPieSlices(Array.from(expByCat.entries()).map(([name, value]) => ({ name, value }))),
        emptyTitle: 'No expenses recorded yet',
        emptyDesc: 'Post company expenses to analyze category spend.',
        emptyCta: 'Go to Expenses',
        emptyTo: '/finance/expenses',
      },
      widgets: [
        {
          title: 'Overdue & Unpaid Invoices',
          actionLabel: 'Receivables',
          actionTo: '/finance/ar',
          emptyText: 'No unpaid invoices.',
          rows: data.invoices
            .filter((i) => i.balance > 0)
            .sort((a, b) => b.balance - a.balance)
            .slice(0, 6)
            .map((i) => ({
              id: i.id,
              primary: `${i.id} · ${i.customer}`,
              secondary: `Due ${i.dueDate} · ${i.status}`,
              value: formatINRCompact(i.balance),
              tone: i.status === 'OVERDUE' ? 'danger' : 'warning',
            })),
        },
        {
          title: 'Supplier Bills & AP',
          actionLabel: 'Payables',
          actionTo: '/finance/ap',
          emptyText: 'No supplier bills recorded.',
          rows: data.supplierBills.slice(0, 6).map((b) => ({
            id: b.id,
            primary: `${b.id} · ${b.vendor}`,
            secondary: `${b.poRef} · ${b.flag}`,
            value: formatINRCompact(b.billedAmount),
            tone: b.status === 'MISMATCH_EXCEPTION' ? 'danger' : 'neutral',
          })),
        },
        {
          title: 'Recent Journal Entries',
          actionLabel: 'Journals',
          actionTo: '/finance/journals',
          emptyText: 'No journals recorded yet.',
          rows: data.journals.slice(0, 6).map((j) => ({
            id: j.id,
            primary: `${j.id} · ${j.memo || j.ref}`,
            secondary: `${j.date} · ${j.status}`,
            value: formatINRCompact(j.debit),
            tone: j.status === 'PENDING_APPROVAL' ? 'warning' : 'neutral',
          })),
        },
      ],
    };
  }

  // 6. HR MANAGER — Master Prompt Part 1 Sec 2: Headcount, New Joiners, Attendance %, Leave, Expenses, Dept Cost & Payroll
  if (persona === 'hr_manager') {
    const activeEmps = data.employees.filter((e) => e.status === 'Active');
    const onLeaveEmps = data.employees.filter((e) => e.status === 'On Leave' || e.todayStatus === 'Leave');
    const presentToday = data.employees.filter((e) => e.todayStatus === 'Present').length;
    const attendancePct = activeEmps.length > 0 ? Math.round((presentToday / activeEmps.length) * 100) : 0;
    const attentionToday = data.employees.filter((e) => e.todayStatus === 'Late' || e.todayStatus === 'Missing').length;
    const pendingLeaves = data.leaveRequests.filter((l) => l.status === 'PENDING');
    const pendingExpenses = data.expenses.filter((e) => e.status === 'PENDING_APPROVAL');
    const monthlyPayroll = data.employees.reduce((s, e) => s + e.monthlyCtc, 0);
    const totalApplicants = data.jobs.reduce((s, j) => s + j.applicants, 0);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    const newJoiners = data.employees.filter((e) => e.joiningDate && e.joiningDate >= thirtyDaysAgo).length;

    const deptCost = new Map<string, number>();
    for (const e of data.employees) {
      const dept = e.department || 'General';
      deptCost.set(dept, (deptCost.get(dept) ?? 0) + e.monthlyCtc);
    }
    const attCounts = new Map<string, number>();
    for (const e of data.employees) {
      attCounts.set(e.todayStatus, (attCounts.get(e.todayStatus) ?? 0) + 1);
    }

    return {
      persona,
      subtitle: 'People & HR Desk · Workforce, Attendance, Leave & Payroll',
      actions: [
        { label: 'Employees', to: '/people/employees', variant: 'primary', icon: 'users' },
        { label: 'Leave Queue', to: '/people/leave', variant: 'secondary', icon: 'leave', badge: pendingLeaves.length },
        { label: 'Payroll', to: '/people/payroll', variant: 'secondary', icon: 'rupee' },
      ],
      kpis: [
        { label: 'Total Employees', value: formatNumber(data.employees.length), sublabel: `${activeEmps.length} active · ${newJoiners} new (30d)`, icon: 'users', to: '/people/employees' },
        { label: 'Attendance Today', value: `${attendancePct}%`, sublabel: `${presentToday} present · ${onLeaveEmps.length} on leave · ${attentionToday} alert`, icon: 'activity', to: '/people/attendance' },
        { label: 'Pending Leave', value: formatNumber(pendingLeaves.length), sublabel: 'Awaiting approval', icon: 'leave', to: '/people/leave' },
        { label: 'Pending Expenses', value: formatNumber(pendingExpenses.length), sublabel: formatINRCompact(pendingExpenses.reduce((s, e) => s + e.amount, 0)), icon: 'receipt', to: '/people/expenses' },
        { label: 'Monthly Payroll Cost', value: formatINRCompact(monthlyPayroll), sublabel: 'Base monthly CTC', icon: 'rupee', to: '/people/payroll' },
        { label: 'Open Positions', value: formatNumber(data.jobs.length), sublabel: `${totalApplicants} applicants`, icon: 'briefcase', to: '/people/recruitment' },
      ],
      flowTitle: 'Workforce & HR Operations',
      flowStages: [
        { label: 'Directory', count: data.employees.length, valueText: `${activeEmps.length} active`, icon: 'users', to: '/people/employees' },
        { label: 'Attendance', count: presentToday, valueText: `${attendancePct}% present`, icon: 'activity', to: '/people/attendance' },
        { label: 'Leave Queue', count: pendingLeaves.length, valueText: `${onLeaveEmps.length} on leave`, icon: 'leave', to: '/people/leave' },
        { label: 'Expense Claims', count: pendingExpenses.length, valueText: 'Needs review', icon: 'receipt', to: '/people/expenses' },
        { label: 'Recruitment', count: data.jobs.length, valueText: `${totalApplicants} candidates`, icon: 'briefcase', to: '/people/recruitment' },
      ],
      barChart: {
        title: 'Department-wise Monthly Payroll Cost',
        subtitle: `Across ${data.employees.length} employees`,
        primaryLabel: 'Monthly Cost',
        isCurrency: true,
        data: Array.from(deptCost.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([label, primary]) => ({ label, primary })),
        emptyTitle: 'No department payroll data yet',
        emptyDesc: 'Onboard employees with department and compensation to view cost distribution.',
        emptyCta: 'Go to Employees',
        emptyTo: '/people/employees',
      },
      pieChart: {
        title: "Today's Attendance",
        subtitle: 'Live daily status',
        centerLabel: 'Staff',
        centerValue: formatNumber(data.employees.length),
        isCurrency: false,
        slices: buildPieSlices(Array.from(attCounts.entries()).map(([name, value]) => ({ name, value }))),
        emptyTitle: 'No attendance records yet',
        emptyDesc: 'Daily attendance check-ins appear here.',
        emptyCta: 'Open Attendance',
        emptyTo: '/people/attendance',
      },
      widgets: [
        {
          title: 'Pending Leave Requests',
          actionLabel: 'Manage leave',
          actionTo: '/people/leave',
          emptyText: 'No pending leave requests.',
          rows: pendingLeaves.slice(0, 6).map((lr) => ({
            id: lr.id,
            primary: `${lr.employee} · ${lr.type}`,
            secondary: `${lr.from} → ${lr.to} (${lr.days}d)`,
            actionLabel: 'Review',
            actionTo: '/people/leave',
          })),
        },
        {
          title: 'Open Job Requisitions',
          actionLabel: 'Recruitment',
          actionTo: '/people/recruitment',
          emptyText: 'No open job positions.',
          rows: data.jobs.slice(0, 6).map((j) => ({
            id: j.id,
            primary: j.title,
            secondary: `${j.dept} · ${j.stage}`,
            value: `${j.applicants} applicants`,
          })),
        },
        {
          title: 'Pending Expense Claims',
          actionLabel: 'Expenses',
          actionTo: '/people/expenses',
          emptyText: 'No pending expense claims.',
          rows: pendingExpenses.slice(0, 6).map((e) => ({
            id: e.id,
            primary: `${e.category} · ${e.id}`,
            secondary: `${e.date} · ${e.vendor}`,
            value: formatINRCompact(e.amount),
            tone: 'warning',
          })),
        },
      ],
    };
  }

  // 7. EMPLOYEE — Self-service Leave, Attendance, Expenses & Company Documents
  if (persona === 'employee') {
    const pendingLeaves = data.leaveRequests.filter((l) => l.status === 'PENDING');
    const approvedLeaves = data.leaveRequests.filter((l) => l.status === 'APPROVED');
    const totalExpenses = data.expenses.reduce((s, e) => s + e.amount, 0);
    return {
      persona,
      subtitle: 'Employee Self-Service · Leave, Attendance, Expenses & Documents',
      actions: [
        { label: 'Leave Requests', to: '/people/leave', variant: 'primary', icon: 'leave' },
        { label: 'Attendance', to: '/people/attendance', variant: 'secondary', icon: 'activity' },
        { label: 'Documents', to: '/workspace/documents', variant: 'secondary', icon: 'docs' },
      ],
      kpis: [
        { label: 'Leave Requests', value: formatNumber(data.leaveRequests.length), sublabel: `${pendingLeaves.length} pending · ${approvedLeaves.length} approved`, icon: 'leave', to: '/people/leave' },
        { label: 'Expenses', value: formatINRCompact(totalExpenses), sublabel: `${data.expenses.length} claims`, icon: 'rupee', to: '/people/expenses' },
        { label: 'Team Directory', value: formatNumber(data.employees.length), sublabel: 'Colleagues', icon: 'users', to: '/people/employees' },
        { label: 'Documents', value: formatNumber(data.documents.length), sublabel: 'Shared files', icon: 'docs', to: '/workspace/documents' },
      ],
      flowTitle: 'Self-Service Modules',
      flowStages: [
        { label: 'Leave', count: data.leaveRequests.length, valueText: `${pendingLeaves.length} pending`, icon: 'leave', to: '/people/leave' },
        { label: 'Attendance', count: data.employees.filter((e) => e.todayStatus === 'Present').length, valueText: 'Today status', icon: 'activity', to: '/people/attendance' },
        { label: 'Expenses', count: data.expenses.length, valueText: formatINRCompact(totalExpenses), icon: 'rupee', to: '/people/expenses' },
        { label: 'Documents', count: data.documents.length, valueText: 'Company files', icon: 'docs', to: '/workspace/documents' },
      ],
      widgets: [
        {
          title: 'Recent Leave Requests',
          actionLabel: 'View leave',
          actionTo: '/people/leave',
          emptyText: 'No leave requests found.',
          rows: data.leaveRequests.slice(0, 6).map((lr) => ({
            id: lr.id,
            primary: `${lr.employee} · ${lr.type}`,
            secondary: `${lr.from} → ${lr.to} · ${lr.status}`,
            value: `${lr.days}d`,
          })),
        },
        {
          title: 'Recent Expenses',
          actionLabel: 'Expenses',
          actionTo: '/people/expenses',
          emptyText: 'No expenses submitted.',
          rows: data.expenses.slice(0, 6).map((e) => ({
            id: e.id,
            primary: `${e.category} · ${e.id}`,
            secondary: `${e.date} · ${e.status}`,
            value: formatINRCompact(e.amount),
          })),
        },
        {
          title: 'Documents',
          actionLabel: 'Open vault',
          actionTo: '/workspace/documents',
          emptyText: 'No documents available.',
          rows: data.documents.slice(0, 6).map((d) => ({
            id: d.id,
            primary: d.name,
            secondary: `${d.category} · ${d.uploaded}`,
            value: d.extraction,
          })),
        },
      ],
    };
  }

  // 8. FINANCE APPROVER — Blueprint Sec 15: Maker-Checker Approvals, Journal Posting, AP Variances & AI Review
  if (persona === 'approver') {
    const decided = data.approvals.filter((a) => a.status !== 'PENDING');
    const journalsToPost = data.journals.filter((j) => j.status === 'PENDING_APPROVAL' || j.status === 'APPROVED');
    const apExceptions = data.supplierBills.filter((b) => b.status === 'MISMATCH_EXCEPTION');
    return {
      persona,
      subtitle: 'Finance Approver Desk · Maker-Checker Queue, Journal Posting & Governance',
      actions: [
        { label: 'Approval Queue', to: '/approvals', variant: 'primary', icon: 'shield', badge: pendingApprovals.length },
        { label: 'Journals to Post', to: '/finance/journals', variant: 'secondary', icon: 'docs' },
        { label: 'AP Exceptions', to: '/finance/ap', variant: 'secondary', icon: 'receipt' },
        { label: 'AI Review Queue', to: '/ai/activity', variant: 'secondary', icon: 'activity' },
      ],
      kpis: [
        { label: 'Pending Approvals', value: formatNumber(pendingApprovals.length), sublabel: 'Maker-Checker inbox', icon: 'shield', to: '/approvals' },
        { label: 'Journals Pending Post', value: formatNumber(journalsToPost.length), sublabel: `${data.journals.length} total journals`, icon: 'docs', to: '/finance/journals' },
        { label: 'AP Bill Exceptions', value: formatNumber(apExceptions.length), sublabel: 'Price/qty variances', icon: 'receipt', to: '/finance/ap' },
        { label: 'Outstanding AR', value: formatINRCompact(outstandingAR), sublabel: `${overdueInvoices.length} overdue`, icon: 'rupee', to: '/finance/ar' },
        { label: 'Completed Decisions', value: formatNumber(decided.length), sublabel: 'Approved or rejected', icon: 'orders', to: '/approvals' },
        { label: 'AI Review & Workflows', value: formatNumber(data.workflows.length), sublabel: `${data.agents.length} governed agents`, icon: 'activity', to: '/ai/activity' },
      ],
      flowTitle: 'Maker-Checker Governance Queue',
      flowStages: [
        { label: 'Pending Review', count: pendingApprovals.length, valueText: 'Needs decision', icon: 'shield', to: '/approvals' },
        { label: 'Journals', count: journalsToPost.length, valueText: 'Ready to post', icon: 'docs', to: '/finance/journals' },
        { label: 'AP Exceptions', count: apExceptions.length, valueText: '3-way match', icon: 'receipt', to: '/finance/ap' },
        { label: 'Decided', count: decided.length, valueText: 'Audit trail', icon: 'orders', to: '/approvals' },
      ],
      barChart: hasPermission('invoices.read') ? buildInvoicedBar(data, false) : undefined,
      widgets: [
        buildApprovalsWidget(data),
        {
          title: 'Journals Awaiting Approval / Posting',
          actionLabel: 'Journals',
          actionTo: '/finance/journals',
          emptyText: 'No journals pending approval.',
          rows: (journalsToPost.length > 0 ? journalsToPost : data.journals).slice(0, 6).map((j) => ({
            id: j.id,
            primary: `${j.id} · ${j.memo || j.ref}`,
            secondary: `${j.date} · ${j.status}`,
            value: formatINRCompact(j.debit),
            tone: j.status === 'PENDING_APPROVAL' ? 'warning' : 'neutral',
          })),
        },
        {
          title: 'AP Bills & Variance Exceptions',
          actionLabel: 'Payables',
          actionTo: '/finance/ap',
          emptyText: 'No supplier bill exceptions.',
          rows: (apExceptions.length > 0 ? apExceptions : data.supplierBills).slice(0, 6).map((b) => ({
            id: b.id,
            primary: `${b.id} · ${b.vendor}`,
            secondary: `${b.poRef} · ${b.flag}`,
            value: formatINRCompact(b.billedAmount),
            tone: b.status === 'MISMATCH_EXCEPTION' ? 'danger' : 'neutral',
          })),
        },
      ],
    };
  }

  // 9. OWNER / AUDITOR / CUSTOM — Executive Command Centre (all permitted modules)
  const canSales = hasPermission('sales.read');
  const canQuotes = hasPermission('quotations.read');
  const canOrders = hasPermission('sales_orders.read');
  const canInvoices = hasPermission('invoices.read');
  const canAr = canInvoices || hasPermission('finance.ar.read');
  const canInventory = hasPermission('inventory.read');
  const canProcurement = hasPermission('procurement.read');
  const canWorkflows = hasPermission('workflows.read');
  const canAudit = hasPermission('audit.read');

  const kpis: DashboardKpi[] = [];
  if (canInvoices) kpis.push({ label: 'Invoiced Revenue', value: formatINRCompact(totalRevenue), sublabel: `${collectionRate}% collected`, icon: 'revenue', to: '/sales/invoices' });
  if (canOrders) kpis.push({ label: 'Sales Orders', value: formatNumber(data.salesOrders.length), sublabel: `${data.salesOrders.filter((o) => o.status === 'APPROVED').length} confirmed`, icon: 'orders', to: '/sales/orders' });
  if (canAr) kpis.push({ label: 'Outstanding AR', value: formatINRCompact(outstandingAR), sublabel: `${overdueInvoices.length} overdue`, icon: 'rupee', to: '/sales/invoices' });
  if (canInventory) kpis.push({ label: 'Inventory Value', value: formatINRCompact(invValue), sublabel: `${data.products.length} SKUs · ${lowStockCount} low`, icon: 'boxes', to: '/inventory/products' });
  if (canWorkflows) kpis.push({ label: 'Pending Approvals', value: formatNumber(pendingApprovals.length), sublabel: 'Maker-Checker queue', icon: 'shield', to: '/approvals' });
  if (canProcurement) kpis.push({ label: 'Purchase Orders', value: formatNumber(data.purchaseOrders.length), sublabel: `${openPOs.length} open POs`, icon: 'receipt', to: '/procurement/orders' });

  const flowStages: FlowStage[] = [];
  if (canSales) flowStages.push({ label: 'Leads', count: data.leads.length, valueText: formatINRCompact(data.leads.reduce((s, l) => s + l.value, 0)), icon: 'leads', to: '/sales/leads' });
  if (canQuotes) flowStages.push({ label: 'Quotations', count: data.quotations.length, valueText: formatINRCompact(data.quotations.reduce((s, q) => s + q.total, 0)), icon: 'quotes', to: '/sales/quotations' });
  if (canOrders) flowStages.push({ label: 'Sales Orders', count: data.salesOrders.length, valueText: formatINRCompact(data.salesOrders.reduce((s, o) => s + o.total, 0)), icon: 'orders', to: '/sales/orders' });
  if (canInvoices) flowStages.push({ label: 'Invoices', count: data.invoices.length, valueText: formatINRCompact(totalRevenue), icon: 'receipt', to: '/sales/invoices' });
  if (canAr) flowStages.push({ label: 'Collected', count: data.invoices.filter((i) => i.paid > 0).length, valueText: formatINRCompact(totalCollected), icon: 'rupee', to: '/sales/invoices' });

  const widgets: DashboardWidget[] = [];
  if (canInventory) widgets.push(buildLowStockWidget(data));
  if (canWorkflows) widgets.push(buildApprovalsWidget(data));
  if (canAudit) {
    widgets.push({
      title: 'Audit Activity',
      actionLabel: 'Audit logs',
      actionTo: '/admin/audit-logs',
      emptyText: 'No audit events recorded yet.',
      rows: data.auditLogs.slice(0, 6).map((log, i) => ({
        id: `${log.time}-${i}`,
        primary: formatActionLabel(log.action),
        secondary: `${log.resource} · ${log.time}`,
        dot: true,
      })),
    });
  }

  return {
    persona,
    subtitle: persona === 'auditor' ? 'Audit & Compliance Read-Only Overview' : 'Live company workspace',
    actions: [
      ...(hasPermission('sales.write') ? [{ label: 'New Lead', to: '/sales/leads', variant: 'primary' as const, icon: 'leads' as const }] : []),
      ...(persona === 'auditor' && canAudit ? [{ label: 'Audit Logs', to: '/admin/audit-logs', variant: 'primary' as const, icon: 'activity' as const }] : []),
      ...(canWorkflows ? [{ label: 'Approvals', to: '/approvals', variant: 'secondary' as const, icon: 'shield' as const, badge: pendingApprovals.length }] : []),
    ],
    kpis,
    flowTitle: 'Trading & Distribution Flow',
    flowStages,
    barChart: canInvoices ? buildInvoicedBar(data, hasPermission('sales.write')) : undefined,
    pieChart: buildInventoryPie(data, canInventory),
    widgets,
  };
}
