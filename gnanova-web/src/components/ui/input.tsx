import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex h-9 w-full rounded-lg border border-border-subtle bg-[var(--bg-input)] px-3 py-1.5 text-[13px] text-ink-primary shadow-[var(--shadow-xs)] transition-colors placeholder:text-ink-muted hover:border-border-strong focus:border-brand-accent focus:outline-none focus:ring-2 focus:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'flex h-9 rounded-lg border border-border-subtle bg-[var(--bg-input)] px-3 py-1.5 text-[13px] text-ink-primary shadow-[var(--shadow-xs)] transition-colors hover:border-border-strong focus:border-brand-accent focus:outline-none focus:ring-2 focus:ring-brand-soft',
        className,
      )}
      {...props}
    />
  ),
);
Select.displayName = 'Select';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'flex w-full rounded-lg border border-border-subtle bg-[var(--bg-input)] px-3 py-2 text-[13px] text-ink-primary shadow-[var(--shadow-xs)] transition-colors placeholder:text-ink-muted hover:border-border-strong focus:border-brand-accent focus:outline-none focus:ring-2 focus:ring-brand-soft',
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';
