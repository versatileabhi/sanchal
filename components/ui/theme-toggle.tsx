"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils/cn";

export type ThemeMode = "dark" | "light";

const THEME_STORAGE_KEY = "gallaflow_theme";
const THEME_EVENT_NAME = "gallaflow-theme-change";

function readThemeFromDom(): ThemeMode {
  if (typeof document === "undefined") {
    return "light";
  }
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function subscribeTheme(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      const next: ThemeMode = event.newValue === "dark" ? "dark" : "light";
      applyThemeToDom(next);
      onStoreChange();
    }
  };
  window.addEventListener(THEME_EVENT_NAME, onStoreChange);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(THEME_EVENT_NAME, onStoreChange);
    window.removeEventListener("storage", handleStorage);
  };
}

function applyThemeToDom(theme: ThemeMode) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

export function ThemeToggle({
  className,
  variant = "surface",
  iconOnly = false,
}: {
  className?: string;
  variant?: "surface" | "sidebar";
  iconOnly?: boolean;
}) {
  const theme = useSyncExternalStore<ThemeMode>(
    subscribeTheme,
    readThemeFromDom,
    () => "light",
  );

  function toggleTheme() {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / privacy mode restrictions
    }
    applyThemeToDom(next);
    window.dispatchEvent(new Event(THEME_EVENT_NAME));
  }

  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      aria-pressed={!isDark}
      title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      className={cn(
        !className?.includes("hidden") && "inline-flex",
        "items-center justify-center font-semibold transition-all duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron",
        iconOnly
          ? "h-9 w-9 rounded-full border-0 bg-transparent text-[#0A3832] hover:bg-[#E6F2EE] dark:text-foreground dark:hover:bg-surface-hover"
          : "min-h-9 gap-1.5 rounded-2xl border px-3 py-1.5 text-xs",
        !iconOnly &&
          (variant === "sidebar"
            ? "border-sidebar-border bg-sidebar-card text-sidebar-secondary hover:text-sidebar-ink"
            : "border-border-strong bg-surface text-ink-secondary hover:bg-sandstone hover:text-foreground"),
        className,
      )}
    >
      {isDark ? (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[#FBBF24]"
        >
          <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.4" />
          <path
            d="M8 1.5v1.3M8 13.2v1.3M1.5 8h1.3M13.2 8h1.3M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="h-3.5 w-3.5 text-forest"
        >
          <path
            d="M13.3 9.7A5.4 5.4 0 0 1 6.3 2.7a5.5 5.5 0 1 0 7 7z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {!iconOnly ? (
        <span className="hidden sm:inline">{isDark ? "Light" : "Dark"}</span>
      ) : null}
    </button>
  );
}
