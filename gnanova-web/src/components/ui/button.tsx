import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-[13px] font-medium transition-all duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40 focus-visible:ring-offset-1 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:opacity-45',
  {
    variants: {
      variant: {
        default: 'bg-brand text-white shadow-[0_1px_2px_rgba(15,23,42,0.18)] hover:bg-brand-hover',
        secondary:
          'border border-border-subtle bg-surface text-ink-primary shadow-[var(--shadow-xs)] hover:bg-surface-hover hover:border-border-strong',
        ghost: 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary',
        accent: 'bg-brand-accent text-white shadow-[0_1px_2px_rgba(37,99,235,0.3)] hover:opacity-92',
        destructive: 'bg-red-600 text-white shadow-[0_1px_2px_rgba(220,38,38,0.28)] hover:bg-red-700',
      },
      size: {
        default: 'h-9 px-3.5 py-1.5',
        sm: 'h-7.5 px-2.5 py-1 text-[11.5px] rounded-md',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button ref={ref} type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  ),
);
Button.displayName = 'Button';
