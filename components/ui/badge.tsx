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
  neutral: "bg-sandstone text-ink-secondary",
  saffron: "bg-saffron-soft text-saffron-ink",
  forest: "bg-forest-soft text-forest-ink",
  amber: "bg-amber-soft text-amber-ink",
  danger: "bg-danger-soft text-danger-ink",
};

export function Badge({
  variant = "neutral",
  className,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-semibold",
        badgeClasses[variant],
        className,
      )}
      {...props}
    />
  );
}
