import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, type = "text", ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        "min-h-11 w-full rounded-none border border-border-strong bg-input px-3.5 py-2 text-base text-foreground",
        "placeholder:text-ink-muted transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron/45 focus-visible:border-saffron",
        "disabled:cursor-not-allowed disabled:bg-sandstone/60 disabled:opacity-55",
        className,
      )}
      {...props}
    />
  );
}
