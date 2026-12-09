import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export type AlertVariant = "info" | "success" | "warning" | "danger";

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  title?: string;
}

const alertClasses: Record<AlertVariant, string> = {
  info: "border-border-strong bg-sandstone/80 text-foreground",
  success: "border-forest/35 bg-forest-soft text-forest-ink",
  warning: "border-amber-status/35 bg-amber-soft text-amber-ink",
  danger: "border-danger-status/35 bg-danger-soft text-danger-ink",
};

export function Alert({
  variant = "info",
  title,
  children,
  className,
  ...props
}: AlertProps) {
  return (
    <div
      role={variant === "danger" || variant === "warning" ? "alert" : "status"}
      className={cn(
        "rounded-none border border-l-4 px-4 py-3 text-sm",
        alertClasses[variant],
        className,
      )}
      {...props}
    >
      {title ? <p className="font-semibold mb-0.5">{title}</p> : null}
      <div className="text-foreground/90">{children}</div>
    </div>
  );
}
