import React from 'react';
import { Lock, Inbox } from 'lucide-react';
import { Button } from '@/components/ui';
import { getRoleCapabilities } from '@/config/rbac';
import { getDeniedReason, PermissionKey } from '@/lib/rbac';
import { useApp } from '@/services/store';
import { cn } from '@/lib/utils';

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  badge?: string;
  actions?: React.ReactNode;
}> = ({ title, description, badge, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
    <div>
      <div className="flex items-center gap-2.5 flex-wrap">
        <h1 className="text-xl font-bold text-ink tracking-[-0.03em] font-display">{title}</h1>
        {badge && (
          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#D4AF37]/15 text-[#C6A14A] border border-[#D4AF37]/30">
            {badge}
          </span>
        )}
      </div>
      {description && <p className="text-[13px] text-muted mt-0.5">{description}</p>}
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
  </div>
);

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const s = status.toUpperCase();
  let cls = 'bg-hover text-muted border-line';
  let dot = 'bg-slate-400';

  if (['APPROVED', 'COMPLETED', 'POSTED', 'ACTIVE', 'DELIVERED', 'RECEIVED', 'VERIFIED', 'MATCHED', 'PRESENT', 'OPEN'].includes(s)) {
    cls = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    dot = 'bg-emerald-400';
  } else if (['SUBMITTED', 'PENDING', 'ISSUED', 'IN_TRANSIT', 'PARTIAL', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'AWAITING_APPROVAL', 'QUALIFIED', 'PROPOSAL', 'WFH'].includes(s)) {
    cls = 'bg-[#C6A14A]/15 text-[#8A6A1F] dark:text-[#E5CC83] border-[#C6A14A]/35';
    dot = 'bg-[#D4AF37]';
  } else if (['OVERDUE', 'REJECTED', 'THREE_WAY_TOTAL_VARIANCE', 'MISMATCH_EXCEPTION', 'QTY_EXCEEDS_GRN', 'PO_NUMBER_NOT_FOUND', 'NEEDS_REVIEW', 'BLOCKED', 'ON_HOLD', 'CLOSED', 'FAILED', 'LOW_STOCK'].includes(s)) {
    cls = 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    dot = 'bg-rose-400';
  } else if (['CONVERTED', 'INVOICED', 'DISPATCHED', 'DRAFT'].includes(s)) {
    cls = 'bg-[#0F766E]/20 text-teal-800 dark:text-teal-300 border-[#14B8A6]/30';
    dot = 'bg-[#14B8A6]';
  }

  return (
    <span className={cn('inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap', cls)}>
      <span className={cn('w-1.5 h-1.5 rounded-full', dot)} />
      {status.replace(/_/g, ' ')}
    </span>
  );
};

export const GuardedButton: React.FC<
  React.ComponentProps<typeof Button> & {
    permission: PermissionKey;
  }
> = ({ permission, disabled, title, children, ...props }) => {
  const { can, user } = useApp();
  const isReadOnly = getRoleCapabilities(user.role).isReadOnly;
  const allowed = !isReadOnly && can(permission);
  const deniedReason = allowed ? undefined : getDeniedReason(user.role, permission);

  return (
    <Button
      {...props}
      disabled={disabled || !allowed}
      title={deniedReason || title}
    >
      {!allowed && <Lock className="w-3.5 h-3.5 opacity-70" />}
      {children}
    </Button>
  );
};

export const EmptyState: React.FC<{ title: string; subtitle: string; action?: React.ReactNode }> = ({
  title,
  subtitle,
  action,
}) => (
  <div className="flex flex-col items-center justify-center py-12 px-4 text-center border border-dashed border-line rounded-xl bg-surface">
    <div className="w-10 h-10 rounded-full bg-hover flex items-center justify-center text-muted mb-3">
      <Inbox className="w-5 h-5" />
    </div>
    <p className="text-sm font-semibold text-ink">{title}</p>
    <p className="text-xs text-muted mt-1 max-w-sm">{subtitle}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);
