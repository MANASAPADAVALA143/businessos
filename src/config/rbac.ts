import { AgentCode, RoleCode } from '@/types/domain';

export type SidebarSectionId =
  | 'overview'
  | 'sales'
  | 'procurement'
  | 'inventory'
  | 'delivery'
  | 'finance'
  | 'people'
  | 'workflows'
  | 'documents'
  | 'ai'
  | 'reports';

export interface RoleCapabilities {
  isReadOnly: boolean;
  canManageSales: boolean;
  canManageProcurement: boolean;
  canExecuteWarehouse: boolean;
  canPrepareFinance: boolean;
  canApprove: boolean;
  canAdminister: boolean;
}

export interface RoleRbacConfig {
  role: RoleCode;
  label: string;
  deskTitle: string;
  deskSubtitle: string;
  sidebarSections: SidebarSectionId[];
  allowedRoutes: string[];
  capabilities: RoleCapabilities;
  defaultAgentCode: AgentCode;
}

export const ALL_APP_ROUTES: string[] = [
  '/app/dashboard',
  '/app/tasks',
  '/app/sales/leads',
  '/app/sales/customers',
  '/app/sales/quotations',
  '/app/sales/orders',
  '/app/sales/invoices',
  '/app/sales/receipts',
  '/app/sales/returns',
  '/app/procurement/requisitions',
  '/app/procurement/vendors',
  '/app/procurement/orders',
  '/app/procurement/grn',
  '/app/procurement/invoices',
  '/app/inventory/items',
  '/app/inventory/warehouses',
  '/app/inventory/ledger',
  '/app/inventory/transfers',
  '/app/delivery/pick-lists',
  '/app/delivery/shipments',
  '/app/delivery/returns',
  '/app/finance/ar',
  '/app/finance/ap',
  '/app/finance/expenses',
  '/app/finance/banking',
  '/app/finance/journals',
  '/app/finance/coa',
  '/app/finance/reports',
  '/app/people/employees',
  '/app/people/attendance',
  '/app/people/leave',
  '/app/people/expenses',
  '/app/workflows/inbox',
  '/app/workflows/history',
  '/app/documents/library',
  '/app/documents/extraction',
  '/app/ai/overview',
  '/app/ai/ask',
  '/app/ai/runs',
  '/app/ai/review-queue',
  '/app/ai/policies',
  '/app/reports',
  '/app/admin/company',
  '/app/admin/branches',
  '/app/admin/users',
  '/app/admin/roles',
  '/app/admin/audit-logs',
];

