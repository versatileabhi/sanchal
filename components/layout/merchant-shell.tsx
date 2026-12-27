import type { ReactNode } from "react";
import {
  CommandSearch,
  type CommandRouteItem,
} from "@/components/layout/command-search";
import {
  DemoToolsMenu,
  SyncStatusPill,
} from "@/components/layout/demo-mode-bar";
import { MobileMoreButton } from "@/components/layout/mobile-more-sheet";
import { PrefetchLink } from "@/components/layout/prefetch-link";
import { TodaySummaryBar } from "@/components/layout/today-summary-bar";
import { SignOutButton } from "@/components/merchant/sign-out-button";
import {
  BrandLogo,
  LanguageSwitcher,
  Logo,
  ThemeToggle,
  UserAvatar,
} from "@/components/ui";
import type { StoreRole } from "@/features/auth/types";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { cn } from "@/lib/utils/cn";

export type MerchantRouteKey =
  | "dashboard"
  | "quick-sale"
  | "inventory"
  | "purchases"
  | "khata"
  | "insights";

export interface MerchantShellProps {
  storeId?: string;
  storeName: string;
  storeSlug?: string;
  role: StoreRole;
  language: SupportedLanguage;
  activeRoute: MerchantRouteKey;
  initialTodaySummary?: { totalAmount: number; billCount: number };
  children: ReactNode;
}

