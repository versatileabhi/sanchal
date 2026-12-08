import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export type BadgeVariant =
  | "neutral"
  | "saffron"
  | "forest"
  | "amber"
  | "danger";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const badgeClasses: Record<BadgeVariant, string> = {
  neutral: "border-border-warm bg-sandstone text-ink-secondary",
  saffron: "border-saffron/30 bg-saffron-soft text-saffron-hover",
  forest: "border-forest/25 bg-forest-soft text-forest",
  amber: "border-amber-status/30 bg-amber-soft text-amber-status",
  danger: "border-danger-status/30 bg-danger-soft text-danger-status",
};

export function Badge({
  variant = "neutral",
  className,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide",
        badgeClasses[variant],
        className,
      )}
      {...props}
    />
  );
}
