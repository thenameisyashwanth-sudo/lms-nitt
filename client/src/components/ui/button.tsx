import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F294A]/40 dark:focus-visible:ring-[#38BDF8]/40 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'bg-[#174650] text-white hover:bg-[#103841] dark:bg-[#38BDF8] dark:text-[#0B1120] dark:hover:bg-[#60A5FA]',
        secondary:
          'bg-canvas-subtle text-text-primary border border-border hover:bg-slate-200/70 dark:hover:bg-slate-800',
        outline:
          'border border-border bg-canvas-surface text-text-primary hover:bg-canvas-subtle',
        ghost: 'text-text-secondary hover:bg-canvas-subtle hover:text-text-primary',
        destructive:
          'bg-[#BE123C] text-white hover:bg-[#9F1239] dark:bg-[#E11D48] dark:hover:bg-[#BE123C]',
        amber:
          'bg-[#B45309] text-white hover:bg-[#92400E] dark:bg-[#D97706] dark:text-[#0B1120]',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-md px-5',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
