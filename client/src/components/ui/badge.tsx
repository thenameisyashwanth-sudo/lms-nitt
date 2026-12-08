import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default:
          'bg-canvas-subtle text-text-secondary border-border',
        navy:
          'bg-[#0F294A]/10 text-[#0F294A] border-[#0F294A]/20 dark:bg-[#38BDF8]/15 dark:text-[#38BDF8] dark:border-[#38BDF8]/30',
        success:
          'bg-[#21643e] text-white border-transparent',
        warning:
          'bg-[#faf7ef] text-[#B45309] border-[#ded5bb] dark:bg-[#78350F]/40 dark:text-[#FCD34D] dark:border-[#B45309]',
        danger:
          'bg-[#983c40] text-white border-transparent',
        info:
          'bg-[#f1f5f8] text-[#1D4ED8] border-[#cdd9e1] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD] dark:border-[#1D4ED8]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