function NavIcon({
  route,
  size = "16",
}: {
  route: MerchantRouteKey;
  size?: "16" | "21";
}) {
  const sizeClass = size === "21" ? "h-[21px] w-[21px]" : "h-4 w-4";

  switch (route) {
    case "dashboard":
      return (
        <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className={`${sizeClass} shrink-0`}>
          <rect x="2.5" y="2.5" width="5" height="5" rx="0" stroke="currentColor" strokeWidth="1.4" />
          <rect x="10.5" y="2.5" width="5" height="5" rx="0" stroke="currentColor" strokeWidth="1.4" />
          <rect x="2.5" y="10.5" width="5" height="5" rx="0" stroke="currentColor" strokeWidth="1.4" />
          <rect x="10.5" y="10.5" width="5" height="5" rx="0" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case "quick-sale":
      return (
        <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className={`${sizeClass} shrink-0`}>
          <path d="M9.8 2.2L4.2 10h4.5l-.5 5.8 5.6-7.8H9.3l.5-5.8z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
    case "inventory":
      return (
        <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className={`${sizeClass} shrink-0`}>
          <path d="M9 2.2L15 5.5v7L9 15.8 3 12.5v-7L9 2.2z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M3 5.5L9 8.8l6-3.3M9 8.8v7" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case "purchases":
      return (
        <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className={`${sizeClass} shrink-0`}>
          <path d="M4 2.5h10v13l-2-1.3-1.5 1.3L9 14.2l-1.5 1.3L6 14.2 4 15.5v-13z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M6.5 6h5M6.5 9h5M6.5 12h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "khata":
      return (
        <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className={`${sizeClass} shrink-0`}>
          <rect x="3.2" y="2.5" width="11.6" height="13" rx="0" stroke="currentColor" strokeWidth="1.4" />
          <path d="M6.5 6.5h5M6.5 9.5h5M6.5 12.5h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "insights":
      return (
        <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className={`${sizeClass} shrink-0`}>
          <path d="M2.5 12.5l4-4 3 2.5 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M12.5 5h3v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

export function MerchantShell({
  storeId,
  storeName,
  storeSlug,
  role,
  language,
  activeRoute,
  initialTodaySummary,
  children,
}: MerchantShellProps) {
  const dict = getDictionary(language);

  const groups: Array<{
    title: string;
    items: Array<{
      href: string;
      key: MerchantRouteKey;
      label: string;
      hint: string;
    }>;
  }> = [
    {
      title: "Overview",
      items: [
        {
          href: "/dashboard",
          key: "dashboard",
          label: dict.nav.dashboard,
          hint: "Live store KPIs, QR catalogue & activity",
        },
      ],
    },
    {
      title: "Counter & Stock",
      items: [
        {
          href: "/quick-sale",
          key: "quick-sale",
          label: dict.nav.quickSale,
          hint: "Record walk-in FEFO counter sales",
        },
        {
          href: "/inventory",
          key: "inventory",
          label: dict.nav.inventory,
          hint: "Catalogue, batches & stock ledger",
        },
        {
          href: "/purchases",
          key: "purchases",
          label: dict.nav.purchases,
          hint: "Wholesale bills & invoice OCR review",
        },
      ],
    },
    {
      title: "Ledger & Intelligence",
      items: [
        {
          href: "/khata",
          key: "khata",
          label: dict.nav.khata,
          hint: "Customer credit & repayments",
        },
        {
          href: "/insights",
          key: "insights",
          label: dict.nav.insights,
          hint: "Store health score & Galla Saathi",
        },
      ],
    },
  ];

  const allRoutes: CommandRouteItem[] = groups.flatMap((group) =>
    group.items.map((item) => ({
      ...item,
      group: group.title,
    })),
  );

  const activeItem = allRoutes.find((r) => r.key === activeRoute);

  const isQuickSale = activeRoute === "quick-sale";

  return (
    <div
      lang={language}
      className={cn(
        "flex w-full overflow-x-hidden bg-app text-foreground",
        isQuickSale ? "h-dvh overflow-hidden overscroll-none md:h-auto md:min-h-screen md:overflow-visible" : "min-h-screen",
      )}
    >
      {/* Persistent Command-Center Left Sidebar (Obsidian in Dark, Deep Forest-Teal in Light) */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col lg:w-64 border-r border-sidebar-border bg-sidebar text-sidebar-ink transition-colors duration-180">
        <div className="flex flex-col gap-4 px-4 pt-5 pb-4">
          <PrefetchLink
            href="/dashboard"
            className="inline-flex items-center gap-2.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
          >
            <Logo size={34} className="h-8 w-8 shrink-0 object-contain" />
            <BrandLogo variant="compact" tone="sidebar" />
          </PrefetchLink>

          <div className="rounded-2xl border border-sidebar-border bg-sidebar-card px-3.5 py-3">
            <div className="flex items-center gap-3">
              <UserAvatar name={storeName} size="md" tone="sidebar" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-sidebar-muted">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] animate-gf-pulse" />
                    {dict.dashboard.activeStoreLabel}
                  </span>
                  <span className="rounded-full border border-emerald-400/25 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-[#34D399]">
                    {role}
                  </span>
                </div>
                {/* Store name remains untranslated per Blueprint Section 14.3 */}
                <p className="mt-0.5 truncate font-[family-name:var(--font-display)] text-sm font-semibold text-sidebar-ink">
                  {storeName}
                </p>
                {storeSlug ? (
                  <p className="truncate font-mono text-[11px] text-sidebar-muted">
                    /{storeSlug}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <CommandSearch routes={allRoutes} variant="sidebar" />
        </div>

        <nav
          aria-label="Sidebar navigation"
          className="flex-1 space-y-5 overflow-y-auto px-3 py-2"
        >
          {groups.map((group) => (
            <div key={group.title} className="space-y-1">
              <p className="px-2.5 pb-1 text-[11px] font-medium text-sidebar-muted">
                {group.title}
              </p>
              {group.items.map((item) => {
                const isActive = item.key === activeRoute;
                return (
                  <PrefetchLink
                    key={item.key}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "group flex items-center justify-between rounded-2xl border px-3 py-2.5 text-sm font-medium transition-all duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron",
                      isActive
                        ? "[background:var(--sidebar-active-bg)] border-[color:var(--sidebar-active-border)] text-sidebar-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                        : "border-transparent text-sidebar-secondary hover:bg-white/[0.06] hover:text-sidebar-ink",
                    )}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span
                        className={cn(
                          isActive
                            ? "text-[#34D399]"
                            : "text-sidebar-muted group-hover:text-sidebar-secondary",
                        )}
                      >
                        <NavIcon route={item.key} />
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="h-4 w-1 rounded-full bg-[#10B981]"
                      />
                    ) : null}
                  </PrefetchLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4">
          <div className="rounded-2xl border border-sidebar-border bg-sidebar-card p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-[family-name:var(--font-display)] font-semibold text-sidebar-ink">
                {dict.insights.saathiTitle}
              </span>
              <span className="rounded-full border border-sidebar-border bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-sidebar-secondary">
                Read-Only
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-sidebar-muted">
              INR · Asia/Kolkata · RLS Protected
            </p>
          </div>
        </div>
      </aside>

      {/* Right Main Telemetry Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-teal-900/[0.06] bg-white/95 backdrop-blur-md dark:border-white/[0.08] dark:bg-surface/95">
          <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-1.5 px-2.5 py-1.5 sm:gap-2 sm:px-4 lg:px-6">
            {/* Left: Clean Breadcrumb / Active Page Title (+ mobile Logo link) */}
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <PrefetchLink
                href={storeId?.startsWith("demo-") ? "/dashboard?demo=1" : "/dashboard"}
                aria-label="GallaFlow Dashboard"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#C2E0D7] bg-[#E6F2EE]/70 sm:h-8 sm:w-8 md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832]"
              >
                <Logo size={20} className="h-4.5 w-4.5 object-contain sm:h-5 sm:w-5" />
              </PrefetchLink>
              <div className="flex min-w-0 items-center gap-1">
                <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium text-[#4A6964] dark:text-ink-muted">
                  <span>{activeItem?.group ?? "Overview"}</span>
                  <span aria-hidden="true">/</span>
                </span>
                <span className="truncate font-[family-name:var(--font-display)] text-xs font-bold text-[#07211D] sm:text-base dark:text-foreground">
                  {activeItem?.label ?? storeName}
                </span>
                <span
                  title="Live Counter Active"
                  className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E8E3E]"
                />
              </div>
            </div>

            {/* Right: 1. Sync Status · 2. Language Capsule · 3. Borderless Icons · 4. Demo & Tools */}
            <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
              <SyncStatusPill storeId={storeId} />
              <LanguageSwitcher
                value={language}
                persistToProfile={Boolean(storeId && !storeId.startsWith("demo-"))}
                label={dict.languageLabel}
              />
              <div className="flex items-center">
                <div className="hidden sm:block">
                  <ThemeToggle iconOnly />
                </div>
                <PrefetchLink
                  href={storeId?.startsWith("demo-") ? "/insights?demo=1" : "/insights"}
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
                </PrefetchLink>
              </div>
              <DemoToolsMenu storeId={storeId} language={language} />
              {storeId && !storeId.startsWith("demo-") ? (
                <SignOutButton label={dict.nav.signOut} />
              ) : null}
            </div>
          </div>

          <div className={isQuickSale ? "hidden md:block" : ""}>
            <TodaySummaryBar
              storeId={storeId}
              language={language}
              initialSummary={initialTodaySummary}
            />
          </div>
        </header>

        <main
          className={cn(
            "mx-auto w-full max-w-[1240px] flex-1 animate-gf-enter",
            isQuickSale
              ? "overflow-hidden p-0 overscroll-none md:overflow-visible md:px-4 md:py-4 lg:px-6 md:pb-10"
              : "px-4 py-3 pb-28 sm:py-4 lg:px-6 md:pb-10",
          )}
        >
          {children}
        </main>

        {/* Floating Deep Teal Bottom Navigation Dock (Mobile PhonePe-Style) */}
        <nav
          aria-label="Merchant navigation"
          className="mobile-bottom-tabbar fixed right-4 bottom-3 left-4 z-40 mx-auto flex max-w-sm items-center justify-around rounded-full border border-white/10 bg-[#0A2E28]/95 px-3 py-1.5 text-white shadow-2xl backdrop-blur-md md:hidden"
        >
          {allRoutes
            .filter((item) =>
              ["dashboard", "quick-sale", "khata"].includes(item.key),
            )
            .map((item) => {
              const isActive = item.key === activeRoute;
              const isDemo = Boolean(storeId?.startsWith("demo-"));
              const href = isDemo ? `${item.href}?demo=1` : item.href;
              const shortLabel =
                item.key === "dashboard"
                  ? dict.nav.home
                  : item.key === "quick-sale"
                    ? "POS"
                    : dict.nav.khata;
              return (
                <PrefetchLink
                  key={item.key}
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  className={cn(
                    "flex min-h-11 items-center justify-center gap-1.5 rounded-full transition-all duration-100 active:scale-[0.96]",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6F2EE]",
                    isActive
                      ? "bg-[#E6F2EE] px-3.5 py-2 text-xs font-bold text-[#0A3832] shadow-2xs"
                      : "min-w-11 p-2 text-white/65 hover:text-white",
                  )}
                >
                  <NavIcon route={item.key as MerchantRouteKey} size="21" />
                  {isActive ? <span className="whitespace-nowrap">{shortLabel}</span> : null}
                </PrefetchLink>
              );
            })}
          <MobileMoreButton
            isActive={["inventory", "purchases", "insights"].includes(activeRoute)}
            storeId={storeId}
            routes={allRoutes}
            isDemo={Boolean(storeId?.startsWith("demo-"))}
          />
        </nav>
      </div>
    </div>
  );
}
