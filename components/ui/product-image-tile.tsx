"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils/cn";

export interface ProductImageTileProps {
  name: string;
  imageUrl?: string | null;
  categoryEmoji: string;
  badgeText?: string | null;
  badgeTone?: "green" | "amber" | "ink";
  showFavorite?: boolean;
  compact?: boolean;
  className?: string;
}

export function ProductImageTile({
  name,
  imageUrl,
  categoryEmoji,
  badgeText,
  badgeTone = "green",
  showFavorite = true,
  compact = false,
  className,
}: ProductImageTileProps) {
  const [favorited, setFavorited] = useState(false);

  return (
    <div
      className={cn(
        "group relative flex items-center justify-center overflow-hidden border border-teal-900/[0.04] bg-[#E6F2EE]/50 dark:bg-sandstone",
        compact ? "h-12 w-12 shrink-0 rounded-xl" : "aspect-square w-full rounded-2xl",
        className,
      )}
    >
      {imageUrl ? (
        <Image
          src={imageUrl}
          alt={name}
          fill
          sizes={compact ? "48px" : "(max-width: 640px) 44vw, 220px"}
          unoptimized
          className={cn(
            "object-contain transition-transform duration-300 group-hover:scale-105",
            compact ? "p-1" : "p-3",
          )}
        />
      ) : compact ? (
        <span aria-hidden="true" className="text-2xl leading-none">
          {categoryEmoji}
        </span>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1.5 p-3 text-center text-[#5E7E79]">
          <span aria-hidden="true" className="text-4xl leading-none">
            {categoryEmoji}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5E7E79]/85">
            Photo Slot
          </span>
        </div>
      )}

      {!compact && badgeText ? (
        <span
          className={cn(
            "absolute top-2 left-2 rounded-full px-2.5 py-0.5 text-[10px] font-bold shadow-2xs",
            badgeTone === "green"
              ? "border border-[#C2E0D7] bg-[#E6F2EE] text-[#0A3832]"
              : badgeTone === "amber"
                ? "border border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]"
                : "bg-[#0A3832] text-white",
          )}
        >
          {badgeText}
        </span>
      ) : null}

      {!compact && showFavorite ? (
        <button
          type="button"
          aria-label={favorited ? `Unpin ${name}` : `Pin ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            setFavorited((prev) => !prev);
          }}
          className={cn(
            "absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 shadow-xs backdrop-blur-xs transition-colors",
            favorited
              ? "text-red-500"
              : "text-zinc-400 hover:text-red-500",
          )}
        >
          <svg
            viewBox="0 0 20 20"
            fill={favorited ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.6"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3.172 5.172a4 4 0 015.656 0L10 6.343l1.172-1.171a4 4 0 115.656 5.656L10 17.657l-6.828-6.829a4 4 0 010-5.656z"
            />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
