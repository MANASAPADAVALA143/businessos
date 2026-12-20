import React, { useEffect, useMemo, useState } from 'react';
import { Package } from 'lucide-react';
import { Button, Input, Modal, Select } from '@/components/ui';
import { getRoleCapabilities } from '@/config/rbac';
import { isPurchaseOrderReceivable, purchaseOrderRemainingQty } from '@/lib/procurement';
import { formatINR } from '@/lib/utils';
import { useApp } from '@/services/store';

export function useCanReceiveGoods(): boolean {
  const { can, user } = useApp();
  const isReadOnly = getRoleCapabilities(user.role).isReadOnly;
  return !isReadOnly && (can('procurement:write') || can('inventory:write'));
}

export interface CreateGrnLineInput {
  purchase_order_line_id: string;
  item_id: string;
  accepted_qty: number;
  unit_cost: number;
}

interface CreateGrnModalProps {
  open: boolean;
  onClose: () => void;
  initialPoId?: string | null;
}

export const CreateGrnModal: React.FC<CreateGrnModalProps> = ({ open, onClose, initialPoId }) => {
  const { db, createAndPostGoodsReceipt, notify } = useApp();
  const canReceive = useCanReceiveGoods();

  const receivablePos = useMemo(
    () => db.purchase_orders.filter((po) => isPurchaseOrderReceivable(po.status)),
    [db.purchase_orders]
  );

  const defaultWarehouseId = db.warehouses[0]?.id ?? '';

  const [poId, setPoId] = useState('');
  const [warehouseId, setWarehouseId] = useState(defaultWarehouseId);
  const [receivedQtyByLineId, setReceivedQtyByLineId] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);

  const selectedPo = receivablePos.find((p) => p.id === poId) ?? receivablePos[0];

  useEffect(() => {
    if (!open) return;
    const preferred =
      (initialPoId && receivablePos.some((p) => p.id === initialPoId) ? initialPoId : null) ??
      receivablePos[0]?.id ??
      '';
    setPoId(preferred);
    setWarehouseId(
      receivablePos.find((p) => p.id === preferred)?.warehouse_id || defaultWarehouseId
    );
  }, [open, initialPoId, receivablePos, defaultWarehouseId]);

  useEffect(() => {
    if (!selectedPo) {
      setReceivedQtyByLineId({});
      return;
    }
    const next: Record<string, number> = {};
    for (const line of selectedPo.lines) {
      next[line.id] = purchaseOrderRemainingQty(line.qty_ordered, line.qty_received);
    }
    setReceivedQtyByLineId(next);
    setWarehouseId((prev) => prev || selectedPo.warehouse_id || defaultWarehouseId);
  }, [selectedPo, defaultWarehouseId]);

  const lineRows = selectedPo?.lines ?? [];
  const totalReceiving = lineRows.reduce((sum, l) => sum + (receivedQtyByLineId[l.id] ?? 0), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReceive || !selectedPo || !warehouseId) return;

    const lines: CreateGrnLineInput[] = lineRows
      .map((l) => ({
        purchase_order_line_id: l.id,
        item_id: l.item_id,
        accepted_qty: receivedQtyByLineId[l.id] ?? 0,
        unit_cost: l.unit_cost,
      }))
      .filter((l) => l.accepted_qty > 0);

    if (lines.length === 0) {
      notify('error', 'Nothing to receive', 'Enter a received quantity greater than zero for at least one line.');
      return;
    }

    setSubmitting(true);
    try {
      await createAndPostGoodsReceipt(selectedPo.id, warehouseId, lines);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create GRN (Receive against PO)"
      subtitle="Creates a draft goods receipt, posts stock to the ledger, and updates weighted-average cost."
      maxWidth="max-w-3xl"
    >
      {!canReceive ? (
        <p className="text-sm text-muted">Your role does not have permission to receive goods.</p>
      ) : receivablePos.length === 0 ? (
        <p className="text-sm text-muted">
          No open purchase orders are available to receive. Issue a PO first (status ISSUED / partial receipt).
        </p>
      ) : (
        <form className="space-y-5" onSubmit={(e) => void handleSubmit(e)}>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Purchase Order</label>
              <Select value={poId} onChange={(e) => setPoId(e.target.value)} required>
                {receivablePos.map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.po_no} — {po.vendor_name} ({po.status.replace(/_/g, ' ')})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Receiving Warehouse</label>
              <Select
                value={warehouseId || defaultWarehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                required
              >
                {db.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="rounded-xl border border-line overflow-hidden">
            <div className="px-3 py-2 bg-elevated text-[11px] font-medium text-muted border-b border-line">
              Line items
            </div>
            <table className="w-full text-left text-xs">
                <thead className="text-muted border-b border-line">
                  <tr>
                    <th className="px-3 py-2">SKU</th>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Ordered</th>
                    <th className="px-3 py-2 text-right">Already rcvd</th>
                    <th className="px-3 py-2 text-right">Receive now</th>
                    <th className="px-3 py-2 text-right">Unit cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {lineRows.map((line) => {
                    const remaining = purchaseOrderRemainingQty(line.qty_ordered, line.qty_received);
                    return (
                      <tr key={line.id}>
                        <td className="px-3 py-2 font-mono text-muted">{line.sku}</td>
                        <td className="px-3 py-2 text-ink">{line.item_name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{line.qty_ordered}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">{line.qty_received}</td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            max={remaining}
                            step="any"
                            className="max-w-[88px] ml-auto text-right tabular-nums"
                            value={receivedQtyByLineId[line.id] ?? 0}
                            onChange={(e) => {
                              const raw = Number(e.target.value);
                              const qty = Number.isFinite(raw) ? Math.min(Math.max(0, raw), remaining) : 0;
                              setReceivedQtyByLineId((prev) => ({ ...prev, [line.id]: qty }));
                            }}
                          />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">
                          {formatINR(line.unit_cost)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-muted inline-flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5" />
              {totalReceiving} unit{totalReceiving === 1 ? '' : 's'} across {lineRows.length} line
              {lineRows.length === 1 ? '' : 's'}
            </span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" variant="secondary" size="sm" disabled={submitting || totalReceiving <= 0}>
                {submitting ? 'Posting…' : 'Create & Post GRN'}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
};