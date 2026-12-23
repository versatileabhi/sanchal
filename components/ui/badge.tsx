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
  neutral: "bg-[#EDF7F4] text-[#4A6964] border border-[#C2E0D7]/60",
  saffron: "bg-[#E0E7FF] text-[#3730A3] border border-[#C7D2FE]",
  forest: "bg-[#E6F2EE] text-[#0A3832] border border-[#C2E0D7]",
  amber: "bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]",
  danger: "bg-[#FEE2E2] text-[#B3261E] border border-[#FECACA]",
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
