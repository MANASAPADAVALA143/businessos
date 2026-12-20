import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/hooks/useWorkspace';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-ink-primary leading-tight">{title}</h1>
        <p className="mt-1 text-[13px] text-ink-muted">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  valueTitle,
  sublabel,
  trend,
  trendPositive,
  icon,
  to,
}: {
  label: string;
  value: string;
  valueTitle?: string;
  sublabel: string;
  trend?: string;
  trendPositive?: boolean;
  icon?: React.ReactNode;
  to?: string;
}) {
  const navigate = useNavigate();
  return (
    <Card
      onClick={to ? () => navigate(to) : undefined}
      title={valueTitle}
      className={cn(
        'group relative overflow-hidden p-4 transition-all duration-150',
        to && 'cursor-pointer hover:border-border-strong hover:shadow-[var(--shadow-sm)]',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11.5px] font-medium text-ink-muted">{label}</span>
        {icon && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-accent transition-transform duration-150 group-hover:scale-105">
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-baseline gap-2">
        <span className="text-[22px] font-semibold tracking-[-0.025em] text-ink-primary tabular-nums">{value}</span>
        {trend && (
          <span
            className={cn(
              'whitespace-nowrap shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
              trendPositive === true
                ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                : trendPositive === false
                  ? 'bg-[var(--status-error-bg)] text-[var(--status-error-text)]'
                  : 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-text)]',
            )}
          >
            {trend}
          </span>
        )}
      </div>
      <div className="mt-1 truncate text-[11.5px] text-ink-muted">{sublabel}</div>
    </Card>
  );
}

export function QueryError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="p-8 text-center">
      <div className="text-[15px] font-semibold text-ink-primary">Unable to load live data</div>
      <p className="mt-1 text-[12.5px] text-ink-muted">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-lg border border-border-subtle px-3 py-1.5 text-[12.5px] font-medium hover:bg-surface-hover"
        >
          Retry
        </button>
      )}
    </Card>
  );
}

export function liveQueryFallback(opts: {
  isLoading: boolean;
  isError?: boolean;
  data?: unknown;
  error?: unknown;
  refetch?: () => unknown;
  requireData?: boolean;
}): React.ReactNode | null {
  if (opts.isLoading) return <LoadingSkeleton />;
  const missing = opts.requireData !== false && (opts.data === undefined || opts.data === null);
  if (opts.isError || missing) {
    const message = opts.error instanceof Error ? opts.error.message : 'Live workspace data failed to load.';
    return <QueryError message={message} onRetry={opts.refetch ? () => void opts.refetch?.() : undefined} />;
  }
  return null;
}

export function LoadingSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="space-y-2">
        <div className="h-7 w-60 rounded-lg bg-surface-hover" />
        <div className="h-4 w-80 rounded bg-surface-hover" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-xl border border-border-subtle bg-surface" />
        ))}
      </div>
      <div className="h-72 rounded-xl border border-border-subtle bg-surface" />
    </div>
  );
}

export function ToastViewport() {
  const { toasts, dismissToast } = useWorkspace();
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[80] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            'pointer-events-auto flex items-start justify-between gap-2 rounded-xl border border-border-subtle border-l-[3px] bg-surface p-3.5 shadow-[var(--shadow-lg)]',
            t.variant === 'success'
              ? 'border-l-emerald-600'
              : t.variant === 'error'
                ? 'border-l-red-600'
                : t.variant === 'warning'
                  ? 'border-l-amber-500'
                  : 'border-l-brand-accent',
          )}
        >
          <div className="min-w-0">
            <div className="text-[12.5px] font-semibold text-ink-primary">{t.title}</div>
            {t.detail && <div className="mt-0.5 text-[11.5px] text-ink-secondary">{t.detail}</div>}
          </div>
          <button
            onClick={() => dismissToast(t.id)}
            className="rounded px-1.5 py-0.5 text-ink-muted hover:bg-surface-hover hover:text-ink-primary text-xs"
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
