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
  permission?: string;
}

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  matchPrefix?: string;
  subNav?: SubNavItem[];
  status?: 'live' | 'planned';
  permission?: string;
  roles?: string[];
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
        roles: ['owner', 'procurement_manager', 'approver', 'hr_manager', 'auditor'],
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
          { label: 'Leads', to: '/sales/leads', permission: 'sales.read' },
          { label: 'Pipeline', to: '/sales/opportunities', permission: 'sales.read' },
          { label: 'Customers', to: '/sales/customers', permission: 'customers.read' },
          { label: 'Quotations', to: '/sales/quotations', permission: 'quotations.read' },
          { label: 'Orders', to: '/sales/orders', permission: 'sales_orders.read' },
          { label: 'Invoices', to: '/sales/invoices', permission: 'invoices.read' },
          { label: 'Follow-ups', to: '/sales/follow-ups', permission: 'sales.read' },
          { label: 'Intelligence', to: '/sales/intelligence', permission: 'sales.read' },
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
        roles: ['owner', 'warehouse_manager', 'auditor'],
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
          { label: 'Receivables (AR)', to: '/finance/ar', permission: 'finance.ar.read' },
          { label: 'Payables (AP)', to: '/finance/ap', permission: 'finance.ap.read' },
          { label: 'Expenses', to: '/finance/expenses', permission: 'finance.read' },
          { label: 'Cash & Bank', to: '/finance/banking', permission: 'finance.bank.read' },
          { label: 'Journals', to: '/finance/journals', permission: 'finance.journals.read' },
          { label: 'Reports', to: '/finance/reports', permission: 'finance.read' },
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
          { label: 'Employees', to: '/people/employees', permission: 'hr.employees.read' },
          { label: 'Recruitment', to: '/people/recruitment', permission: 'hr.recruitment.read' },
          { label: 'Attendance', to: '/people/attendance', permission: 'hr.attendance.read' },
          { label: 'Leave', to: '/people/leave', permission: 'hr.leave.read' },
          { label: 'Expenses', to: '/people/expenses', permission: 'hr.expenses.read' },
          { label: 'Payroll', to: '/people/payroll', permission: 'hr.payroll.review' },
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
          { label: 'Assistants', to: '/ai' },
          { label: 'Orchestrator', to: '/ai/orchestrator', permission: 'agents.manage' },
          { label: 'Review Queue', to: '/ai/activity' },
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
          { label: 'Branches', to: '/admin/branches', permission: 'tenant.org.read' },
          { label: 'Users & Roles', to: '/admin/users', permission: 'users.read' },
          { label: 'Permissions', to: '/admin/permissions', permission: 'roles.read' },
          { label: 'Integrations', to: '/admin/integrations', permission: 'integrations.read' },
          { label: 'Audit Logs', to: '/admin/audit-logs', permission: 'audit.read' },
        ],
      },
    ],
  },
];

export function isNavRoleAllowed(
  item: { roles?: string[] },
  roleCodes: string[],
  isOwner: boolean,
): boolean {
  if (isOwner || !item.roles || item.roles.length === 0) return true;
  if (roleCodes.length === 0) return true;
  return item.roles.some((r) => roleCodes.includes(r));
}

export function filterNavGroups(
  groups: NavGroup[],
  hasPermission: (key: string) => boolean,
  roleCodes: string[] = [],
  isOwner = false,
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => (!item.permission || hasPermission(item.permission)) && isNavRoleAllowed(item, roleCodes, isOwner),
      ),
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
  if (pathname === '/notifications') return { group: 'Core', label: 'Notifications' };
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
