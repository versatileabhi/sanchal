"use client";

import Link from "next/link";
import { useState } from "react";
import { createPortal } from "react-dom";
import { CommandSearch, type CommandRouteItem } from "@/components/layout/command-search";
import { DemoModeBar } from "@/components/layout/demo-mode-bar";
import { ThemeToggle } from "@/components/ui";
import { cn } from "@/lib/utils/cn";

export function MobileMoreButton({
  isActive,
  storeId,
  routes,
  isDemo,
}: {
  isActive: boolean;
  storeId?: string;
  routes: CommandRouteItem[];
  isDemo: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-label="More workspaces"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={cn(
          "flex min-h-11 items-center justify-center gap-1.5 rounded-full transition-all duration-100 active:scale-[0.96]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6F2EE]",
          isActive
            ? "bg-[#E6F2EE] px-3.5 py-2 text-xs font-bold text-[#0A3832] shadow-2xs"
            : "min-w-11 p-2 text-white/65 hover:text-white",
        )}
      >
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="h-5 w-5 shrink-0">
          <circle cx="5" cy="10" r="1.5" fill="currentColor" />
          <circle cx="10" cy="10" r="1.5" fill="currentColor" />
          <circle cx="15" cy="10" r="1.5" fill="currentColor" />
        </svg>
        {isActive ? <span>More</span> : null}
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="More tools and workspaces"
              className="fixed inset-0 z-50 flex items-end justify-center bg-[#062E28]/55 backdrop-blur-xs"
              onClick={() => setOpen(false)}
            >
              <div
                className="w-full max-w-md rounded-t-3xl border-t border-teal-900/10 bg-surface p-5 pb-8 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#07211D] dark:text-foreground">
                    Store Tools &amp; Navigation
                  </h2>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="min-h-11 rounded-full border border-teal-900/15 bg-white px-4 text-xs font-semibold text-[#07211D] active:scale-[0.96]"
                  >
                    Close
                  </button>
                </div>

                <CommandSearch routes={routes} compact />

                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    {
                      href: isDemo ? "/inventory?demo=1" : "/inventory",
                      label: "Stock & Batches",
                      sub: "FEFO & Catalog",
                      icon: "📦",
                    },
                    {
                      href: isDemo ? "/purchases?demo=1" : "/purchases",
                      label: "Purchases & OCR",
                      sub: "Supplier Bills",
                      icon: "🧾",
                    },
                    {
                      href: isDemo ? "/insights?demo=1" : "/insights",
                      label: "Insights & Saathi",
                      sub: "Health & Copilot",
                      icon: "✨",
                    },
                    {
                      href: isDemo ? "/dashboard?demo=1" : "/dashboard",
                      label: "Home Overview",
                      sub: "Smart Radar",
                      icon: "🏠",
                    },
                  ].map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className="flex min-h-16 items-center gap-3 rounded-2xl border border-teal-900/[0.08] bg-[#F2F7F5] p-3 transition-transform active:scale-[0.96]"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E6F2EE] text-lg">
                        {item.icon}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-[#07211D]">
                          {item.label}
                        </span>
                        <span className="block truncate text-[11px] text-[#4A6964]">
                          {item.sub}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-teal-900/[0.08] pt-3">
                  <DemoModeBar storeId={storeId} menuPlacement="up" />
                  <ThemeToggle iconOnly />
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
