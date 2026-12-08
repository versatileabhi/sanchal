import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface BrandLogoProps {
  /** Layout mode for header, compact mobile bar, or icon-only surfaces. */
  variant?: "full" | "compact" | "mark";
  /** Brand wordmark override (useful because Sanchal is provisional pending IP review). */
  brandName?: string;
  /** Optional subtitle/campaign line below the wordmark in full mode. */
  tagline?: string;
  /** Show tagline below wordmark when variant is "full". */
  showTagline?: boolean;
  /** Drop in a custom SVG/Image component later without refactoring callers. */
  logoSlot?: ReactNode;
  className?: string;
}

function DefaultStorefrontMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={cn("h-9 w-9 shrink-0", className)}
    >
      {/* Warm sandstone badge frame */}
      <rect
        x="1.5"
        y="1.5"
        width="37"
        height="37"
        rx="10"
        fill="#FDEBE1"
        stroke="#D95D24"
        strokeWidth="1.5"
      />
      {/* Kirana shop awning canopy line-art */}
      <path
        d="M8 14.5L10.5 9.5H29.5L32 14.5"
        stroke="#1B4D3E"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8 14.5C8 16.4 9.5 17.8 11.4 17.8C13.3 17.8 14.8 16.4 14.8 14.5C14.8 16.4 16.3 17.8 18.2 17.8C20.1 17.8 21.6 16.4 21.6 14.5C21.6 16.4 23.1 17.8 25 17.8C26.9 17.8 28.4 16.4 28.4 14.5C28.4 16.4 29.9 17.8 32 17.8"
        stroke="#D95D24"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Shop counter & ledger arch */}
      <path
        d="M10.5 18.2V29.5H29.5V18.2"
        stroke="#1B4D3E"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.5 29.5V23.5C15.5 22.1 16.6 21 18 21H22C23.4 21 24.5 22.1 24.5 23.5V29.5"
        stroke="#D95D24"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Pluggable brand mark + wordmark placeholder.
 * Pass `logoSlot` to swap the artwork when the final brand identity is approved.
 */
export function BrandLogo({
  variant = "full",
  brandName = "Sanchal",
  tagline = "Intelligence for Every Local Business",
  showTagline = false,
  logoSlot,
  className,
}: BrandLogoProps) {
  const mark = logoSlot ?? <DefaultStorefrontMark />;

  if (variant === "mark") {
    return (
      <span className={cn("inline-flex items-center", className)} aria-label={brandName}>
        {mark}
      </span>
    );
  }

  return (
    <div className={cn("inline-flex items-center gap-3", className)}>
      {mark}
      <div className="flex flex-col leading-tight">
        <div className="flex items-baseline gap-2">
          <span className="font-[family-name:var(--font-display)] text-xl font-bold tracking-tight text-foreground">
            {brandName}
          </span>
          <span className="text-xs font-medium text-forest">संचाल</span>
        </div>
        {variant === "full" && showTagline ? (
          <span className="text-xs text-ink-secondary">{tagline}</span>
        ) : null}
      </div>
    </div>
  );
}
