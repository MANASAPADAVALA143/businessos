import React, { useState } from 'react';
import { ArrowLeftRight, AlertTriangle, Package, Plus, SlidersHorizontal, Truck } from 'lucide-react';
import { GuardedButton, PageHeader, StatusBadge } from '@/components/common';
import { Button, Card, CardContent, Input, Modal, Select } from '@/components/ui';
import { formatDateTimeIN, formatINR } from '@/lib/utils';
import { useApp } from '@/services/store';

export const InventoryPage: React.FC<{ section: string }> = ({ section }) => {
  const { db, transferStock, createItem, adjustStock } = useApp();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [trModal, setTrModal] = useState(false);
  const [itemModal, setItemModal] = useState(false);
  const [adjModal, setAdjModal] = useState(false);
  const [trItem, setTrItem] = useState(db.items[0]?.id || '');
  const [trFrom, setTrFrom] = useState(db.warehouses[0]?.id || '');
  const [trTo, setTrTo] = useState(db.warehouses[1]?.id || db.warehouses[0]?.id || '');
  const [trQty, setTrQty] = useState(5);
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategoryId, setNewCategoryId] = useState(db.item_categories[0]?.id || '');
  const [newUomId, setNewUomId] = useState(db.units_of_measure[0]?.id || '');
  const [newTaxId, setNewTaxId] = useState(db.tax_codes[0]?.id || '');
  const [newCost, setNewCost] = useState(0);
  const [newPrice, setNewPrice] = useState(0);
  const [newReorderPt, setNewReorderPt] = useState(10);
  const [newReorderQty, setNewReorderQty] = useState(25);
  const [newVendorId, setNewVendorId] = useState(db.vendors[0]?.id || '');
  const [newWhId, setNewWhId] = useState(db.warehouses[0]?.id || '');
  const [newOpeningQty, setNewOpeningQty] = useState(0);
  const [adjItem, setAdjItem] = useState(db.items[0]?.id || '');
  const [adjWh, setAdjWh] = useState(db.warehouses[0]?.id || '');
  const [adjQty, setAdjQty] = useState(1);
  const [adjCost, setAdjCost] = useState(0);
  const [adjReason, setAdjReason] = useState('Cycle count correction');

  if (section === 'items') {
    const categories = ['ALL', ...Array.from(new Set(db.items.map((i) => i.category)))];
    const filtered = db.items.filter((i) => {
      const matchText = `${i.sku} ${i.name}`.toLowerCase().includes(search.toLowerCase());
      const matchCat = catFilter === 'ALL' || i.category === catFilter;
      return matchText && matchCat;
    });

    return (
      <div className="space-y-4">
        <PageHeader
          title={`Items & Stock Balances (${db.items.length} SKUs)`}
          description="Multi-warehouse on-hand, reserved, available quantities, and weighted-average unit cost"
          actions={
            <div className="flex gap-2 flex-wrap">
              <Select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="w-48">
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Input
                placeholder="Search SKU or name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-56"
              />
              <GuardedButton permission="inventory:write" variant="outline" size="sm" onClick={() => setAdjModal(true)}>
                <SlidersHorizontal className="w-4 h-4" /> Stock Adjustment
              </GuardedButton>
              <GuardedButton permission="inventory:write" variant="secondary" size="sm" onClick={() => setItemModal(true)}>
                <Plus className="w-4 h-4" /> Add New Item
              </GuardedButton>
            </div>
          }
        />

        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Item Name & Category</th>
                  <th className="px-4 py-3 text-right">On Hand</th>
                  <th className="px-4 py-3 text-right">Reserved</th>
                  <th className="px-4 py-3 text-right">Available</th>
                  <th className="px-4 py-3 text-right">Reorder Pt</th>
                  <th className="px-4 py-3 text-right">Avg Cost</th>
                  <th className="px-4 py-3 text-right">Sell Price</th>
                  <th className="px-4 py-3">Stock Health</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((item) => {
                  const bals = db.stock_balances.filter((b) => b.item_id === item.id);
                  const onHand = bals.reduce((s, b) => s + b.on_hand_qty, 0);
                  const reserved = bals.reduce((s, b) => s + b.reserved_qty, 0);
                  const avail = bals.reduce((s, b) => s + b.available_qty, 0);
                  const avgCost = bals[0]?.avg_unit_cost ?? item.standard_cost;
                  const isLow = avail < item.reorder_point;

                  return (
                    <tr key={item.id} className={isLow ? 'bg-rose-500/10' : 'hover:bg-hover'}>
                      <td className="px-4 py-3 font-mono font-bold text-ink">{item.sku}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-ink">{item.name}</div>
                        <div className="text-[11px] text-muted">{item.category} • HSN {item.hsn_code} ({item.gst_rate}% GST)</div>
                      </td>
                      <td className="px-4 py-3 text-right font-medium">{onHand} {item.uom}</td>
                      <td className="px-4 py-3 text-right text-[#8A6A1F] dark:text-[#E5CC83]">{reserved}</td>
                      <td className="px-4 py-3 text-right font-bold">{avail}</td>
                      <td className="px-4 py-3 text-right text-muted">{item.reorder_point}</td>
                      <td className="px-4 py-3 text-right">{formatINR(avgCost)}</td>
                      <td className="px-4 py-3 text-right font-medium">{formatINR(item.selling_price)}</td>
                      <td className="px-4 py-3">
                        {isLow ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-300 bg-rose-500/20 px-2 py-0.5 rounded-full">
                            <AlertTriangle className="w-3 h-3" /> LOW STOCK
                          </span>
                        ) : (
                          <StatusBadge status="ACTIVE" />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Modal open={itemModal} onClose={() => setItemModal(false)} title="Add New Item">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void (async () => {
                const ok = await createItem({
                  sku: newSku,
                  name: newName,
                  category_id: newCategoryId || db.item_categories[0]?.id || '',
                  uom_id: newUomId || db.units_of_measure[0]?.id || '',
                  tax_code_id: newTaxId || db.tax_codes[0]?.id || '',
                  standard_cost: newCost,
                  selling_price: newPrice,
                  reorder_point: newReorderPt,
                  reorder_qty: newReorderQty,
                  preferred_vendor_id: newVendorId,
                  warehouse_id: newWhId || db.warehouses[0]?.id || '',
                  initial_qty: newOpeningQty,
                });
                if (ok) {
                  setItemModal(false);
                  setNewSku('');
                  setNewName('');
                }
              })();
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">SKU</label>
                <Input value={newSku} onChange={(e) => setNewSku(e.target.value)} placeholder="SKU-2001" required />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Name</label>
                <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Item name" required />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Category</label>
              <Select value={newCategoryId || db.item_categories[0]?.id || ''} onChange={(e) => setNewCategoryId(e.target.value)}>
                {db.item_categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">UOM</label>
                <Select value={newUomId || db.units_of_measure[0]?.id || ''} onChange={(e) => setNewUomId(e.target.value)}>
                  {db.units_of_measure.map((u) => <option key={u.id} value={u.id}>{u.code} — {u.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Tax Code</label>
                <Select value={newTaxId || db.tax_codes[0]?.id || ''} onChange={(e) => setNewTaxId(e.target.value)}>
                  {db.tax_codes.map((t) => <option key={t.id} value={t.id}>{t.code} ({t.rate}%)</option>)}
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Standard Cost</label>
                <Input type="number" min={0} value={newCost} onChange={(e) => setNewCost(Number(e.target.value))} />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Selling Price</label>
                <Input type="number" min={0} value={newPrice} onChange={(e) => setNewPrice(Number(e.target.value))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Reorder Point</label>
                <Input type="number" min={0} value={newReorderPt} onChange={(e) => setNewReorderPt(Number(e.target.value))} />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Reorder Qty</label>
                <Input type="number" min={0} value={newReorderQty} onChange={(e) => setNewReorderQty(Number(e.target.value))} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Preferred Vendor</label>
              <Select value={newVendorId} onChange={(e) => setNewVendorId(e.target.value)}>
                <option value="">None</option>
                {db.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Opening Warehouse</label>
                <Select value={newWhId || db.warehouses[0]?.id || ''} onChange={(e) => setNewWhId(e.target.value)}>
                  {db.warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.city || w.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Opening Qty</label>
                <Input type="number" min={0} value={newOpeningQty} onChange={(e) => setNewOpeningQty(Number(e.target.value))} />
              </div>
            </div>
            <Button type="submit" variant="primary" className="w-full">Save Item</Button>
          </form>
        </Modal>

        <Modal open={adjModal} onClose={() => setAdjModal(false)} title="Stock Adjustment">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void (async () => {
                const ok = await adjustStock({
                  item_id: adjItem || db.items[0]?.id || '',
                  warehouse_id: adjWh || db.warehouses[0]?.id || '',
                  qty_delta: adjQty,
                  unit_cost: adjCost,
                  reason: adjReason,
                });
                if (ok) setAdjModal(false);
              })();
            }}
          >
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Item</label>
              <Select value={adjItem || db.items[0]?.id || ''} onChange={(e) => setAdjItem(e.target.value)}>
                {db.items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Warehouse</label>
              <Select value={adjWh || db.warehouses[0]?.id || ''} onChange={(e) => setAdjWh(e.target.value)}>
                {db.warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.city || w.name}</option>)}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Qty Delta (+/-)</label>
                <Input type="number" value={adjQty} onChange={(e) => setAdjQty(Number(e.target.value))} />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Unit Cost</label>
                <Input type="number" min={0} value={adjCost} onChange={(e) => setAdjCost(Number(e.target.value))} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Reason</label>
              <Input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} />
            </div>
            <Button type="submit" variant="primary" className="w-full">Post Adjustment</Button>
          </form>
        </Modal>
      </div>
    );
  }

  if (section === 'warehouses') {
    return (
      <div className="space-y-4">
        <PageHeader title="Warehouses" description="Active storage locations across Hyderabad and Bengaluru hubs" />
        <div className="grid md:grid-cols-2 gap-5">
          {db.warehouses.map((w) => {
            const totalUnits = db.stock_balances
              .filter((b) => b.warehouse_id === w.id)
              .reduce((s, b) => s + b.on_hand_qty, 0);
            const totalVal = db.stock_balances
              .filter((b) => b.warehouse_id === w.id)
              .reduce((s, b) => s + b.on_hand_qty * b.avg_unit_cost, 0);
            return (
              <Card key={w.id}>
                <CardContent className="pt-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-mono text-xs font-bold text-[#0F766E] dark:text-teal-300">{w.code}</div>
                      <h3 className="text-base font-bold text-ink">{w.name}</h3>
                      <div className="text-xs text-muted">{w.city}</div>
                    </div>
                    <StatusBadge status={w.status} />
                  </div>
                  <div className="grid grid-cols-3 gap-3 pt-2 border-t border-line text-xs">
                    <div><div className="text-muted">Units On Hand</div><div className="font-bold text-ink">{totalUnits}</div></div>
                    <div><div className="text-muted">Valuation</div><div className="font-bold text-ink">{formatINR(totalVal)}</div></div>
                    <div><div className="text-muted">Capacity</div><div className="font-bold text-ink">{w.capacity_pct}%</div></div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    );
  }

  if (section === 'ledger') {
    return (
      <div className="space-y-4">
        <PageHeader title="Immutable Stock Ledger" description="Append-only stock_movements audit log (never overwritten)" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Warehouse</th>
                  <th className="px-4 py-3 text-right">Qty Delta</th>
                  <th className="px-4 py-3 text-right">Unit Cost</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.stock_movements.map((m) => {
                  const item = db.items.find((i) => i.id === m.item_id);
                  const wh = db.warehouses.find((w) => w.id === m.warehouse_id);
                  return (
                    <tr key={m.id}>
                      <td className="px-4 py-3 text-muted">{formatDateTimeIN(m.created_at)}</td>
                      <td className="px-4 py-3"><StatusBadge status={m.movement_type} /></td>
                      <td className="px-4 py-3 font-mono font-semibold">{item?.sku || m.item_id}</td>
                      <td className="px-4 py-3">{wh?.code || m.warehouse_id}</td>
                      <td className={`px-4 py-3 text-right font-bold ${m.qty_delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {m.qty_delta >= 0 ? `+${m.qty_delta}` : m.qty_delta}
                      </td>
                      <td className="px-4 py-3 text-right">{formatINR(m.unit_cost)}</td>
                      <td className="px-4 py-3 font-mono text-muted">{m.reference_no}</td>
                      <td className="px-4 py-3 text-muted">{m.created_by}</td>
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

  // transfers
  return (
    <div className="space-y-4">
      <PageHeader
        title="Inter-Warehouse Stock Transfers"
        description="Move stock between WH-HYD-01 and WH-BLR-01 with negative stock protection"
        actions={
          <GuardedButton permission="inventory:write" variant="secondary" size="sm" onClick={() => setTrModal(true)}>
            <ArrowLeftRight className="w-4 h-4" /> New Transfer
          </GuardedButton>
        }
      />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-elevated border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3">Transfer #</th>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">From → To</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {db.stock_transfers.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">No inter-warehouse transfers recorded yet.</td></tr>
              ) : (
                db.stock_transfers.map((t) => {
                  const item = db.items.find((i) => i.id === t.item_id);
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 font-bold">{t.transfer_no}</td>
                      <td className="px-4 py-3">{item?.sku} — {item?.name}</td>
                      <td className="px-4 py-3 font-mono">{t.from_warehouse_id} → {t.to_warehouse_id}</td>
                      <td className="px-4 py-3 text-right font-bold">{t.qty}</td>
                      <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                      <td className="px-4 py-3">{t.created_by}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={trModal} onClose={() => setTrModal(false)} title="Inter-Warehouse Stock Transfer">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            transferStock(trItem, trFrom, trTo, trQty);
            setTrModal(false);
          }}
        >
          <div>
            <label className="block text-xs font-medium text-ink mb-1">SKU</label>
            <Select value={trItem} onChange={(e) => setTrItem(e.target.value)}>
              {db.items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">From Warehouse</label>
              <Select value={trFrom} onChange={(e) => setTrFrom(e.target.value)}>
                {db.warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">To Warehouse</label>
              <Select value={trTo} onChange={(e) => setTrTo(e.target.value)}>
                {db.warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
              </Select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Quantity</label>
            <Input type="number" min={1} value={trQty} onChange={(e) => setTrQty(Number(e.target.value))} />
          </div>
          <Button type="submit" variant="primary" className="w-full">Execute Transfer</Button>
        </form>
      </Modal>
    </div>
  );
};

export const DeliveryPage: React.FC<{ section: string }> = ({ section }) => {
  const { db, dispatchAndInvoiceOrder, markPickListReady } = useApp();
  const [busyPickId, setBusyPickId] = useState<string | null>(null);
  const [closedPickIds, setClosedPickIds] = useState<string[]>([]);

  if (section === 'pick-lists') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Warehouse Pick Lists"
          description="Approve pick first, then Dispatch & Invoice only when the sales order is still open"
        />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Pick #</th>
                  <th className="px-4 py-3">Sales Order</th>
                  <th className="px-4 py-3">Warehouse</th>
                  <th className="px-4 py-3">Assigned To</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.pick_lists.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-bold text-ink">{p.pick_no}</td>
                    <td className="px-4 py-3 font-medium">{p.order_no}</td>
                    <td className="px-4 py-3 font-mono">
                      {db.warehouses.find((w) => w.id === p.warehouse_id)?.code || p.warehouse_id}
                    </td>
                    <td className="px-4 py-3">{p.assigned_to}</td>
                    <td className="px-4 py-3"><StatusBadge status={p.status} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {(() => {
                        const so = db.sales_orders.find((s) => s.id === p.sales_order_id);
                        const soStatus = (so?.status || '').toUpperCase();
                        const pickStatus = String(p.status || '').toUpperCase();
                        const done =
                          closedPickIds.includes(p.id) ||
                          pickStatus === 'DISPATCHED' ||
                          ['INVOICED', 'DISPATCHED', 'CANCELLED'].includes(soStatus);
                        const orderOpen = Boolean(so) && ['APPROVED', 'PICKED'].includes(soStatus);
                        const pickReady = ['PICKED', 'APPROVED', 'READY'].includes(pickStatus);
                        if (busyPickId === p.id) {
                          return <span className="text-[11px] font-medium text-[#D4AF37]">Working…</span>;
                        }
                        if (done) {
                          return <span className="text-[11px] font-medium text-emerald-400">Already completed</span>;
                        }
                        if (!so) {
                          return <span className="text-[11px] text-muted">Sales order missing</span>;
                        }
                        if (!orderOpen) {
                          return (
                            <span className="text-[11px] text-muted">
                              {so.order_no}: {so.status} — closed
                            </span>
                          );
                        }
                        if (!pickReady) {
                          return (
                            <GuardedButton
                              permission="delivery:dispatch"
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                if (busyPickId) return;
                                setBusyPickId(p.id);
                                await markPickListReady(p.id);
                                setBusyPickId(null);
                              }}
                            >
                              Approve Pick
                            </GuardedButton>
                          );
                        }
                        return (
                          <GuardedButton
                            permission="delivery:dispatch"
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              if (busyPickId) return;
                              setBusyPickId(p.id);
                              const ok = await dispatchAndInvoiceOrder(p.sales_order_id);
                              if (ok) setClosedPickIds((prev) => Array.from(new Set([...prev, p.id])));
                              setBusyPickId(null);
                            }}
                          >
                            <Truck className="w-3.5 h-3.5" /> Dispatch & Invoice
                          </GuardedButton>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (section === 'shipments') {
    return (
      <div className="space-y-4">
        <PageHeader title="Shipments & Dispatch Tracking" description="Carrier dispatches generated from Sales Orders" />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated border-b border-line text-muted">
                <tr>
                  <th className="px-4 py-3">Shipment #</th>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Carrier & Tracking</th>
                  <th className="px-4 py-3">Dispatched At</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.shipments.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-bold text-navy-900">{s.shipment_no}</td>
                    <td className="px-4 py-3 font-medium">{s.order_no}</td>
                    <td className="px-4 py-3">{s.customer_name}</td>
                    <td className="px-4 py-3">{s.carrier} • <span className="font-mono text-muted">{s.tracking_no}</span></td>
                    <td className="px-4 py-3 text-muted">{formatDateTimeIN(s.dispatched_at)}</td>
                    <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Delivery Returns" description="Reverse logistics and damaged-in-transit returns" />
      <Card>
        <CardContent className="pt-6 text-xs text-muted flex items-center gap-2">
          <Package className="w-4 h-4 text-teal-600" />
          {db.sales_returns.length} return(s) logged. View credit notes under Sales → Sales Returns.
        </CardContent>
      </Card>
    </div>
  );
};
