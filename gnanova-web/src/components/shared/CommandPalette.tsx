import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { NAV_GROUPS, filterNavGroups } from '@/components/layout/navConfig';
import { useAuth } from '@/hooks/useAuth';
import { useBusinessData } from '@/hooks/useBusinessData';
import { formatINR } from '@/lib/utils';

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const { data } = useBusinessData();
  const { hasPermission, roleCodes, isOwner } = useAuth();
  const navGroups = filterNavGroups(NAV_GROUPS, hasPermission, roleCodes, isOwner);

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: { key: string; title: string; subtitle: string; to: string }[] = [];
    navGroups.forEach((g) => {
      g.items.forEach((item) => {
        if (!q || item.label.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)) {
          out.push({
            key: `${g.label}-${item.to}-${item.label}`,
            title: item.label,
            subtitle: g.label,
            to: item.to,
          });
        }
        item.subNav?.forEach((sub) => {
          if (sub.to === item.to) return;
          if (sub.permission && !hasPermission(sub.permission)) return;
          if (!q || sub.label.toLowerCase().includes(q) || item.label.toLowerCase().includes(q)) {
            out.push({
              key: `${item.label}-${sub.to}-${sub.label}`,
              title: `${item.label} · ${sub.label}`,
              subtitle: g.label,
              to: sub.to,
            });
          }
        });
      });
    });
    if (data && q.length >= 2) {
      if (hasPermission('sales.read')) {
        data.leads
          .filter((l) => l.company.toLowerCase().includes(q) || l.id.toLowerCase().includes(q))
          .slice(0, 3)
          .forEach((l) =>
            out.push({ key: l.id, title: `${l.id} · ${l.company}`, subtitle: `Lead · ${l.status} · ${formatINR(l.value)}`, to: '/sales/leads' }),
          );
      }
      if (hasPermission('customers.read')) {
        data.customers
          .filter((c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q))
          .slice(0, 2)
          .forEach((c) =>
            out.push({ key: c.id, title: c.name, subtitle: `Customer · ${c.classification}`, to: '/sales/customers' }),
          );
      }
      if (hasPermission('inventory.read')) {
        data.products
          .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
          .slice(0, 3)
          .forEach((p) =>
            out.push({ key: p.sku, title: `${p.sku} · ${p.name}`, subtitle: `Product · Avail ${p.available}`, to: '/inventory/products' }),
          );
      }
      if (hasPermission('procurement.read')) {
        data.vendors
          .filter((v) => v.name.toLowerCase().includes(q))
          .slice(0, 2)
          .forEach((v) =>
            out.push({ key: v.id, title: v.name, subtitle: `Vendor · ${v.terms}`, to: '/procurement/vendors' }),
          );
      }
      if (hasPermission('hr.employees.read')) {
        data.employees
          .filter((e) => e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q))
          .slice(0, 2)
          .forEach((e) =>
            out.push({ key: e.id, title: `${e.id} · ${e.name}`, subtitle: `Employee · ${e.department}`, to: '/people/employees' }),
          );
      }
    }
    return out.slice(0, 12);
  }, [query, data, navGroups]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 pt-20 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-[var(--shadow-lg)]">
        <div className="flex items-center gap-2.5 border-b border-border-subtle px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-ink-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, lead, or product SKU..."
            className="w-full bg-transparent text-[13.5px] text-ink-primary placeholder:text-ink-muted outline-none"
          />
          <button
            onClick={onClose}
            className="rounded border border-border-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted"
          >
            ESC
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {results.map((r) => (
            <button
              key={r.key}
              onClick={() => {
                onClose();
                navigate(r.to);
              }}
              className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left hover:bg-surface-hover"
            >
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium text-ink-primary">{r.title}</div>
                <div className="truncate text-[11px] text-ink-muted">{r.subtitle}</div>
              </div>
            </button>
          ))}
          {results.length === 0 && (
            <div className="py-8 text-center text-[12.5px] text-ink-muted">No matching routes or records.</div>
          )}
        </div>
      </div>
    </div>
  );
}
