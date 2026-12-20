import { cn } from '@/lib/utils';

type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

function resolveTone(status: string): Tone {
  const s = status.toUpperCase();
  if (['APPROVED', 'ACTIVE', 'PAID', 'POSTED', 'WON', 'VERIFIED', 'STORED', 'MATCHED', 'PRESENT', 'CONVERTED', 'INVOICED', 'DELIVERED', 'HEALTHY'].includes(s)) {
    return 'success';
  }
  if (['SUBMITTED', 'PENDING', 'PENDING_APPROVAL', 'PARTIAL', 'MEDIUM', 'NEEDS_REVIEW', 'NO FILE', 'ON LEAVE', 'LATE', 'OPEN', 'QUALIFIED', 'PROPOSAL', 'DRAFT', 'PACKING', 'INTERVIEW', 'SCREENING'].includes(s)) {
    return 'warning';
  }
  if (['OVERDUE', 'REJECTED', 'LOST', 'HIGH', 'MISMATCH_EXCEPTION', 'THREE_WAY_TOTAL_VARIANCE', 'MISSING', 'INACTIVE', 'ON HOLD', 'EXCEPTIONS_FOUND', 'LOW STOCK'].includes(s)) {
    return 'error';
  }
  if (['NEW', 'CONTACTED', 'RESERVED', 'AVAILABLE', 'SIMULATED', 'ENTERPRISE', 'AUTHORIZED'].includes(s)) {
    return 'info';
  }
  return 'neutral';
}

const toneClasses: Record<Tone, string> = {
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-text)] border-[var(--status-success-border)]',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)] border-[var(--status-warning-border)]',
  error: 'bg-[var(--status-error-bg)] text-[var(--status-error-text)] border-[var(--status-error-border)]',
  info: 'bg-[var(--status-info-bg)] text-[var(--status-info-text)] border-[var(--status-info-border)]',
  neutral: 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-text)] border-[var(--status-neutral-border)]',
};

const dotClasses: Record<Tone, string> = {
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  error: 'bg-red-500',
  info: 'bg-blue-500',
  neutral: 'bg-slate-400',
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = resolveTone(status);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight',
        toneClasses[tone],
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dotClasses[tone])} />
      {status.replace(/_/g, ' ')}
    </span>
  );
}
