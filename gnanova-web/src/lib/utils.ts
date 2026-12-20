import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatINR(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatINRFull(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatINRCompact(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}K`;
  return formatINR(safe);
}

const ACTION_LABELS: Record<string, string> = {
  VIEW_COMMAND_CENTRE: 'Command Centre Opened',
  PAYROLL_VALIDATION_RUN: 'Payroll Validation Run',
  FLAG_3WAY_MISMATCH: '3-Way Match Exception Flagged',
  QUOTATION_APPROVED: 'Quotation Approved',
  POST_GRN: 'Goods Receipt Posted',
  CREATE_LEAD: 'Lead Created',
  UPDATE_LEAD_STAGE: 'Lead Stage Updated',
  CONVERT_QUOTE: 'Quote Converted to Order',
  RECORD_RECEIPT: 'Customer Receipt Recorded',
  CREATE_PR: 'Purchase Request Submitted',
  ADJUST_STOCK: 'Stock Adjustment Posted',
  DECIDE_APPROVAL: 'Approval Decision Recorded',
  DECIDE_LEAVE: 'Leave Decision Recorded',
};

export function formatActionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  return action
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-IN').format(Number.isFinite(value) ? value : 0);
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const csv = [
    headers.join(','),
    ...rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
