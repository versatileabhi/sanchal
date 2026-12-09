import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface BrandLogoProps {
  /** Layout mode for header, compact mobile bar, or icon-only surfaces. */
  variant?: "full" | "compact" | "mark";
  /** Brand wordmark override for accessibility alt text. */
  brandName?: string;
  /** Optional subtitle/campaign line below the lockup in full mode. */
  tagline?: string;
  /** Show tagline below lockup when variant is "full". */
  showTagline?: boolean;
  /** Drop in custom artwork later without refactoring callers. */
  logoSlot?: ReactNode;
  /** Render the light-on-dark lockup when placed inside the deep-teal/obsidian sidebar rail. */
  tone?: "auto" | "sidebar";
  className?: string;
}

/**
 * Theme-aware GallaFlow brand lockup (`GallaFlow` + `गल्लाफ्लो`).
 * Renders the light-surface lockup in Light mode, the dark-surface lockup in Dark mode
 * (and inside the deep-teal/obsidian sidebar), switching cleanly via CSS `data-theme`.
 */
export function BrandLogo({
  variant = "full",
  brandName = "GallaFlow",
  tagline = "Intelligence for Every Local Business",
  showTagline = false,
  logoSlot,
  tone = "auto",
  className,
}: BrandLogoProps) {
  const altText = `${brandName} — गल्लाफ्लो`;

  if (logoSlot) {
    return (
      <div className={cn("inline-flex items-center gap-3", className)}>
        {logoSlot}
      </div>
    );
  }

  if (variant === "mark") {
    return (
      <span className={cn("inline-flex items-center", className)}>
        <Image
          src="/brand/gallaflow-mark.png"
          alt={altText}
          width={164}
          height={136}
          priority
          className="h-8 w-auto object-contain"
        />
      </span>
    );
  }

  const sizeClass =
    variant === "full" ? "h-10 w-auto sm:h-11" : "h-8 w-auto sm:h-9";

  return (
    <div className={cn("inline-flex flex-col items-start gap-1", className)}>
      {tone === "sidebar" ? (
        <Image
          src="/brand/gallaflow-logo-dark.png"
          alt={altText}
          width={766}
          height={163}
          priority
          className={cn(sizeClass, "object-contain")}
        />
      ) : (
        <>
          <Image
            src="/brand/gallaflow-logo-light.png"
            alt={altText}
            width={765}
            height={162}
            priority
            className={cn("brand-logo-light object-contain", sizeClass)}
          />
          <Image
            src="/brand/gallaflow-logo-dark.png"
            alt={altText}
            width={766}
            height={163}
            priority
            className={cn("brand-logo-dark object-contain", sizeClass)}
          />
        </>
      )}

      {variant === "full" && showTagline ? (
        <span
          className={cn(
            "text-xs",
            tone === "sidebar" ? "text-sidebar-secondary" : "text-ink-secondary",
          )}
        >
          {tagline}
        </span>
      ) : null}
    </div>
  );
}
