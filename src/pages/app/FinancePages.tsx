import React, { useState } from 'react';
import { Landmark, Plus, Scale } from 'lucide-react';
import { GuardedButton, PageHeader, StatusBadge } from '@/components/common';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Modal, Select } from '@/components/ui';
import { formatDateIN, formatINR, generateId } from '@/lib/utils';
import { useApp } from '@/services/store';

export const FinancePage: React.FC<{ section: string }> = ({ section }) => {
  const { db, postManualJournal } = useApp();
  const [jeModal, setJeModal] = useState(false);
  const [jeDate, setJeDate] = useState('2026-12-12');
  const [jeDesc, setJeDesc] = useState('Monthly warehouse utility accrual');
  const [drAcc, setDrAcc] = useState('5200');
  const [crAcc, setCrAcc] = useState('1000');
  const [drAmt, setDrAmt] = useState(12500);
  const [crAmt, setCrAmt] = useState(12500);

  if (section === 'ar') {
    return (
      <div className="space-y-4">
        <PageHeader title="Accounts Receivable (AR) Ageing" description="Open customer balances and overdue tracking" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Invoice Total</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.sales_invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-hover">
                    <td className="px-4 py-3 font-mono font-bold text-navy-900">{inv.invoice_no}</td>
                    <td className="px-4 py-3 font-medium">{inv.customer_name}</td>
                    <td className="px-4 py-3 text-muted">{formatDateIN(inv.due_date)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(inv.grand_total)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">{formatINR(inv.balance_due)}</td>
                    <td className="px-4 py-3"><StatusBadge status={inv.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'ap') {
    return (
      <div className="space-y-4">
        <PageHeader title="Accounts Payable (AP)" description="Open supplier bills and 3-way match status" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Billed Amount</th>
                  <th className="px-4 py-3 text-right">Variance</th>
                  <th className="px-4 py-3">Match</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.supplier_invoices.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-mono font-bold">{b.bill_no}</td>
                    <td className="px-4 py-3 font-medium">{b.vendor_name}</td>
                    <td className="px-4 py-3 text-muted">{formatDateIN(b.due_date)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">{formatINR(b.billed_amount)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-rose-600">{formatINR(b.variance_amount)}</td>
                    <td className="px-4 py-3"><StatusBadge status={b.match_status} /></td>
                    <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'expenses') {
    return (
      <div className="space-y-4">
        <PageHeader title="Operating Expenses" description="Recorded freight, utilities, and operating expense vouchers" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Expense #</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Payee</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-3 font-mono font-bold">{ex.expense_no}</td>
                    <td className="px-4 py-3">{ex.category}</td>
                    <td className="px-4 py-3 font-medium">{ex.vendor_or_payee}</td>
                    <td className="px-4 py-3 text-muted">{formatDateIN(ex.expense_date)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">{formatINR(ex.amount)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(ex.gst_amount)}</td>
                    <td className="px-4 py-3"><StatusBadge status={ex.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'banking') {
    return (
      <div className="space-y-4">
        <PageHeader title="Banking & Reconciliation" description="Corporate bank accounts, GL balances, and statement reconciliation" />
        <div className="grid md:grid-cols-2 gap-5">
          {db.bank_accounts.map((b) => (
            <Card key={b.id}>
              <CardContent className="pt-6 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-xs font-mono text-[#0F766E] dark:text-teal-300 font-semibold">{b.ifsc} • {b.account_no_masked}</div>
                    <h3 className="text-base font-bold text-ink mt-0.5 font-display">{b.bank_name}</h3>
                  </div>
                  <Landmark className="w-5 h-5 text-navy-700" />
                </div>
                <div className="grid grid-cols-2 gap-4 pt-3 border-t border-line text-xs">
                  <div>
                    <div className="text-muted">GL Balance</div>
                    <div className="text-base font-bold font-mono tabular-nums text-ink">{formatINR(b.gl_balance)}</div>
                  </div>
                  <div>
                    <div className="text-muted">Bank Statement</div>
                    <div className="text-base font-bold font-mono tabular-nums text-emerald-400">{formatINR(b.bank_statement_balance)}</div>
                  </div>
                </div>
                <div className="text-[11px] text-muted">Last reconciled: {formatDateIN(b.last_reconciled)}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'journals') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Double-Entry Journal Ledger"
          description="Validates SUM(debit) == SUM(credit) > 0 and blocks postings into CLOSED fiscal periods (e.g. Nov 2026)"
          actions={
            <GuardedButton permission="finance:post_journal" variant="secondary" size="sm" onClick={() => setJeModal(true)}>
              <Plus className="w-4 h-4" /> Post Manual Journal
            </GuardedButton>
          }
        />

        <div className="space-y-4">
          {db.journal_entries.map((je) => (
            <Card key={je.id}>
              <CardHeader className="bg-elevated">
                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold text-navy-900 text-sm">{je.journal_no}</span>
                  <StatusBadge status={je.status} />
                  <span className="text-xs text-muted">{formatDateIN(je.entry_date)} • Ref: {je.reference_no}</span>
                </div>
                <div className="text-xs font-mono tabular-nums text-ink">
                  Dr {formatINR(je.total_debit)} | Cr {formatINR(je.total_credit)}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="px-5 py-2 text-xs text-muted border-b border-line">{je.description}</div>
                <table className="w-full text-left text-xs">
                  <thead className="text-muted border-b border-line">
                    <tr>
                      <th className="px-5 py-2">Account</th>
                      <th className="px-5 py-2">Memo</th>
                      <th className="px-5 py-2 text-right">Debit</th>
                      <th className="px-5 py-2 text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {je.lines.map((l) => (
                      <tr key={l.id}>
                        <td className="px-5 py-2 font-medium text-ink">{l.account_code} — {l.account_name}</td>
                        <td className="px-5 py-2 text-muted">{l.memo || '—'}</td>
                        <td className="px-5 py-2 text-right font-mono tabular-nums text-emerald-400">{l.debit > 0 ? formatINR(l.debit) : '—'}</td>
                        <td className="px-5 py-2 text-right font-mono tabular-nums text-sky-700">{l.credit > 0 ? formatINR(l.credit) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ))}
        </div>

        <Modal open={jeModal} onClose={() => setJeModal(false)} title="Post Balanced Double-Entry Journal">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const dAcc = db.chart_of_accounts.find((a) => a.code === drAcc);
              const cAcc = db.chart_of_accounts.find((a) => a.code === crAcc);
              postManualJournal(jeDate, jeDesc, [
                { id: generateId(), account_code: drAcc, account_name: dAcc?.name || drAcc, debit: drAmt, credit: 0 },
                { id: generateId(), account_code: crAcc, account_name: cAcc?.name || crAcc, debit: 0, credit: crAmt },
              ]);
              setJeModal(false);
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Posting Date (Nov is CLOSED)</label>
                <Input type="date" value={jeDate} onChange={(e) => setJeDate(e.target.value)} required />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Description</label>
                <Input value={jeDesc} onChange={(e) => setJeDesc(e.target.value)} required />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Debit Account</label>
                <Select value={drAcc} onChange={(e) => setDrAcc(e.target.value)}>
                  {db.chart_of_accounts.map((a) => <option key={a.id} value={a.code}>{a.code} — {a.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Debit Amount (₹)</label>
                <Input type="number" min={1} value={drAmt} onChange={(e) => setDrAmt(Number(e.target.value))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Credit Account</label>
                <Select value={crAcc} onChange={(e) => setCrAcc(e.target.value)}>
                  {db.chart_of_accounts.map((a) => <option key={a.id} value={a.code}>{a.code} — {a.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Credit Amount (₹)</label>
                <Input type="number" min={1} value={crAmt} onChange={(e) => setCrAmt(Number(e.target.value))} />
              </div>
            </div>
            <Button type="submit" variant="primary" className="w-full">
              Validate & Post Journal
            </Button>
          </form>
        </Modal>
      </div>
    );
  }

  if (section === 'coa') {
    return (
      <div className="space-y-4">
        <PageHeader title="Chart of Accounts" description="Core general ledger accounts and live balances" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Account Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.chart_of_accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono font-bold text-navy-900">{a.code}</td>
                    <td className="px-4 py-3 font-medium">{a.name}</td>
                    <td className="px-4 py-3"><StatusBadge status={a.type} /></td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">{formatINR(a.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  // Trial Balance & P&L
  const revenue = db.chart_of_accounts.filter((a) => a.type === 'REVENUE').reduce((s, a) => s + a.balance, 0);
  const expenses = db.chart_of_accounts.filter((a) => a.type === 'EXPENSE').reduce((s, a) => s + a.balance, 0);
  const netProfit = revenue - expenses;

  return (
    <div className="space-y-6">
      <PageHeader title="Trial Balance & Profit & Loss" description="Live financial statements reconciled to Chart of Accounts" />
      <div className="grid md:grid-cols-3 gap-4">
        <Card><CardContent className="pt-5"><div className="text-xs text-muted">Total Revenue</div><div className="text-xl font-bold font-mono tabular-nums text-emerald-400 mt-1">{formatINR(revenue)}</div></CardContent></Card>
        <Card><CardContent className="pt-5"><div className="text-xs text-muted">Total COGS & Expenses</div><div className="text-xl font-bold font-mono tabular-nums text-rose-400 mt-1">{formatINR(expenses)}</div></CardContent></Card>
        <Card><CardContent className="pt-5"><div className="text-xs text-muted">Net Operating Profit</div><div className="text-xl font-bold font-mono tabular-nums text-navy-900 mt-1">{formatINR(netProfit)}</div></CardContent></Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Scale className="w-4 h-4 text-teal-600" /> Trial Balance Summary</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-elevated border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Debit Balance</th>
                <th className="px-4 py-3 text-right">Credit Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {db.chart_of_accounts.map((a) => {
                const isDebitNormal = a.type === 'ASSET' || a.type === 'EXPENSE';
                return (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-mono">{a.code}</td>
                    <td className="px-4 py-2.5 font-medium">{a.name}</td>
                    <td className="px-4 py-2.5 text-muted">{a.type}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{isDebitNormal ? formatINR(a.balance) : '—'}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{!isDebitNormal ? formatINR(a.balance) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
