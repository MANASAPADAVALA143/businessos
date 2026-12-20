import { RoleCode, UserProfile } from '@/types/domain';

export type PermissionKey =
  | 'sales:write'
  | 'sales:approve_quote'
  | 'sales:convert_order'
  | 'delivery:dispatch'
  | 'procurement:write'
  | 'procurement:approve_pr'
  | 'inventory:write'
  | 'finance:draft'
  | 'finance:post_journal'
  | 'finance:record_receipt'
  | 'finance:approve_bill'
  | 'workflow:approve'
  | 'documents:upload'
  | 'ai:ask'
  | 'ai:review_approve'
  | 'ai:manage_policies'
  | 'admin:manage';

export const DEMO_USERS: Record<RoleCode, UserProfile> = {
  OWNER_ADMIN: {
    id: 'usr-owner-01',
    email: 'aarav.sharma@astertrading.in',
    full_name: 'Aarav Sharma',
    role: 'OWNER_ADMIN',
    department: 'Executive',
    branch_id: 'br-hyd',
    avatar_initials: 'AS',
  },
  SALES: {
    id: 'usr-sales-01',
    email: 'priya.nair@astertrading.in',
    full_name: 'Priya Nair',
    role: 'SALES',
    department: 'Sales & CRM',
    branch_id: 'br-hyd',
    avatar_initials: 'PN',
  },
  PROCUREMENT: {
    id: 'usr-proc-01',
    email: 'vikram.rao@astertrading.in',
    full_name: 'Vikram Rao',
    role: 'PROCUREMENT',
    department: 'Procurement',
    branch_id: 'br-hyd',
    avatar_initials: 'VR',
  },
  WAREHOUSE: {
    id: 'usr-wh-01',
    email: 'karthik.reddy@astertrading.in',
    full_name: 'Karthik Reddy',
    role: 'WAREHOUSE',
    department: 'Warehouse & Logistics',
    branch_id: 'br-hyd',
    avatar_initials: 'KR',
  },
  FINANCE_MAKER: {
    id: 'usr-finm-01',
    email: 'sneha.joshi@astertrading.in',
    full_name: 'Sneha Joshi',
    role: 'FINANCE_MAKER',
    department: 'Finance & Accounts',
    branch_id: 'br-hyd',
    avatar_initials: 'SJ',
  },
  FINANCE_APPROVER: {
    id: 'usr-fina-01',
    email: 'rajesh.kulkarni@astertrading.in',
    full_name: 'Rajesh Kulkarni',
    role: 'FINANCE_APPROVER',
    department: 'Finance & Accounts',
    branch_id: 'br-hyd',
    avatar_initials: 'RK',
  },
  AUDITOR: {
    id: 'usr-aud-01',
    email: 'meera.iyer@astertrading.in',
    full_name: 'Meera Iyer',
    role: 'AUDITOR',
    department: 'Internal Audit',
    branch_id: 'br-blr',
    avatar_initials: 'MI',
  },
};

export const ROLE_META: Record<RoleCode, { label: string; badgeClass: string; summary: string }> = {
  OWNER_ADMIN: {
    label: 'Owner / Admin',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    summary: 'Full access to all modules, approvals, AI policies, and admin settings.',
  },
  SALES: {
    label: 'Sales',
    badgeClass: 'bg-teal-500/20 text-teal-300 border-teal-500/40',
    summary: 'Leads, Customers, Quotations, Sales Orders (no journal posting or high-discount self-approval).',
  },
  PROCUREMENT: {
    label: 'Procurement',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    summary: 'Vendors, Purchase Requisitions, POs (Maker-Checker blocks self-approval of PRs).',
  },
  WAREHOUSE: {
    label: 'Warehouse',
    badgeClass: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
    summary: 'Stock Balances, Ledger, Transfers, Pick Lists, Shipments, Goods Receipts (GRN).',
  },
  FINANCE_MAKER: {
    label: 'Finance Maker',
    badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    summary: 'Draft Invoices, Supplier Bills, Expenses, Draft Journals (cannot post final journals).',
  },
  FINANCE_APPROVER: {
    label: 'Finance Approver',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    summary: 'Approves invoices/expenses, posts balanced double-entry journals, records customer receipts.',
  },
  AUDITOR: {
    label: 'Auditor (Read-Only)',
    badgeClass: 'bg-slate-500/20 text-slate-300 border-slate-500/40',
    summary: 'Strict read-only access across ledgers, reports, AI logs, and audit events.',
  },
};

const PERMISSION_MAP: Record<RoleCode, PermissionKey[]> = {
  OWNER_ADMIN: [
    'sales:write',
    'sales:approve_quote',
    'sales:convert_order',
    'delivery:dispatch',
    'procurement:write',
    'procurement:approve_pr',
    'inventory:write',
    'finance:draft',
    'finance:post_journal',
    'finance:record_receipt',
    'finance:approve_bill',
    'workflow:approve',
    'documents:upload',
    'ai:ask',
    'ai:review_approve',
    'ai:manage_policies',
    'admin:manage',
  ],
  SALES: ['sales:write', 'sales:convert_order', 'documents:upload', 'ai:ask'],
  PROCUREMENT: ['procurement:write', 'documents:upload', 'ai:ask'],
  WAREHOUSE: ['delivery:dispatch', 'inventory:write', 'documents:upload', 'ai:ask'],
  FINANCE_MAKER: ['finance:draft', 'finance:record_receipt', 'documents:upload', 'ai:ask'],
  FINANCE_APPROVER: [
    'sales:approve_quote',
    'procurement:approve_pr',
    'finance:draft',
    'finance:post_journal',
    'finance:record_receipt',
    'finance:approve_bill',
    'workflow:approve',
    'documents:upload',
    'ai:ask',
    'ai:review_approve',
  ],
  AUDITOR: [],
};

export function hasPermission(role: RoleCode, permission: PermissionKey): boolean {
  return PERMISSION_MAP[role]?.includes(permission) ?? false;
}

export function getDeniedReason(role: RoleCode, permission: PermissionKey): string {
  if (role === 'AUDITOR') {
    return 'Read-Only Auditor role: All create, edit, approve, and post actions are disabled.';
  }
  return `Role ${ROLE_META[role].label} does not have "${permission}" permission.`;
}
