import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  TrendingUp,
  ShoppingCart,
  Package,
  Truck,
  Landmark,
  Users,
  GitPullRequest,
  FileText,
  Bot,
  Settings,
  RotateCcw,
  LogOut,
  ChevronDown,
  ChevronRight,
  Menu,
  X,
  Database,
  ShieldAlert,
  Search,
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
} from 'lucide-react';
import { ThemeToggle } from '@/theme/ThemeProvider';
import { getRoleCapabilities, isRouteAllowed, RBAC_CONFIG, SidebarSectionId } from '@/config/rbac';
import { ROLE_META } from '@/lib/rbac';
import { useApp } from '@/services/store';
import { cn, formatINR } from '@/lib/utils';

interface NavGroup {
  id: SidebarSectionId;
  label: string;
  icon: React.FC<{ className?: string }>;
  dividerBefore?: boolean;
  items: { path: string; label: string }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    icon: LayoutDashboard,
    items: [
      { path: '/app/dashboard', label: 'Command Centre' },
      { path: '/app/tasks', label: 'My Tasks & Alerts' },
    ],
  },
  {
    id: 'ai',
    label: 'AI Workspace',
    icon: Bot,
    items: [
      { path: '/app/ai/ask', label: 'Ask Business OS' },
      { path: '/app/ai/review-queue', label: 'Human Review Queue' },
      { path: '/app/ai/overview', label: 'Agent Directory' },
      { path: '/app/ai/runs', label: 'Agent Runs' },
      { path: '/app/ai/policies', label: 'Agent Policies' },
    ],
  },
  {
    id: 'sales',
    label: 'Sales & CRM',
    icon: TrendingUp,
    dividerBefore: true,
    items: [
      { path: '/app/sales/leads', label: 'Leads' },
      { path: '/app/sales/customers', label: 'Customers (20)' },
      { path: '/app/sales/quotations', label: 'Quotations' },
      { path: '/app/sales/orders', label: 'Sales Orders' },
      { path: '/app/sales/invoices', label: 'Sales Invoices' },
      { path: '/app/sales/receipts', label: 'Receipts' },
      { path: '/app/sales/returns', label: 'Sales Returns' },
    ],
  },
  {
    id: 'procurement',
    label: 'Procurement',
    icon: ShoppingCart,
    items: [
      { path: '/app/procurement/requisitions', label: 'Purchase Requisitions' },
      { path: '/app/procurement/vendors', label: 'Vendors (10)' },
      { path: '/app/procurement/orders', label: 'Purchase Orders' },
      { path: '/app/procurement/grn', label: 'Goods Receipts (GRN)' },
      { path: '/app/procurement/invoices', label: 'Supplier Bills (3-Way)' },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    icon: Package,
    items: [
      { path: '/app/inventory/items', label: 'Items & Stock (40 SKUs)' },
      { path: '/app/inventory/warehouses', label: 'Warehouses' },
      { path: '/app/inventory/ledger', label: 'Stock Ledger' },
      { path: '/app/inventory/transfers', label: 'Stock Transfers' },
    ],
  },
  {
    id: 'delivery',
    label: 'Delivery',
    icon: Truck,
    items: [
      { path: '/app/delivery/pick-lists', label: 'Pick Lists' },
      { path: '/app/delivery/shipments', label: 'Shipments' },
      { path: '/app/delivery/returns', label: 'Delivery Returns' },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    icon: Landmark,
    dividerBefore: true,
    items: [
      { path: '/app/finance/ar', label: 'Accounts Receivable' },
      { path: '/app/finance/ap', label: 'Accounts Payable' },
      { path: '/app/finance/expenses', label: 'Expenses' },
      { path: '/app/finance/banking', label: 'Banking & Recon' },
      { path: '/app/finance/journals', label: 'Journals (Double-Entry)' },
      { path: '/app/finance/coa', label: 'Chart of Accounts' },
      { path: '/app/finance/reports', label: 'Trial Balance & P&L' },
    ],
  },
  {
    id: 'people',
    label: 'People',
    icon: Users,
    items: [
      { path: '/app/people/employees', label: 'Employees' },
      { path: '/app/people/attendance', label: 'Attendance' },
      { path: '/app/people/leave', label: 'Leave Requests' },
      { path: '/app/people/expenses', label: 'Expense Claims' },
    ],
  },
  {
    id: 'workflows',
    label: 'Workflows',
    icon: GitPullRequest,
    dividerBefore: true,
    items: [
      { path: '/app/workflows/inbox', label: 'Approval Inbox' },
      { path: '/app/workflows/history', label: 'Execution History' },
    ],
  },
  {
    id: 'documents',
    label: 'Documents',
    icon: FileText,
    items: [
      { path: '/app/documents/library', label: 'Document Library' },
      { path: '/app/documents/extraction', label: 'Extraction Review Queue' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports & Admin',
    icon: Settings,
    dividerBefore: true,
    items: [
      { path: '/app/reports', label: 'Business Reports' },
      { path: '/app/admin/company', label: 'Company Profile' },
      { path: '/app/admin/branches', label: 'Branches & Warehouses' },
      { path: '/app/admin/users', label: 'Users' },
      { path: '/app/admin/roles', label: 'Roles & Permissions' },
      { path: '/app/admin/audit-logs', label: 'Audit Logs' },
    ],
  },
];

export const AppShell: React.FC<{
  currentPath: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}> = ({ currentPath, onNavigate, children }) => {
  const { db, user, isLiveMode, isSyncing, resetDemoData, logout } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        if (isRouteAllowed(user.role, '/app/ai/ask')) {
          e.preventDefault();
          onNavigate('/app/ai/ask');
        }
      }
      if (e.key === 'Escape') setCmdOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user.role, onNavigate]);

  const activeTenant = db.tenants.find((t) => t.id === db.activeTenantId) || db.tenants[0];
  const pendingApprovals = db.approval_tasks.filter((t) => t.status === 'PENDING').length;
  const pendingAi = db.agent_approvals.filter((a) => a.status === 'PENDING').length;
  const totalNotifications = pendingApprovals + pendingAi;
  const roleCfg = RBAC_CONFIG[user.role];
  const capabilities = getRoleCapabilities(user.role);

  const visibleNavGroups = useMemo(() => {
    return NAV_GROUPS.filter((g) => roleCfg.sidebarSections.includes(g.id))
      .map((g) => ({
        ...g,
        items: g.items.filter((i) => isRouteAllowed(user.role, i.path)),
      }))
      .filter((g) => g.items.length > 0);
  }, [roleCfg.sidebarSections, user.role]);

  // Auto-collapse inactive sidebar groups; keep only the active section expanded
  useEffect(() => {
    const activeGroup = visibleNavGroups.find((g) => g.items.some((i) => i.path === currentPath));
    setOpenGroups(activeGroup ? { [activeGroup.id]: true } : { overview: true });
  }, [currentPath, visibleNavGroups]);

  const breadcrumb = useMemo(() => {
    for (const g of visibleNavGroups) {
      const found = g.items.find((i) => i.path === currentPath);
      if (found) return { group: g.label, page: found.label };
    }
    return { group: 'Overview', page: roleCfg.deskTitle };
  }, [currentPath, visibleNavGroups, roleCfg.deskTitle]);

  const cmdResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const pages = visibleNavGroups.flatMap((g) =>
      g.items.map((i) => ({ type: 'Page', label: `${g.label} → ${i.label}`, path: i.path }))
    );
    const customers = isRouteAllowed(user.role, '/app/sales/customers')
      ? db.customers.map((c) => ({ type: 'Customer', label: `${c.code} • ${c.name} (${c.city})`, path: '/app/sales/customers' }))
      : [];
    const items = isRouteAllowed(user.role, '/app/inventory/items')
      ? db.items.map((i) => ({ type: 'SKU', label: `${i.sku} • ${i.name}`, path: '/app/inventory/items' }))
      : [];
    const invoices = isRouteAllowed(user.role, '/app/sales/invoices')
      ? db.sales_invoices.map((inv) => ({
          type: 'Invoice',
          label: `${inv.invoice_no} • ${inv.customer_name} (${formatINR(inv.balance_due)} due)`,
          path: '/app/sales/invoices',
        }))
      : [];
    const all = [...pages, ...invoices, ...customers, ...items];
    if (!q) return all.slice(0, 10);
    return all.filter((x) => x.label.toLowerCase().includes(q)).slice(0, 12);
  }, [cmdQuery, db.customers, db.items, db.sales_invoices, visibleNavGroups, user.role]);

  const toggleGroup = (id: string) => setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  const isFullHeightChat = currentPath === '/app/ai/ask';

  return (
    <div className={cn(isFullHeightChat ? 'h-screen overflow-hidden' : 'min-h-screen', 'flex bg-canvas text-ink')}>
      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 bg-sidebar text-muted flex flex-col border-r border-white/[0.08] transition-all duration-200 lg:translate-x-0 lg:static',
          collapsed ? 'w-16' : 'w-64',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-white/[0.06] shrink-0">
          <button onClick={() => onNavigate('/app/dashboard')} className="flex items-center gap-2.5 text-left min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#D4AF37] text-[#050c18] flex items-center justify-center font-bold text-xs shrink-0 shadow-[0_0_16px_rgba(212,175,55,0.35)]">
              G
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-ink tracking-tight font-display">GNANOVA OS</div>
                <div className="text-[10px] text-[#D4AF37] truncate">{activeTenant?.display_name || 'Aster Trading'}</div>
              </div>
            )}
          </button>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden lg:block p-1 rounded text-muted hover:text-ink hover:bg-hover"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-muted hover:text-ink">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-0.5">
          {visibleNavGroups.map((group) => {
            const Icon = group.icon;
            const hasActive = group.items.some((i) => i.path === currentPath);
            const isOpen = openGroups[group.id] || hasActive;
            return (
              <div key={group.id} className={cn(group.dividerBefore && 'pt-2 mt-2 border-t border-white/[0.06]')}>
                <button
                  onClick={() => (collapsed ? onNavigate(group.items[0].path) : toggleGroup(group.id))}
                  title={group.label}
                  className={cn(
                    'w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors',
                    hasActive ? 'bg-hover text-ink' : 'text-muted hover:bg-hover hover:text-ink'
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className={cn('w-4 h-4 shrink-0', hasActive ? 'text-[#D4AF37]' : 'text-slate-400')} />
                    {!collapsed && <span className="truncate">{group.label}</span>}
                  </span>
                  {!collapsed && (
                    <span className="flex items-center gap-1">
                      {group.id === 'workflows' && pendingApprovals > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-amber-500/15 text-amber-300 font-mono tabular-nums">
                          {pendingApprovals}
                        </span>
                      )}
                      {group.id === 'ai' && pendingAi > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-teal-500/15 text-teal-300 font-mono tabular-nums">
                          {pendingAi}
                        </span>
                      )}
                      {isOpen ? <ChevronDown className="w-3.5 h-3.5 text-slate-500" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-500" />}
                    </span>
                  )}
                </button>
                {!collapsed && isOpen && (
                  <div className="mt-0.5 ml-4 pl-3 border-l border-white/[0.08] space-y-0.5">
                    {group.items.map((item) => {
                      const active = currentPath === item.path;
                      return (
                        <button
                          key={item.path}
                          onClick={() => {
                            onNavigate(item.path);
                            setSidebarOpen(false);
                          }}
                          className={cn(
                            'w-full text-left px-2.5 py-1.5 rounded-r-md text-[13px] transition-colors flex items-center justify-between',
                            active
                              ? 'bg-hover text-ink font-medium border-l-2 border-[#D4AF37] -ml-[13px] pl-[22px]'
                              : 'text-muted hover:text-ink hover:bg-hover'
                          )}
                        >
                          <span className="truncate">{item.label}</span>
                          {item.path === '/app/ai/ask' && (
                            <span className="ml-1.5 px-1.5 py-0.5 text-[9px] font-mono font-semibold rounded bg-[#C6A14A]/20 text-[#D4AF37] shrink-0">
                              AI
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.06] text-[11px] text-muted shrink-0">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 truncate font-mono">
              <Database className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
              {!collapsed && (isLiveMode ? 'Live Supabase' : 'Local Demo')}
            </span>
            <span className="w-2 h-2 rounded-full bg-[#0F766E] shrink-0" />
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className={cn('flex-1 flex flex-col min-w-0', isFullHeightChat && 'min-h-0 overflow-hidden')}>
        {/* 56px Sticky Top Bar */}
        <header className="sticky top-0 z-30 h-14 backdrop-blur border-b border-line bg-header text-ink px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-muted hover:bg-hover"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden md:flex items-center gap-1.5 text-xs text-muted">
              <span className="font-medium text-muted">{breadcrumb.group}</span>
              <span className="text-muted">/</span>
              <span className="font-semibold text-ink">{breadcrumb.page}</span>
            </div>
            <button
              onClick={() => setCmdOpen(true)}
              className="control-surface inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-muted transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Jump to module, SKU, invoice...</span>
              <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] font-mono border border-control bg-elevated text-muted rounded">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 justify-end">
            {isRouteAllowed(user.role, '/app/ai/ask') && (
              <button
                onClick={() => onNavigate('/app/ai/ask')}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors',
                  currentPath === '/app/ai/ask'
                    ? 'bg-[#0F766E] text-white border-[#14B8A6]/40'
                    : 'bg-[#0A1628] text-[#F3EFE6] border-[#C6A14A]/40 hover:bg-[#122033]'
                )}
                title="Open Ask Business OS Co-Pilot (⌘J)"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span className="hidden sm:inline">Ask Business OS</span>
                <kbd className="hidden md:inline px-1.5 py-0.5 text-[10px] font-mono bg-white/10 text-slate-300 rounded">⌘J</kbd>
              </button>
            )}
            <button
              onClick={() =>
                onNavigate(isRouteAllowed(user.role, '/app/workflows/inbox') ? '/app/workflows/inbox' : '/app/tasks')
              }
              className="relative p-2 rounded-lg text-muted hover:bg-hover hover:text-ink"
              title="Pending Approvals & Tasks"
            >
              <Bell className="w-4 h-4" />
              {totalNotifications > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-obsidian-900 text-[#D4AF37] text-[9px] font-mono font-bold flex items-center justify-center tabular-nums">
                  {totalNotifications}
                </span>
              )}
            </button>

            <div className="control-surface flex items-center gap-1.5 text-ink px-2.5 py-1.5 rounded-lg">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#D4AF37] font-semibold hidden md:inline">
                Role
              </span>
              <span className="text-xs font-medium text-ink whitespace-nowrap">
                {ROLE_META[user.role]?.label || user.role}
              </span>
            </div>

            {capabilities.isReadOnly && (
              <span className="hidden xl:inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-md bg-[#C6A14A]/15 text-[#8A6A1F] dark:text-[#E5CC83] border border-[#C6A14A]/35">
                <ShieldAlert className="w-3.5 h-3.5" />
                Read-Only
              </span>
            )}

            <ThemeToggle />

            <button
              onClick={() => resetDemoData()}
              disabled={isSyncing}
              className="control-surface inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink disabled:opacity-50"
              title={isLiveMode ? 'Refresh Live Supabase Data' : 'Reset Demo Data'}
            >
              <RotateCcw className={cn('w-3.5 h-3.5', isSyncing && 'animate-spin')} />
              <span className="hidden sm:inline">{isLiveMode ? 'Sync' : 'Reset'}</span>
            </button>

            <div className="flex items-center gap-2 pl-2 border-l border-line">
              <div className="w-7 h-7 rounded-full bg-[#0F766E] text-white text-[11px] font-mono font-bold flex items-center justify-center">
                {user.avatar_initials}
              </div>
              <button
                onClick={async () => {
                  await logout();
                  onNavigate('/login');
                }}
                className="p-1.5 rounded-md text-muted hover:text-rose-400 hover:bg-hover"
                title="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        <main
          className={
            isFullHeightChat
              ? 'flex-1 min-h-0 flex flex-col overflow-hidden w-full'
              : 'flex-1 p-6 max-w-[1440px] w-full mx-auto'
          }
        >
          {children}
        </main>
      </div>

      {/* Global Command Palette (Ctrl+K / Cmd+K) */}
      {cmdOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-overlay backdrop-blur-sm p-4" onClick={() => setCmdOpen(false)}>
          <div className="w-full max-w-lg bg-surface text-ink rounded-xl shadow-elevated overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2.5 px-4 py-3 bg-input border-b border-line">
              <Search className="w-4 h-4 text-muted" />
              <input
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Search pages, customers, SKUs, or invoices..."
                className="flex-1 text-sm bg-input text-ink placeholder:text-muted focus:outline-none"
              />
              <button onClick={() => setCmdOpen(false)} className="text-xs font-mono text-muted hover:text-ink">ESC</button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-line">
              {cmdResults.map((res, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    onNavigate(res.path);
                    setCmdOpen(false);
                    setCmdQuery('');
                  }}
                  className="w-full px-4 py-2.5 text-left hover:bg-hover flex items-center justify-between text-xs transition-colors"
                >
                  <span className="font-medium text-ink">{res.label}</span>
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-elevated border border-line text-muted">{res.type}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
