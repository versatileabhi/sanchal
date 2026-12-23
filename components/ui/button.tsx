import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger";

export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-[#181A20] text-white shadow-sm hover:bg-[#111827] focus-visible:ring-[#181A20] dark:bg-saffron dark:hover:bg-saffron-hover",
  secondary:
    "bg-[#88C62A] text-[#111827] font-bold shadow-xs hover:bg-[#74B816] focus-visible:ring-[#88C62A]",
  outline:
    "border border-zinc-200/90 bg-white text-zinc-900 shadow-2xs hover:bg-zinc-50 focus-visible:ring-zinc-400 dark:border-white/15 dark:bg-surface dark:text-foreground",
  ghost:
    "bg-transparent text-ink-secondary hover:bg-sandstone hover:text-foreground focus-visible:ring-zinc-400",
  danger:
    "border border-danger-status/20 bg-danger-status text-white shadow-xs hover:opacity-90 focus-visible:ring-danger-status",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3.5 py-1.5 text-xs sm:text-sm",
  md: "min-h-11 px-5 py-2.5 text-sm sm:text-base",
  lg: "min-h-12 px-6 py-3 text-base",
};

export function Button({
  variant = "primary",
  size = "md",
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-all duration-150 active:scale-[0.98]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:pointer-events-none disabled:opacity-50",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
}
