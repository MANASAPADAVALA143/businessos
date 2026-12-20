import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Plus } from 'lucide-react';
import { CreateGrnModal, useCanReceiveGoods } from '@/components/procurement/CreateGrnModal';
import { EmptyState, GuardedButton, PageHeader, StatusBadge } from '@/components/common';
import { Button, Card, Input, Modal, Select } from '@/components/ui';
import { isPurchaseOrderReceivable, readConvertedPrIds } from '@/lib/procurement';
import { formatDateIN, formatINR, generateId } from '@/lib/utils';
import { useApp } from '@/services/store';

export const ProcurementPage: React.FC<{ section: string }> = ({ section }) => {
  const { db, createPurchaseRequisition, submitPurchaseRequisition, convertPrToPo, postGoodsReceipt } = useApp();

  const [lockedPrIds, setLockedPrIds] = useState<string[]>(() => readConvertedPrIds());
  const [busyPrId, setBusyPrId] = useState<string | null>(null);
  const [prModal, setPrModal] = useState(false);
  const [prItem, setPrItem] = useState(db.items[2]?.id || db.items[0]?.id || '');
  const [prQty, setPrQty] = useState(50);
  const [prReason, setPrReason] = useState('Replenish safety stock');
  const [prDate, setPrDate] = useState('2026-12-22');

  const [convertPrId, setConvertPrId] = useState<string | null>(null);
  const [poVendorId, setPoVendorId] = useState(db.vendors[0]?.id || '');
  const [poWhId, setPoWhId] = useState(db.warehouses[0]?.id || '');

  const effectivePrItem = db.items.some((i) => i.id === prItem) ? prItem : db.items[2]?.id || db.items[0]?.id || '';
  const effectivePoVendor = db.vendors.some((v) => v.id === poVendorId) ? poVendorId : db.vendors[0]?.id || '';
  const effectivePoWh = db.warehouses.some((w) => w.id === poWhId) ? poWhId : db.warehouses[0]?.id || '';

  const canReceiveGoods = useCanReceiveGoods();
  const [createGrnOpen, setCreateGrnOpen] = useState(false);
  const [createGrnPoId, setCreateGrnPoId] = useState<string | null>(null);

  const openCreateGrn = (poId?: string) => {
    setCreateGrnPoId(poId ?? null);
    setCreateGrnOpen(true);
  };

  const createGrnModal = (
    <CreateGrnModal
      open={createGrnOpen}
      onClose={() => setCreateGrnOpen(false)}
      initialPoId={createGrnPoId}
    />
  );

  if (section === 'requisitions') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Purchase Requisitions (PR)"
          description="Create PRs, route to Maker-Checker Workflow Inbox, and convert approved PRs to Purchase Orders"
          actions={
            <GuardedButton permission="procurement:write" variant="secondary" size="sm" onClick={() => setPrModal(true)}>
              <Plus className="w-4 h-4" /> New Requisition
            </GuardedButton>
          }
        />

        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">PR #</th>
                  <th className="px-4 py-3">Requested By</th>
                  <th className="px-4 py-3">Reason / Source</th>
                  <th className="px-4 py-3">Required Date</th>
                  <th className="px-4 py-3 text-right">Est. Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.purchase_requisitions.map((pr) => (
                  <tr key={pr.id} className="hover:bg-hover">
                    <td className="px-4 py-3 font-bold text-ink">{pr.pr_no}</td>
                    <td className="px-4 py-3 text-ink">{pr.requested_by_name}</td>
                    <td className="px-4 py-3 text-muted max-w-xs truncate" title={pr.reason}>
                      {pr.reason}
                    </td>
                    <td className="px-4 py-3 text-muted">{formatDateIN(pr.required_date)}</td>
                    <td className="px-4 py-3 text-right font-bold text-ink tabular-nums">
                      {formatINR(pr.estimated_total)}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={pr.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {busyPrId === pr.id && (
                        <span className="text-[11px] font-medium text-[#D4AF37]">Creating PO…</span>
                      )}
                      {pr.status === 'APPROVED' &&
                        busyPrId !== pr.id &&
                        !lockedPrIds.includes(pr.id) &&
                        !db.purchase_orders.some((po) => po.pr_id === pr.id) && (
                        <GuardedButton
                          permission="procurement:write"
                          size="sm"
                          variant="secondary"
                          onClick={() => setConvertPrId(pr.id)}
                        >
                          Convert to PO <ArrowRight className="w-3.5 h-3.5" />
                        </GuardedButton>
                      )}
                      {busyPrId !== pr.id &&
                        (pr.status === 'CONVERTED' ||
                        lockedPrIds.includes(pr.id) ||
                        db.purchase_orders.some((po) => po.pr_id === pr.id)) && (
                        <span className="text-[11px] font-medium text-emerald-400">PO already created</span>
                      )}
                      {pr.status === 'SUBMITTED' && (
                        <span className="text-[11px] text-[#8A6A1F] dark:text-[#E5CC83] font-medium">Awaiting Inbox Approval</span>
                      )}
                      {pr.status === 'DRAFT' && (
                        <GuardedButton
                          permission="procurement:write"
                          size="sm"
                          variant="outline"
                          onClick={() => void submitPurchaseRequisition(pr.id)}
                        >
                          Submit for Approval
                        </GuardedButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Modal open={prModal} onClose={() => setPrModal(false)} title="New Purchase Requisition">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const item = db.items.find((i) => i.id === effectivePrItem);
              if (!item) return;
              createPurchaseRequisition(prReason, prDate, [
                {
                  id: generateId(),
                  item_id: item.id,
                  sku: item.sku,
                  item_name: item.name,
                  qty: prQty,
                  estimated_unit_cost: item.standard_cost,
                  line_total: prQty * item.standard_cost,
                },
              ]);
              setPrModal(false);
            }}
          >
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Item</label>
              <Select value={effectivePrItem} onChange={(e) => setPrItem(e.target.value)}>
                {db.items.map((i) => (
                  <option key={i.id} value={i.id}>{i.sku} — {i.name} ({formatINR(i.standard_cost)})</option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Quantity</label>
                <Input type="number" min={1} value={prQty} onChange={(e) => setPrQty(Number(e.target.value))} />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Required By</label>
                <Input type="date" value={prDate} onChange={(e) => setPrDate(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Business Justification</label>
              <Input value={prReason} onChange={(e) => setPrReason(e.target.value)} required />
            </div>
            <Button type="submit" variant="primary" className="w-full">Submit Requisition for Approval</Button>
          </form>
        </Modal>

        <Modal open={Boolean(convertPrId)} onClose={() => setConvertPrId(null)} title="Convert Approved PR to Purchase Order">
          <form
            className="space-y-4"
            onSubmit={(e) => e.preventDefault()}
          >
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Select Vendor</label>
              <Select value={effectivePoVendor} onChange={(e) => setPoVendorId(e.target.value)}>
                {db.vendors.map((v) => (
                  <option key={v.id} value={v.id}>{v.name} ({v.city})</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Receiving Warehouse</label>
              <Select value={effectivePoWh} onChange={(e) => setPoWhId(e.target.value)}>
                {db.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} — {w.name}</option>
                ))}
              </Select>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={async () => {
                if (!convertPrId || lockedPrIds.includes(convertPrId) || busyPrId) return;
                const prId = convertPrId;
                setBusyPrId(prId);
                setConvertPrId(null);
                await convertPrToPo(prId, effectivePoVendor, effectivePoWh);
                setLockedPrIds(readConvertedPrIds());
                setBusyPrId(null);
              }}
            >
              Issue Purchase Order
            </Button>
          </form>
        </Modal>
      </div>
    );
  }

  if (section === 'vendors') {
    return (
      <div className="space-y-4">
        <PageHeader title={`Vendor Master (${db.vendors.length})`} description="Approved suppliers, GSTIN, payment terms, and on-time delivery performance" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Vendor Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">GSTIN</th>
                  <th className="px-4 py-3">On-Time %</th>
                  <th className="px-4 py-3 text-right">Open AP</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.vendors.map((v) => (
                  <tr key={v.id} className="hover:bg-hover">
                    <td className="px-4 py-3 font-mono text-muted">{v.code}</td>
                    <td className="px-4 py-3 font-semibold text-ink">{v.name}<div className="text-[11px] text-muted">{v.city}</div></td>
                    <td className="px-4 py-3 text-muted">{v.category}</td>
                    <td className="px-4 py-3 font-mono text-muted">{v.gstin}</td>
                    <td className="px-4 py-3 font-semibold text-emerald-400">{v.on_time_rate}%</td>
                    <td className="px-4 py-3 text-right font-bold">{formatINR(v.outstanding_ap)}</td>
                    <td className="px-4 py-3"><StatusBadge status={v.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'orders') {
    return (
      <>
        <div className="space-y-4">
          <PageHeader title="Purchase Orders (PO)" description="Issued vendor purchase orders and receipt fulfilment status" />
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-elevated border-b border-line text-muted">
                  <tr>
                    <th className="px-4 py-3">PO #</th>
                    <th className="px-4 py-3">Source PR</th>
                    <th className="px-4 py-3">Vendor</th>
                    <th className="px-4 py-3">Order Date</th>
                    <th className="px-4 py-3 text-right">Grand Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {db.purchase_orders.map((po) => (
                    <tr key={po.id} className="hover:bg-hover">
                      <td className="px-4 py-3 font-bold text-ink">{po.po_no}</td>
                      <td className="px-4 py-3 text-muted">{po.pr_no || '—'}</td>
                      <td className="px-4 py-3 font-medium text-ink">{po.vendor_name}</td>
                      <td className="px-4 py-3 text-muted">{formatDateIN(po.order_date)}</td>
                      <td className="px-4 py-3 text-right font-bold text-ink tabular-nums">
                        {formatINR(po.grand_total)}
                      </td>
                      <td className="px-4 py-3"><StatusBadge status={po.status} /></td>
                      <td className="px-4 py-3 text-right">
                        {isPurchaseOrderReceivable(po.status) && canReceiveGoods ? (
                          <Button size="sm" variant="outline" type="button" onClick={() => openCreateGrn(po.id)}>
                            Receive Goods
                          </Button>
                        ) : (
                          <span className="text-[11px] text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
        {createGrnModal}
      </>
    );
  }

  if (section === 'grn') {
    return (
      <>
        <div className="space-y-4">
          <PageHeader
            title="Goods Receipts (GRN)"
            description="Receive against purchase orders, post to stock ledger (rpc_post_goods_receipt), and recalculate weighted-average cost"
            actions={
              canReceiveGoods ? (
                <Button variant="secondary" size="sm" type="button" onClick={() => openCreateGrn()}>
                  <Plus className="w-4 h-4" /> Create GRN
                </Button>
              ) : undefined
            }
          />
          <Card>
            {db.goods_receipts.length === 0 ? (
              <EmptyState
                title="No goods receipts yet"
                subtitle="Create a GRN to record inventory received against an issued purchase order."
                action={
                  canReceiveGoods ? (
                    <Button variant="secondary" size="sm" type="button" onClick={() => openCreateGrn()}>
                      <Plus className="w-4 h-4" /> Create GRN
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-elevated border-b border-line text-muted">
                    <tr>
                      <th className="px-4 py-3">GRN #</th>
                      <th className="px-4 py-3">PO #</th>
                      <th className="px-4 py-3">Vendor</th>
                      <th className="px-4 py-3">Items</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {db.goods_receipts.map((grn) => (
                      <tr key={grn.id} className="hover:bg-hover">
                        <td className="px-4 py-3 font-bold text-ink">{grn.grn_no}</td>
                        <td className="px-4 py-3 font-medium text-ink">{grn.po_no}</td>
                        <td className="px-4 py-3 text-muted">{grn.vendor_name}</td>
                        <td className="px-4 py-3 text-muted">
                          {grn.lines.length > 0
                            ? grn.lines.map((l) => `${l.qty_accepted} x ${l.sku}`).join(', ')
                            : '—'}
                        </td>
                        <td className="px-4 py-3"><StatusBadge status={grn.status} /></td>
                        <td className="px-4 py-3 text-right">
                          {grn.status === 'DRAFT' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              type="button"
                              disabled={!canReceiveGoods}
                              title={!canReceiveGoods ? 'Requires procurement or warehouse write access' : undefined}
                              onClick={() => void postGoodsReceipt(grn.id)}
                            >
                              Post GRN
                            </Button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Posted{grn.posted_by ? ` by ${grn.posted_by}` : ''}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
        {createGrnModal}
      </>
    );
  }

  // Supplier Invoices / 3-way match
  return (
    <div className="space-y-4">
      <PageHeader
        title="Supplier Invoices & 3-Way Match"
        description="Automated PO vs GRN vs Supplier Bill variance detection (includes BILL-00001 mismatch demo)"
      />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-elevated border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3">Bill #</th>
                <th className="px-4 py-3">Vendor</th>
                <th className="px-4 py-3">PO / GRN</th>
                <th className="px-4 py-3 text-right">PO Amt</th>
                <th className="px-4 py-3 text-right">GRN Amt</th>
                <th className="px-4 py-3 text-right">Billed Amt</th>
                <th className="px-4 py-3 text-right">Variance</th>
                <th className="px-4 py-3">3-Way Match</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {db.supplier_invoices.map((bill) => (
                <tr key={bill.id} className="hover:bg-hover">
                  <td className="px-4 py-3 font-bold text-ink">{bill.bill_no}</td>
                  <td className="px-4 py-3 font-medium">{bill.vendor_name}</td>
                  <td className="px-4 py-3 font-mono text-muted">{bill.po_no} / {bill.grn_no}</td>
                  <td className="px-4 py-3 text-right">{formatINR(bill.po_amount)}</td>
                  <td className="px-4 py-3 text-right">{formatINR(bill.grn_amount)}</td>
                  <td className="px-4 py-3 text-right font-bold">{formatINR(bill.billed_amount)}</td>
                  <td className="px-4 py-3 text-right font-bold text-rose-600">
                    {bill.variance_amount > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {formatINR(bill.variance_amount)}
                      </span>
                    ) : '₹0'}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={bill.match_status} /></td>
                  <td className="px-4 py-3"><StatusBadge status={bill.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
