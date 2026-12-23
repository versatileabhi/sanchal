import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, type = "text", ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        "min-h-11 w-full rounded-full border border-zinc-200/90 bg-input px-4 py-2.5 text-base text-foreground shadow-2xs",
        "placeholder:text-ink-muted transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fresh/50 focus-visible:border-forest dark:border-white/15",
        "disabled:cursor-not-allowed disabled:bg-sandstone/60 disabled:opacity-55",
        className,
      )}
      {...props}
    />
  );
}
