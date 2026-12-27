import Link from "next/link";
import {
  DemoToolsMenu,
  SyncStatusPill,
} from "@/components/layout/demo-mode-bar";
import { SignOutButton } from "@/components/merchant/sign-out-button";
import {
  LanguageSwitcher,
  Logo,
  ThemeToggle,
} from "@/components/ui";
import type { StoreRole } from "@/features/auth/types";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { cn } from "@/lib/utils/cn";

export interface MerchantHeaderProps {
  storeId?: string;
  storeName: string;
  role: StoreRole;
  language: SupportedLanguage;
  activeRoute:
    | "dashboard"
    | "quick-sale"
    | "inventory"
    | "purchases"
    | "khata"
    | "insights";
}

export function MerchantHeader({
  storeId,
  storeName,
  language,
  activeRoute,
}: MerchantHeaderProps) {
  const dict = getDictionary(language);

  const navLinks = [
    { href: "/dashboard", key: "dashboard" as const, label: dict.nav.dashboard },
    { href: "/quick-sale", key: "quick-sale" as const, label: dict.nav.quickSale },
    { href: "/inventory", key: "inventory" as const, label: dict.nav.inventory },
    { href: "/purchases", key: "purchases" as const, label: dict.nav.purchases },
    { href: "/khata", key: "khata" as const, label: dict.nav.khata },
    { href: "/insights", key: "insights" as const, label: dict.nav.insights },
  ];

  const activeLabel =
    navLinks.find((item) => item.key === activeRoute)?.label ?? storeName;

  return (
    <header className="border-b border-teal-900/[0.06] bg-white/95 backdrop-blur-md dark:border-white/[0.08] dark:bg-surface">
      <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-1.5 px-3 py-1.5 sm:gap-2 sm:px-6">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <Link
            href="/dashboard"
            aria-label="GallaFlow Dashboard"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#C2E0D7] bg-[#E6F2EE]/70 sm:h-8 sm:w-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832]"
          >
            <Logo size={20} className="h-4.5 w-4.5 object-contain sm:h-5 sm:w-5" />
          </Link>
          <span className="truncate font-[family-name:var(--font-display)] text-xs font-bold text-[#07211D] sm:text-base dark:text-foreground">
            {activeLabel}
          </span>
          <span
            title="Live Counter Active"
            className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E8E3E]"
          />
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
          <SyncStatusPill storeId={storeId} />
          <LanguageSwitcher
            value={language}
            persistToProfile
            label={dict.languageLabel}
          />
          <div className="flex items-center">
            <div className="hidden sm:block">
              <ThemeToggle iconOnly />
            </div>
            <Link
              href="/insights"
              aria-label="Alerts & Store Health"
              className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#0A3832] transition-colors hover:bg-[#E6F2EE] active:scale-[0.96] sm:h-9 sm:w-9 dark:text-foreground dark:hover:bg-surface-hover"
            >
              <svg viewBox="0 0 20 20" fill="none" className="h-4.5 w-4.5" aria-hidden="true">
                <path
                  d="M10 3a5 5 0 00-5 5v2.6l-1.3 2.2A1 1 0 004.5 14h11a1 1 0 00.8-1.2L15 10.6V8a5 5 0 00-5-5zm-2 12a2 2 0 104 0"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span
                aria-hidden="true"
                className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[#1E8E3E]"
              />
            </Link>
          </div>
          <DemoToolsMenu storeId={storeId} language={language} />
          {storeId && !storeId.startsWith("demo-") ? (
            <SignOutButton label={dict.nav.signOut} />
          ) : null}
        </div>
      </div>

      <nav
        aria-label="Merchant navigation"
        className="border-t border-teal-900/[0.06] bg-surface/95"
      >
        <div className="mx-auto flex w-full max-w-6xl items-center gap-1 overflow-x-auto px-4 sm:px-6">
          {navLinks.map((item) => {
            const isActive = item.key === activeRoute;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 shrink-0 items-center border-b-2 px-3 py-1.5 text-sm font-semibold transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron",
                  isActive
                    ? "border-saffron text-saffron-hover"
                    : "border-transparent text-ink-secondary hover:border-border-strong hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
