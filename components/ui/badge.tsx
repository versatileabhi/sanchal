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
  saffron: "border-saffron/30 bg-saffron-soft text-saffron-ink",
  forest: "border-forest/30 bg-forest-soft text-forest-ink",
  amber: "border-amber-status/30 bg-amber-soft text-amber-ink",
  danger: "border-danger-status/30 bg-danger-soft text-danger-ink",
};

export function Badge({
  variant = "neutral",
  className,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-none border px-2 py-0.5 text-xs font-medium",
        badgeClasses[variant],
        className,
      )}
      {...props}
    />
  );
}
