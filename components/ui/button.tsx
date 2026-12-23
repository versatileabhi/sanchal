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
    "bg-[#0A3832] text-white shadow-sm hover:bg-[#062E28] focus-visible:ring-[#0A3832] dark:bg-saffron dark:hover:bg-saffron-hover",
  secondary:
    "border border-[#C2E0D7] bg-[#E6F2EE] text-[#0A3832] font-bold shadow-2xs hover:bg-[#D5ECE4] focus-visible:ring-[#0A3832]",
  outline:
    "border border-teal-900/15 bg-white text-[#07211D] shadow-2xs hover:bg-[#EDF7F4] focus-visible:ring-[#0A3832] dark:border-white/15 dark:bg-surface dark:text-foreground",
  ghost:
    "bg-transparent text-ink-secondary hover:bg-[#E6F2EE] hover:text-[#07211D] focus-visible:ring-[#0A3832]",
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
        "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-all duration-100 ease-out active:scale-[0.96]",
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
