export interface DemoRoleAccount {
  code: string;
  label: string;
  email: string;
}

/** Confirmed demo accounts on Gnanova Demo Traders. Owner stays on VITE_DEMO_EMAIL. */
export const DEMO_ROLE_ACCOUNTS: DemoRoleAccount[] = [
  { code: 'sales_manager', label: 'Sales Manager', email: 'demo.sales.manager@gnanova.app' },
  { code: 'salesperson', label: 'Salesperson', email: 'demo.salesperson@gnanova.app' },
  { code: 'procurement_manager', label: 'Procurement', email: 'demo.procurement@gnanova.app' },
  { code: 'warehouse_manager', label: 'Warehouse', email: 'demo.warehouse@gnanova.app' },
  { code: 'finance_manager', label: 'Finance', email: 'demo.finance@gnanova.app' },
  { code: 'hr_manager', label: 'HR Manager', email: 'demo.hr@gnanova.app' },
  { code: 'employee', label: 'Employee', email: 'demo.employee@gnanova.app' },
  { code: 'approver', label: 'Approver', email: 'demo.approver@gnanova.app' },
  { code: 'auditor', label: 'Auditor', email: 'demo.auditor@gnanova.app' },
];
