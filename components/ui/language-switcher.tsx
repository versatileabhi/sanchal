"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { writeLanguageCookie } from "@/lib/i18n/client";
import { LANGUAGE_OPTIONS } from "@/lib/i18n/dictionaries";
import { type SupportedLanguage } from "@/lib/i18n/types";
import { cn } from "@/lib/utils/cn";

export interface LanguageSwitcherProps {
  value: SupportedLanguage;
  onChange?: (language: SupportedLanguage) => void;
  /** When true, also persists the selection to profiles.preferred_language via PATCH /api/me. */
  persistToProfile?: boolean;
  label?: string;
  className?: string;
}

export function LanguageSwitcher({
  value,
  onChange,
  persistToProfile = false,
  label = "Language",
  className,
}: LanguageSwitcherProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<SupportedLanguage>(value);
  const [isPending, startTransition] = useTransition();
  const [statusError, setStatusError] = useState<string | null>(null);

  const activeLanguage = onChange ? value : selected;

  async function handleSelect(nextLanguage: SupportedLanguage) {
    setStatusError(null);
    setSelected(nextLanguage);
    writeLanguageCookie(nextLanguage);

    if (onChange) {
      onChange(nextLanguage);
    }

    if (persistToProfile) {
      try {
        const res = await fetch("/api/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preferredLanguage: nextLanguage }),
        });
        if (!res.ok) {
          setStatusError("Saved locally; sign in to sync profile preference.");
        }
      } catch {
        setStatusError("Saved locally; unable to reach server right now.");
      }
    }

    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div
        role="group"
        aria-label={label}
        className="inline-flex flex-wrap items-center gap-1 rounded-none border border-border-warm bg-sandstone p-1"
      >
        {LANGUAGE_OPTIONS.map((option) => {
          const isActive = activeLanguage === option.code;
          return (
            <button
              key={option.code}
              type="button"
              aria-pressed={isActive}
              disabled={isPending}
              onClick={() => void handleSelect(option.code)}
              className={cn(
                "min-h-9 rounded-none px-2.5 py-1 text-xs font-semibold transition-all duration-150 sm:text-sm",
                option.code !== "en" && "font-devanagari font-normal",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron",
                isActive
                  ? "border border-border-strong bg-surface text-foreground shadow-xs"
                  : "border border-transparent text-ink-secondary hover:bg-surface/60 hover:text-foreground",
              )}
            >
              {option.nativeLabel}
            </button>
          );
        })}
      </div>
      {statusError ? (
        <p className="text-xs text-amber-status" role="status">
          {statusError}
        </p>
      ) : null}
    </div>
  );
}
