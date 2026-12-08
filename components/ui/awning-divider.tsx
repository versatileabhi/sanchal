import { cn } from "@/lib/utils/cn";

export interface AwningDividerProps {
  className?: string;
  height?: "thin" | "medium";
}

/**
 * Subtle local-shop awning stripe motif separating workspace headers from content.
 */
export function AwningDivider({
  className,
  height = "thin",
}: AwningDividerProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "w-full bg-awning-stripe opacity-85",
        height === "thin" ? "h-1.5" : "h-2.5",
        className,
      )}
    />
  );
}
