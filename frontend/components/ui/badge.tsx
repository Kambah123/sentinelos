import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:ring-offset-2 focus:ring-offset-slate-950",
  {
    variants: {
      variant: {
        default:
          "border-slate-700 bg-slate-800/80 text-slate-300",
        secondary:
          "border-slate-700 bg-slate-800 text-slate-300",
        success:
          "border-emerald-800/60 bg-emerald-950/60 text-emerald-400",
        warning:
          "border-amber-800/60 bg-amber-950/60 text-amber-400",
        destructive:
          "border-rose-800/60 bg-rose-950/60 text-rose-400",
        outline:
          "border-slate-600 text-slate-300",
        profit:
          "border-emerald-800/60 bg-emerald-950/60 text-emerald-400",
        loss:
          "border-rose-800/60 bg-rose-950/60 text-rose-400",
        accent:
          "border-emerald-700/50 bg-emerald-900/30 text-emerald-300",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
