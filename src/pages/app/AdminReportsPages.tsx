import React from 'react';
import { Download } from 'lucide-react';
import { PageHeader, StatusBadge } from '@/components/common';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import { DEMO_USERS, ROLE_META } from '@/lib/rbac';
import { exportToCsv, formatDateTimeIN, formatINR } from '@/lib/utils';
import { useApp } from '@/services/store';
import { RoleCode } from '@/types/domain';

export const AdminReportsPage: React.FC<{ section: string }> = ({ section }) => {
  const { db } = useApp();
  const tenant = db.tenants.find((t) => t.id === db.activeTenantId) || db.tenants[0];

  if (section === 'reports') {
    const totalSales = db.sales_invoices.reduce((s, i) => s + i.grand_total, 0);
    const totalStockVal = db.stock_balances.reduce((s, b) => s + b.on_hand_qty * b.avg_unit_cost, 0);
    const totalAr = db.sales_invoices.reduce((s, i) => s + i.balance_due, 0);

    return (
      <div className="space-y-6">
        <PageHeader
          title="Business Intelligence & Reports"
          description="Operational & financial KPIs reconciled to transactional ledgers"
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCsv(
                  'gnanova_ar_report.csv',
                  db.sales_invoices.map((i) => ({
                    Invoice: i.invoice_no,
                    Customer: i.customer_name,
                    DueDate: i.due_date,
                    Total: i.grand_total,
                    BalanceDue: i.balance_due,
                    Status: i.status,
                  }))
                )
              }
            >
              <Download className="w-4 h-4" /> Export AR CSV
            </Button>
          }
        />
        <div className="grid sm:grid-cols-3 gap-4">
          <Card><CardContent className="pt-5"><div className="text-xs text-muted">Gross Sales Invoiced</div><div className="text-2xl font-bold font-mono tabular-nums mt-1">{formatINR(totalSales)}</div></CardContent></Card>
          <Card><CardContent className="pt-5"><div className="text-xs text-muted">Inventory Asset Valuation</div><div className="text-2xl font-bold font-mono tabular-nums mt-1">{formatINR(totalStockVal)}</div></CardContent></Card>
          <Card><CardContent className="pt-5"><div className="text-xs text-muted">Open Receivables (AR)</div><div className="text-2xl font-bold font-mono tabular-nums text-rose-600 mt-1">{formatINR(totalAr)}</div></CardContent></Card>
        </div>
      </div>
    );
  }

  if (section === 'company') {
    return (
      <div className="space-y-4">
        <PageHeader title="Company Profile" description="Tenant configuration and fiscal settings" />
        <Card>
          <CardContent className="pt-6 grid sm:grid-cols-2 gap-4 text-xs">
            <div><div className="text-muted">Legal Entity Name</div><div className="font-bold text-ink text-sm mt-0.5">{tenant.legal_name}</div></div>
            <div><div className="text-muted">GSTIN / Tax ID</div><div className="font-mono font-bold text-ink text-sm mt-0.5">{tenant.tax_no}</div></div>
            <div><div className="text-muted">Industry Pack</div><div className="font-semibold text-[#0F766E] dark:text-teal-300 mt-0.5">{tenant.industry_pack}</div></div>
            <div><div className="text-muted">Base Currency & Timezone</div><div className="font-semibold text-ink mt-0.5">{tenant.currency} • {tenant.timezone}</div></div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (section === 'branches') {
    return (
      <div className="space-y-4">
        <PageHeader title="Branches & Warehouses" description="Multi-branch operational footprint" />
        <div className="grid md:grid-cols-2 gap-4">
          {db.branches.map((b) => (
            <Card key={b.id}>
              <CardHeader><CardTitle>{b.code} — {b.name}</CardTitle><StatusBadge status={b.status} /></CardHeader>
              <CardContent className="text-xs text-muted">
                {b.city}, {b.state} {b.is_hq ? '• Head Office' : ''}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'users') {
    return (
      <div className="space-y-4">
        <PageHeader title="Workspace Users" description="7 seeded role personas for QA & operational access" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(Object.keys(DEMO_USERS) as RoleCode[]).map((r) => {
                  const u = DEMO_USERS[r];
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-semibold text-ink">{u.full_name}</td>
                      <td className="px-4 py-3 font-mono text-muted">{u.email}</td>
                      <td className="px-4 py-3">{u.department}</td>
                      <td className="px-4 py-3"><StatusBadge status={u.role} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'roles') {
    return (
      <div className="space-y-4">
        <PageHeader title="Roles & RBAC Matrix" description="Role-aware UI guards & database-enforced permissions" />
        <div className="grid md:grid-cols-2 gap-4">
          {(Object.keys(ROLE_META) as RoleCode[]).map((r) => (
            <Card key={r}>
              <CardContent className="pt-5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-ink font-display">{ROLE_META[r].label}</span>
                  <span className="font-mono text-[11px] text-muted">{r}</span>
                </div>
                <p className="text-xs text-muted">{ROLE_META[r].summary}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  // audit-logs
  return (
    <div className="space-y-4">
      <PageHeader title="Immutable Audit Logs" description="Complete actor, action, entity, and timestamp trail" />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-elevated border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {db.audit_events.map((ev) => (
                <tr key={ev.id}>
                  <td className="px-4 py-3 text-muted whitespace-nowrap">{formatDateTimeIN(ev.created_at)}</td>
                  <td className="px-4 py-3 font-medium">{ev.actor_name} <span className="text-[10px] text-muted">({ev.actor_role})</span></td>
                  <td className="px-4 py-3"><StatusBadge status={ev.action} /></td>
                  <td className="px-4 py-3 font-mono font-semibold">{ev.entity_no}</td>
                  <td className="px-4 py-3 text-muted">{ev.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
