import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'gold';
    size?: 'sm' | 'md' | 'lg';
  }
> = ({ className, variant = 'primary', size = 'md', children, onClick, disabled, ...props }) => {
  const [pending, setPending] = useState(false);
  const variants = {
    primary: 'bg-[#0a1628] text-[#e8eef7] border border-[#D4AF37]/30 hover:bg-[#122033] shadow-sm',
    secondary: 'bg-[#0F766E] text-white hover:bg-[#148F85] shadow-sm',
    gold: 'bg-[#D4AF37] text-[#060B19] font-semibold hover:bg-[#C6A14A] shadow-sm',
    outline: 'border border-control bg-elevated text-ink hover:bg-hover',
    ghost: 'text-muted hover:bg-hover hover:text-ink',
    danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-sm',
  };
  const sizes = {
    sm: 'px-2.5 py-1.5 text-xs rounded-md',
    md: 'px-4 py-2 text-sm rounded-lg',
    lg: 'px-6 py-3 text-sm rounded-xl',
  };
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
      disabled={disabled || pending}
      onClick={(e) => {
        const result = onClick?.(e);
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          setPending(true);
          Promise.resolve(result).finally(() => setPending(false));
        }
      }}
    >
      {pending ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          Processing…
        </>
      ) : (
        children
      )}
    </button>
  );
};

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <div className={cn('gn-panel rounded-xl text-ink overflow-hidden', className)} {...props}>
    {children}
  </div>
);

export const CardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <div className={cn('px-5 py-4 border-b border-line flex items-center justify-between gap-4', className)} {...props}>
    {children}
  </div>
);

export const CardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({ className, children, ...props }) => (
  <h3 className={cn('text-sm font-semibold text-ink font-display', className)} {...props}>
    {children}
  </h3>
);

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <div className={cn('p-5', className)} {...props}>
    {children}
  </div>
);

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className, ...props }) => (
  <input
    className={cn(
      'w-full rounded-lg border border-control bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-[#14B8A6] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/35 disabled:bg-elevated disabled:text-muted transition-colors',
      className
    )}
    {...props}
  />
);

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className, children, ...props }) => (
  <select
    className={cn(
      'w-full rounded-lg border border-control bg-input px-3 py-2 text-sm text-ink focus:border-[#14B8A6] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/35 disabled:bg-elevated disabled:text-muted transition-colors',
      className
    )}
    {...props}
  >
    {children}
  </select>
);

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className, ...props }) => (
  <textarea
    className={cn(
      'w-full rounded-lg border border-control bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-[#14B8A6] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/35 transition-colors',
      className
    )}
    {...props}
  />
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}> = ({ open, onClose, title, subtitle, children, maxWidth = 'max-w-xl' }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4">
      <div
        className={cn(
          'bg-surface text-ink rounded-2xl shadow-elevated w-full overflow-hidden border border-line',
          maxWidth
        )}
        style={{ backgroundColor: 'var(--color-surface)' }}
      >
        <div className="px-6 py-4 bg-elevated border-b border-line flex items-start justify-between">
          <div>
            <h3 className="text-base font-semibold text-ink font-display">{title}</h3>
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="text-muted hover:text-ink text-lg leading-none px-2 py-1 rounded-md hover:bg-hover"
          >
            ×
          </button>
        </div>
        <div className="p-6 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

export const Sheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-overlay">
      <div
        className="w-full max-w-lg bg-surface text-ink h-full shadow-elevated flex flex-col border-l border-line"
        style={{ backgroundColor: 'var(--color-surface)' }}
      >
        <div className="px-6 py-4 bg-elevated border-b border-line flex items-start justify-between">
          <div>
            <h3 className="text-base font-semibold text-ink font-display">{title}</h3>
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="text-muted hover:text-ink text-lg leading-none px-2 py-1 rounded-md hover:bg-hover"
          >
            ×
          </button>
        </div>
        <div className="p-6 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};
