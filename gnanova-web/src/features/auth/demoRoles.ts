export interface DemoRoleAccount {
  code: string;
  label: string;
  scope: string;
  email: string;
}

/**
 * Exact 8 roles from the Blueprint (Sec 15) & Master Development Prompt (Part 1–3):
 * Owner / Admin (primary button) + 7 operational & governance roles below.
 */
export const DEMO_ROLE_ACCOUNTS: DemoRoleAccount[] = [
  { code: 'sales_manager', label: 'Sales', scope: 'Leads, quotes, orders & AI', email: 'demo.sales.manager@gnanova.app' },
  { code: 'procurement_manager', label: 'Procurement', scope: 'PRs, vendors, POs & GRNs', email: 'demo.procurement@gnanova.app' },
  { code: 'warehouse_manager', label: 'Warehouse', scope: 'Stock, pick lists & dispatch', email: 'demo.warehouse@gnanova.app' },
  { code: 'finance_manager', label: 'Finance Maker', scope: 'AR, AP, bills & journal drafts', email: 'demo.finance@gnanova.app' },
  { code: 'approver', label: 'Finance Approver', scope: 'Maker-checker & approvals', email: 'demo.approver@gnanova.app' },
  { code: 'hr_manager', label: 'HR Manager', scope: 'Staff, leave, payroll & HR AI', email: 'demo.hr@gnanova.app' },
  { code: 'auditor', label: 'Auditor', scope: 'Read-only audit & compliance', email: 'demo.auditor@gnanova.app' },
];
