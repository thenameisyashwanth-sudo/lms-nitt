import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default:
          'bg-canvas-subtle text-text-secondary border-border',
        navy:
          'bg-[#0F294A]/10 text-[#0F294A] border-[#0F294A]/20 dark:bg-[#38BDF8]/15 dark:text-[#38BDF8] dark:border-[#38BDF8]/30',
        success:
          'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0] dark:bg-[#064E3B]/40 dark:text-[#6EE7B7] dark:border-[#047857]',
        warning:
          'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#78350F]/40 dark:text-[#FCD34D] dark:border-[#B45309]',
        danger:
          'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3] dark:bg-[#881337]/40 dark:text-[#FDA4AF] dark:border-[#BE123C]',
        info:
          'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD] dark:border-[#1D4ED8]',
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
