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
    "bg-saffron text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_14px_rgba(232,108,50,0.25)] hover:bg-saffron-hover focus-visible:ring-saffron",
  secondary:
    "border border-forest/30 bg-forest text-white shadow-xs hover:bg-forest-hover focus-visible:ring-forest",
  outline:
    "border border-border-strong bg-surface text-foreground hover:bg-sandstone focus-visible:ring-saffron",
  ghost:
    "bg-transparent text-ink-secondary hover:bg-sandstone hover:text-foreground focus-visible:ring-saffron",
  danger:
    "border border-danger-status/30 bg-danger-status text-white shadow-xs hover:opacity-90 focus-visible:ring-danger-status",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 py-1.5 text-sm",
  md: "min-h-11 px-4 py-2.5 text-sm sm:text-base",
  lg: "min-h-12 px-5 py-3 text-base",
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
        "inline-flex items-center justify-center gap-2 rounded-none font-semibold transition-all duration-150 active:scale-[0.99]",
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
