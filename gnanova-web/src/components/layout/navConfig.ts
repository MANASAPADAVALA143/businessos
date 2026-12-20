import {
  Boxes,
  Cpu,
  FolderOpen,
  LayoutDashboard,
  type LucideIcon,
  Settings,
  ShieldAlert,
  ShoppingBag,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';

export interface SubNavItem {
  label: string;
  to: string;
}

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  matchPrefix?: string;
  subNav?: SubNavItem[];
  status?: 'live' | 'planned';
  permission?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * Simplified, low-clutter SaaS navigation:
 * 4 groups · 10 primary items (all active modules, zero duplicates, zero dead "Soon" links).
 * Sub-pages live cleanly inside horizontal module tabs and remain searchable via Ctrl+K.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Core',
    items: [
      { label: 'Home', to: '/', icon: LayoutDashboard },
      {
        label: 'Approvals',
        to: '/approvals',
        icon: ShieldAlert,
        matchPrefix: '/approvals',
        permission: 'workflows.read',
        subNav: [
          { label: 'Approval Queue', to: '/approvals' },
          { label: 'My Tasks', to: '/tasks' },
          { label: 'Workflows', to: '/workspace/workflows' },
          { label: 'Notifications', to: '/notifications' },
        ],
      },
    ],
  },
  {
    label: 'Operations',
    items: [
      {
        label: 'Sales & CRM',
        to: '/sales',
        icon: TrendingUp,
        matchPrefix: '/sales',
        permission: 'sales.read',
        subNav: [
          { label: 'Overview', to: '/sales' },
          { label: 'Leads', to: '/sales/leads' },
          { label: 'Pipeline', to: '/sales/opportunities' },
          { label: 'Customers', to: '/sales/customers' },
          { label: 'Quotations', to: '/sales/quotations' },
          { label: 'Orders', to: '/sales/orders' },
          { label: 'Invoices', to: '/sales/invoices' },
          { label: 'Follow-ups', to: '/sales/follow-ups' },
          { label: 'Intelligence', to: '/sales/intelligence' },
        ],
      },
      {
        label: 'Procurement',
        to: '/procurement',
        icon: ShoppingBag,
        matchPrefix: '/procurement',
        permission: 'procurement.read',
        subNav: [
          { label: 'Overview & PRs', to: '/procurement' },
          { label: 'Vendors', to: '/procurement/vendors' },
          { label: 'Purchase Orders', to: '/procurement/orders' },
          { label: 'Goods Receipts', to: '/procurement/grn' },
        ],
      },
      {
        label: 'Inventory',
        to: '/inventory/products',
        icon: Boxes,
        matchPrefix: '/inventory',
        permission: 'inventory.read',
        subNav: [
          { label: 'Products', to: '/inventory/products' },
          { label: 'Warehouses', to: '/inventory/warehouses' },
          { label: 'Movements', to: '/inventory/movements' },
          { label: 'Transfers', to: '/inventory/transfers' },
          { label: 'Adjustments', to: '/inventory/adjustments' },
          { label: 'Counts', to: '/inventory/counts' },
          { label: 'Pick Lists', to: '/operations/pick-lists' },
          { label: 'Dispatch', to: '/operations/dispatch' },
          { label: 'Deliveries', to: '/operations/deliveries' },
          { label: 'Returns', to: '/operations/returns' },
        ],
      },
    ],
  },
  {
    label: 'Finance & People',
    items: [
      {
        label: 'Finance',
        to: '/finance',
        icon: Wallet,
        matchPrefix: '/finance',
        permission: 'finance.read',
        subNav: [
          { label: 'Overview', to: '/finance' },
          { label: 'Payables (AP)', to: '/finance/ap' },
          { label: 'Expenses', to: '/finance/expenses' },
          { label: 'Cash & Bank', to: '/finance/banking' },
          { label: 'Journals', to: '/finance/journals' },
          { label: 'Reports', to: '/finance/reports' },
        ],
      },
      {
        label: 'People (HR)',
        to: '/people',
        icon: Users,
        matchPrefix: '/people',
        permission: 'hr.employees.read',
        subNav: [
          { label: 'Overview', to: '/people' },
          { label: 'Employees', to: '/people/employees' },
          { label: 'Recruitment', to: '/people/recruitment' },
          { label: 'Attendance', to: '/people/attendance' },
          { label: 'Leave', to: '/people/leave' },
          { label: 'Expenses', to: '/people/expenses' },
          { label: 'Payroll', to: '/people/payroll' },
        ],
      },
      { label: 'Documents', to: '/workspace/documents', icon: FolderOpen, matchPrefix: '/workspace/documents', permission: 'documents.read' },
    ],
  },
  {
    label: 'Intelligence & Admin',
    items: [
      {
        label: 'AI Assistants',
        to: '/ai',
        icon: Cpu,
        matchPrefix: '/ai',
        permission: 'agents.read',
        subNav: [
          { label: 'Overview', to: '/ai' },
          { label: 'Sales Agent', to: '/ai/sales-agent' },
          { label: 'HR Assistant', to: '/ai/hr-assistant' },
          { label: 'Activity', to: '/ai/activity' },
          { label: 'Insights', to: '/ai/recommendations' },
        ],
      },
      {
        label: 'Settings',
        to: '/admin/company',
        icon: Settings,
        matchPrefix: '/admin',
        permission: 'tenant.org.read',
        subNav: [
          { label: 'Company', to: '/admin/company' },
          { label: 'Branches', to: '/admin/branches' },
          { label: 'Users & Roles', to: '/admin/users' },
          { label: 'Permissions', to: '/admin/permissions' },
          { label: 'Integrations', to: '/admin/integrations' },
          { label: 'Audit Logs', to: '/admin/audit-logs' },
        ],
      },
    ],
  },
];

export function filterNavGroups(
  groups: NavGroup[],
  hasPermission: (key: string) => boolean,
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.permission || hasPermission(item.permission)),
    }))
    .filter((group) => group.items.length > 0);
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.to === '/') return pathname === '/';
  if (item.subNav?.some((s) => s.to === pathname)) return true;
  if (item.matchPrefix) return pathname === item.matchPrefix || pathname.startsWith(`${item.matchPrefix}/`);
  return pathname === item.to;
}

export function findActiveNavItem(pathname: string): NavItem | null {
  for (const g of NAV_GROUPS) {
    for (const item of g.items) {
      if (isNavItemActive(item, pathname)) return item;
    }
  }
  return null;
}

export function findNavMeta(pathname: string): { group: string; label: string } {
  for (const g of NAV_GROUPS) {
    for (const item of g.items) {
      if (item.subNav) {
        const sub = item.subNav.find((s) => s.to === pathname);
        if (sub) return { group: item.label, label: sub.label };
      }
      if (isNavItemActive(item, pathname)) {
        return { group: g.label, label: item.label };
      }
    }
  }
  return { group: 'Core', label: 'Command Centre' };
}
