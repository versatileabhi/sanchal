"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils/cn";

export type ProductImageTileSize = "pos" | "drawer" | "desktop" | "tile";

export interface ProductImageTileProps {
  name: string;
  imageUrl?: string | null;
  categoryEmoji: string;
  categoryName?: string | null;
  badgeText?: string | null;
  badgeTone?: "green" | "amber" | "ink";
  showFavorite?: boolean;
  compact?: boolean;
  size?: ProductImageTileSize;
  className?: string;
}

function resolveCategoryTintClass(
  categoryName?: string | null,
  categoryEmoji?: string,
): string {
  const label = (categoryName ?? "").toLowerCase();
  if (
    /dairy|milk|butter|curd|paneer|cheese/.test(label) ||
    categoryEmoji === "🥛" ||
    categoryEmoji === "🧈" ||
    categoryEmoji === "🧀"
  ) {
    return "border-[#1A73E8]/[0.12] bg-[#E8F1FD] text-[#1557B0] dark:bg-sandstone";
  }
  if (
    /bakery|bread|pav|cake|toast/.test(label) ||
    categoryEmoji === "🍞" ||
    categoryEmoji === "🥐"
  ) {
    return "border-[#92400E]/[0.12] bg-[#FFF8E6] text-[#92400E] dark:bg-sandstone";
  }
  if (
    /snack|biscuit|noodle|namkeen|chips|chocolate|beverage|drink|tea|coffee/.test(
      label,
    ) ||
    categoryEmoji === "🍪" ||
    categoryEmoji === "🍜" ||
    categoryEmoji === "🍿" ||
    categoryEmoji === "☕"
  ) {
    return "border-[#B3261E]/[0.10] bg-[#FFE8E0] text-[#9A3412] dark:bg-sandstone";
  }
  return "border-[#0A3832]/[0.10] bg-[#EDF7F4] text-[#0A3832] dark:bg-sandstone";
}

const sizeClasses: Record<ProductImageTileSize, string> = {
  drawer: "h-10 w-10 shrink-0 rounded-xl",
  pos: "h-12 w-12 shrink-0 rounded-xl",
  desktop: "h-14 w-14 shrink-0 rounded-xl",
  tile: "aspect-square w-full rounded-2xl",
};

const iconTextSizes: Record<ProductImageTileSize, string> = {
  drawer: "text-xl leading-none",
  pos: "text-2xl leading-none",
  desktop: "text-2xl leading-none",
  tile: "text-4xl leading-none",
};

export function ProductImageTile({
  name,
  imageUrl,
  categoryEmoji,
  categoryName,
  badgeText,
  badgeTone = "green",
  showFavorite = true,
  compact = false,
  size,
  className,
}: ProductImageTileProps) {
  const [favorited, setFavorited] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const resolvedSize: ProductImageTileSize = size ?? (compact ? "pos" : "tile");
  const showImage = Boolean(imageUrl) && failedUrl !== imageUrl;
  const categoryTintClass = resolveCategoryTintClass(categoryName, categoryEmoji);

  return (
    <div
      className={cn(
        "group relative flex items-center justify-center overflow-hidden transition-colors",
        showImage
          ? "border border-teal-900/[0.08] bg-white/95 p-1 shadow-xs"
          : cn("border", categoryTintClass),
        sizeClasses[resolvedSize],
        className,
      )}
    >
      {showImage && imageUrl ? (
        <Image
          src={imageUrl}
          alt={name}
          fill
          sizes={
            resolvedSize === "drawer"
              ? "40px"
              : resolvedSize === "pos"
                ? "48px"
                : resolvedSize === "desktop"
                  ? "56px"
                  : "(max-width: 640px) 44vw, 220px"
          }
          unoptimized
          onError={() => setFailedUrl(imageUrl)}
          className={cn(
            "object-contain transition-transform duration-300 group-hover:scale-105",
            resolvedSize === "tile" ? "p-2.5" : "p-0.5",
          )}
        />
      ) : resolvedSize !== "tile" ? (
        <span aria-hidden="true" className={iconTextSizes[resolvedSize]}>
          {categoryEmoji}
        </span>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1.5 p-3 text-center text-[#5E7E79]">
          <span aria-hidden="true" className={iconTextSizes.tile}>
            {categoryEmoji}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5E7E79]/85">
            Photo Slot
          </span>
        </div>
      )}

      {resolvedSize === "tile" && badgeText ? (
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

      {resolvedSize === "tile" && showFavorite ? (
        <button
          type="button"
          aria-label={favorited ? `Unpin ${name}` : `Pin ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            setFavorited((prev) => !prev);
          }}
          className={cn(
            "absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 shadow-xs backdrop-blur-xs transition-colors",
            favorited ? "text-red-500" : "text-zinc-400 hover:text-red-500",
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
