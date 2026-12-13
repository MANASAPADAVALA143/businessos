import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatNumberIN(num: number): string {
  return new Intl.NumberFormat('en-IN').format(Number.isFinite(num) ? num : 0);
}

export function formatDateIN(dateStr: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTimeIN(dateStr: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Map demo/local branch keys (e.g. br-hyd) to a live Supabase branch UUID. */
export function resolveTenantBranchId(
  branches: { id: string; code: string; is_hq: boolean }[],
  preferredBranchId?: string
): string | null {
  if (!branches.length) return null;
  if (preferredBranchId) {
    const exact = branches.find((b) => b.id === preferredBranchId);
    if (exact) return exact.id;
    const demoCodeHints: Record<string, string[]> = {
      'br-hyd': ['HQ-HYD', 'HYD', 'HQ'],
      'br-blr': ['BR-BLR', 'BLR'],
    };
    const hints = demoCodeHints[preferredBranchId];
    if (hints) {
      const byCode = branches.find((b) => {
        const code = b.code.toUpperCase();
        return hints.some((h) => code.includes(h));
      });
      if (byCode) return byCode.id;
    }
  }
  const hq = branches.find((b) => b.is_hq);
  return (hq ?? branches[0]).id;
}

export function nextDocumentNumber(prefix: string, existing: string[]): string {
  let max = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const value of existing) {
    const match = re.exec(String(value || ''));
    if (match) max = Math.max(max, Number.parseInt(match[1], 10));
  }
  return `${prefix}-${String(max + 1).padStart(5, '0')}`;
}

export function isUniqueViolation(message?: string | null): boolean {
  const text = (message || '').toLowerCase();
  return text.includes('duplicate key') || text.includes('unique constraint');
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function exportToCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => {
    const s = String(val ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };
  const csv = [
    headers.map(escape).join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
