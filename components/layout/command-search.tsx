"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils/cn";

export interface CommandRouteItem {
  href: string;
  key: string;
  label: string;
  group: string;
  hint: string;
}

export function CommandSearch({
  routes,
  className,
  compact = false,
  variant = "surface",
}: {
  routes: CommandRouteItem[];
  className?: string;
  compact?: boolean;
  variant?: "surface" | "sidebar";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const needle = query.trim().toLowerCase();
  const filtered = routes.filter(
    (item) =>
      !needle ||
      item.label.toLowerCase().includes(needle) ||
      item.group.toLowerCase().includes(needle) ||
      item.hint.toLowerCase().includes(needle),
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "flex items-center justify-between gap-2 rounded-none border px-3 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron",
          variant === "sidebar"
            ? "border-sidebar-border bg-sidebar-card text-sidebar-secondary hover:border-white/25 hover:text-sidebar-ink"
            : "border-border-warm bg-surface text-ink-secondary hover:border-border-strong hover:text-foreground",
          compact ? "min-h-9 w-36 sm:w-48" : "min-h-10 w-full",
          className,
        )}
      >
        <span className="flex items-center gap-2 truncate">
          <svg
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 opacity-70"
          >
            <circle
              cx="7"
              cy="7"
              r="4.75"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M10.5 10.5L13.75 13.75"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span className="truncate">Search...</span>
        </span>
        <kbd
          className={cn(
            "rounded-none border px-1.5 py-0.5 font-mono text-[10px]",
            variant === "sidebar"
              ? "border-sidebar-border bg-white/[0.06] text-sidebar-muted"
              : "border-border-warm bg-sandstone text-ink-muted",
          )}
        >
          ⌘K
        </kbd>
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Quick workspace search"
              className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-20"
              onClick={() => setOpen(false)}
            >
          <div
            className="w-full max-w-md overflow-hidden rounded-none border border-border-strong bg-surface shadow-2xl animate-gf-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-border-warm px-4 py-3">
              <svg
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-ink-muted"
              >
                <circle
                  cx="7"
                  cy="7"
                  r="4.75"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <path
                  d="M10.5 10.5L13.75 13.75"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              <input
                type="text"
                autoFocus
                placeholder="Jump to workspace..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full bg-transparent text-sm text-foreground placeholder:text-ink-muted focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-none border border-border-warm px-1.5 py-0.5 text-[11px] text-ink-muted hover:text-foreground"
              >
                ESC
              </button>
            </div>
            <div className="max-h-72 divide-y divide-border-warm/60 overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-ink-muted">
                  No matching workspace.
                </p>
              ) : (
                filtered.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setQuery("");
                      router.push(item.href);
                    }}
                    className="flex w-full items-center justify-between rounded-none px-3 py-2.5 text-left text-sm transition-colors hover:bg-white/[0.06]"
                  >
                    <div>
                      <p className="font-semibold text-foreground">
                        {item.label}
                      </p>
                      <p className="text-xs text-ink-muted">{item.hint}</p>
                    </div>
                    <span className="rounded-none border border-border-warm bg-white/[0.03] px-2 py-0.5 text-[11px] text-ink-secondary">
                      {item.group}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>,
            document.body,
          )
        : null}
    </>
  );
}