export const RBAC_CONFIG: Record<RoleCode, RoleRbacConfig> = {
  OWNER_ADMIN: {
    role: 'OWNER_ADMIN',
    label: 'Owner / Admin',
    deskTitle: 'Executive Command Centre',
    deskSubtitle: 'Cross-functional revenue, receivables, inventory risk, treasury & AI governance',
    sidebarSections: [
      'overview',
      'sales',
      'procurement',
      'inventory',
      'delivery',
      'finance',
      'people',
      'workflows',
      'documents',
      'ai',
      'reports',
    ],
    allowedRoutes: ALL_APP_ROUTES,
    capabilities: {
      isReadOnly: false,
      canManageSales: true,
      canManageProcurement: true,
      canExecuteWarehouse: true,
      canPrepareFinance: true,
      canApprove: true,
      canAdminister: true,
    },
    defaultAgentCode: 'ORCHESTRATOR',
  },
  SALES: {
    role: 'SALES',
    label: 'Sales',
    deskTitle: 'Revenue & Pipeline Desk',
    deskSubtitle: 'Quotations, confirmed sales orders, customer receivables & credit utilization',
    sidebarSections: ['overview', 'sales', 'inventory', 'delivery', 'ai'],
    allowedRoutes: [
      '/app/dashboard',
      '/app/tasks',
      '/app/sales/leads',
      '/app/sales/customers',
      '/app/sales/quotations',
      '/app/sales/orders',
      '/app/sales/invoices',
      '/app/sales/returns',
      '/app/inventory/items',
      '/app/delivery/shipments',
      '/app/ai/ask',
      '/app/ai/runs',
    ],
    capabilities: {
      isReadOnly: false,
      canManageSales: true,
      canManageProcurement: false,
      canExecuteWarehouse: false,
      canPrepareFinance: false,
      canApprove: false,
      canAdminister: false,
    },
    defaultAgentCode: 'SALES_AGENT',
  },
  PROCUREMENT: {
    role: 'PROCUREMENT',
    label: 'Procurement',
    deskTitle: 'Sourcing & Vendor Control Desk',
    deskSubtitle: 'Requisitions, purchase orders, 3-way match variances & replenishment drafts',
    sidebarSections: ['overview', 'procurement', 'inventory', 'documents', 'workflows', 'ai'],
    allowedRoutes: [
      '/app/dashboard',
      '/app/tasks',
      '/app/procurement/requisitions',
      '/app/procurement/orders',
      '/app/procurement/grn',
      '/app/procurement/invoices',
      '/app/procurement/vendors',
      '/app/inventory/items',
      '/app/inventory/warehouses',
      '/app/inventory/ledger',
      '/app/documents/library',
      '/app/documents/extraction',
      '/app/workflows/inbox',
      '/app/ai/ask',
      '/app/ai/review-queue',
    ],
    capabilities: {
      isReadOnly: false,
      canManageSales: false,
      canManageProcurement: true,
      canExecuteWarehouse: false,
      canPrepareFinance: false,
      canApprove: false,
      canAdminister: false,
    },
    defaultAgentCode: 'PROCUREMENT_AGENT',
  },
  WAREHOUSE: {
    role: 'WAREHOUSE',
    label: 'Warehouse',
    deskTitle: 'Fulfillment & Stock Operations Desk',
    deskSubtitle: 'Outbound order dispatch, inward GRN receiving, stock balances & inter-warehouse transfers',
    sidebarSections: ['overview', 'inventory', 'delivery', 'procurement', 'documents', 'ai'],
    allowedRoutes: [
      '/app/dashboard',
      '/app/tasks',
      '/app/inventory/items',
      '/app/inventory/warehouses',
      '/app/inventory/ledger',
      '/app/inventory/transfers',
      '/app/delivery/pick-lists',
      '/app/delivery/shipments',
      '/app/delivery/returns',
      '/app/procurement/grn',
      '/app/documents/library',
      '/app/ai/ask',
    ],
    capabilities: {
      isReadOnly: false,
      canManageSales: false,
      canManageProcurement: false,
      canExecuteWarehouse: true,
      canPrepareFinance: false,
      canApprove: false,
      canAdminister: false,
    },
    defaultAgentCode: 'INVENTORY_AGENT',
  },
  FINANCE_MAKER: {
    role: 'FINANCE_MAKER',
    label: 'Finance Maker',
    deskTitle: 'Accounting & Document Processing Desk',
    deskSubtitle: 'Supplier bill OCR extraction, AR/AP ageing, draft receipts & double-entry journals',
    sidebarSections: ['overview', 'finance', 'sales', 'procurement', 'documents', 'ai'],
    allowedRoutes: [
      '/app/dashboard',
      '/app/tasks',
      '/app/finance/coa',
      '/app/finance/journals',
      '/app/finance/banking',
      '/app/finance/ar',
      '/app/finance/ap',
      '/app/finance/expenses',
      '/app/finance/reports',
      '/app/sales/invoices',
      '/app/sales/receipts',
      '/app/procurement/invoices',
      '/app/documents/library',
      '/app/documents/extraction',
      '/app/ai/ask',
      '/app/ai/runs',
    ],
    capabilities: {
      isReadOnly: false,
      canManageSales: false,
      canManageProcurement: false,
      canExecuteWarehouse: false,
      canPrepareFinance: true,
      canApprove: false,
      canAdminister: false,
    },
    defaultAgentCode: 'DOCUMENT_AGENT',
  },
  FINANCE_APPROVER: {
    role: 'FINANCE_APPROVER',
    label: 'Finance Approver',
    deskTitle: 'Checker Sign-Off & Treasury Desk',
    deskSubtitle: 'Maker-Checker approvals, AI HITL sign-offs, cash treasury & overdue receivables',
    sidebarSections: ['overview', 'workflows', 'ai', 'finance', 'sales', 'procurement', 'reports'],
    allowedRoutes: [
      '/app/dashboard',
      '/app/tasks',
      '/app/workflows/inbox',
      '/app/workflows/history',
      '/app/ai/review-queue',
      '/app/ai/ask',
      '/app/ai/runs',
      '/app/ai/policies',
      '/app/finance/ar',
      '/app/finance/ap',
      '/app/finance/expenses',
      '/app/finance/banking',
      '/app/finance/journals',
      '/app/finance/coa',
      '/app/finance/reports',
      '/app/sales/quotations',
      '/app/sales/invoices',
      '/app/sales/receipts',
      '/app/procurement/requisitions',
      '/app/procurement/orders',
      '/app/procurement/invoices',
      '/app/admin/audit-logs',
    ],
    capabilities: {
      isReadOnly: false,
      canManageSales: false,
      canManageProcurement: false,
      canExecuteWarehouse: false,
      canPrepareFinance: false,
      canApprove: true,
      canAdminister: false,
    },
    defaultAgentCode: 'CFO_AGENT',
  },
  AUDITOR: {
    role: 'AUDITOR',
    label: 'Auditor (Read-Only)',
    deskTitle: 'Compliance, Ledger & AI Governance Desk',
    deskSubtitle: 'Immutable double-entry journals, stock ledgers, AI run observability & audit logs',
    sidebarSections: ['overview', 'finance', 'inventory', 'workflows', 'documents', 'ai', 'reports'],
    allowedRoutes: [
      '/app/dashboard',
      '/app/tasks',
      '/app/finance/journals',
      '/app/finance/coa',
      '/app/finance/reports',
      '/app/finance/ar',
      '/app/finance/ap',
      '/app/inventory/ledger',
      '/app/workflows/history',
      '/app/documents/library',
      '/app/ai/runs',
      '/app/ai/policies',
      '/app/reports',
      '/app/admin/audit-logs',
    ],
    capabilities: {
      isReadOnly: true,
      canManageSales: false,
      canManageProcurement: false,
      canExecuteWarehouse: false,
      canPrepareFinance: false,
      canApprove: false,
      canAdminister: false,
    },
    defaultAgentCode: 'ORCHESTRATOR',
  },
};

export function isRouteAllowed(role: RoleCode, path: string): boolean {
  const cfg = RBAC_CONFIG[role];
  if (!cfg) return path === '/app/dashboard';
  return cfg.allowedRoutes.includes(path);
}

export function getRoleCapabilities(role: RoleCode): RoleCapabilities {
  return RBAC_CONFIG[role].capabilities;
}
