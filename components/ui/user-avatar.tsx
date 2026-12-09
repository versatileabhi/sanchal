import Image from "next/image";
import { cn } from "@/lib/utils/cn";

export interface UserAvatarProps {
  /** Store or merchant name used for alt text and initials fallback. */
  name?: string;
  /** Custom avatar image path; defaults to the custom GallaFlow emblem. */
  src?: string;
  size?: "sm" | "md" | "lg";
  /** Render initials pill instead of the GallaFlow emblem when explicitly false. */
  showBrandMark?: boolean;
  tone?: "auto" | "sidebar";
  className?: string;
}

const sizeClasses: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  sm: "h-8 w-8 text-xs",
  md: "h-9 w-9 text-xs",
  lg: "h-11 w-11 text-sm",
};

const sizePixels: Record<NonNullable<UserAvatarProps["size"]>, number> = {
  sm: 32,
  md: 36,
  lg: 44,
};

function deriveInitials(name?: string): string {
  const words = (name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "GF";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
}

/**
 * Crisp circular GallaFlow merchant/store avatar with automatic initials fallback.
 */
export function UserAvatar({
  name = "GallaFlow",
  src = "/brand/gallaflow-avatar.png",
  size = "md",
  showBrandMark = true,
  tone = "auto",
  className,
}: UserAvatarProps) {
  const px = sizePixels[size];

  if (!showBrandMark) {
    return (
      <span
        aria-label={name}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-none border font-[family-name:var(--font-display)] font-bold tracking-tight select-none",
          tone === "sidebar"
            ? "border-sidebar-border bg-sidebar-card text-sidebar-ink"
            : "border-border-strong bg-forest-soft text-forest-ink",
          sizeClasses[size],
          className,
        )}
      >
        {deriveInitials(name)}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-none border",
        tone === "sidebar"
          ? "border-white/15 bg-sidebar-card"
          : "border-border-strong bg-surface",
        sizeClasses[size],
        className,
      )}
    >
      <Image
        src={src}
        alt={`${name} avatar`}
        width={px}
        height={px}
        className="h-full w-full object-cover"
      />
    </span>
  );
}
