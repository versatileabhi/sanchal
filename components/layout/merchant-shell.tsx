import type { ReactNode } from "react";
import { SaathiDrawer } from "@/components/copilot/saathi-drawer";
import {
  CommandSearch,
  type CommandRouteItem,
} from "@/components/layout/command-search";
import { DemoModeBar } from "@/components/layout/demo-mode-bar";
import { PrefetchLink } from "@/components/layout/prefetch-link";
import { TodaySummaryBar } from "@/components/layout/today-summary-bar";
import { SignOutButton } from "@/components/merchant/sign-out-button";
import {
  AwningDivider,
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

  return (
    <div
      lang={language}
      className="flex min-h-screen w-full overflow-x-hidden bg-bazaar-motif text-foreground"
    >
      {/* Persistent Command-Center Left Sidebar (Obsidian in Dark, Deep Forest-Teal in Light) */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col lg:w-64 border-r border-sidebar-border bg-sidebar text-sidebar-ink transition-colors duration-180">
        <div className="flex flex-col gap-4 px-4 pt-5 pb-4">
          <PrefetchLink
            href="/dashboard"
            className="inline-flex items-center gap-2.5 rounded-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
          >
            <Logo size={34} className="h-8 w-8 shrink-0 object-contain" />
            <BrandLogo variant="compact" tone="sidebar" />
          </PrefetchLink>

          <div className="rounded-none border border-sidebar-border bg-sidebar-card px-3.5 py-3">
            <div className="flex items-center gap-3">
              <UserAvatar name={storeName} size="md" tone="sidebar" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-sidebar-muted">
                    <span className="h-1.5 w-1.5 rounded-none bg-[#10B981] animate-gf-pulse" />
                    {dict.dashboard.activeStoreLabel}
                  </span>
                  <span className="rounded-none border border-emerald-400/25 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#34D399]">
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
                      "group flex items-center justify-between rounded-none border px-3 py-2.5 text-sm font-medium transition-all duration-150",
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
                        className="h-4 w-0.5 rounded-none bg-[#10B981]"
                      />
                    ) : null}
                  </PrefetchLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4">
          <div className="rounded-none border border-sidebar-border bg-sidebar-card p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-[family-name:var(--font-display)] font-semibold text-sidebar-ink">
                {dict.insights.saathiTitle}
              </span>
              <span className="rounded-none border border-sidebar-border bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-sidebar-secondary">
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
        <header className="sticky top-0 z-30 border-b border-border-warm bg-surface">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            {/* Breadcrumb & Mobile Brand */}
            <div className="flex items-center gap-2.5 min-w-0">
              <PrefetchLink
                href="/dashboard"
                aria-label="GallaFlow Dashboard"
                className="md:hidden rounded-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
              >
                <Logo size={34} className="h-8 w-8 object-contain" />
              </PrefetchLink>
              <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
                <PrefetchLink
                  href="/dashboard"
                  className="hidden sm:inline-flex items-center gap-1.5 text-ink-muted hover:text-foreground transition-colors"
                >
                  <svg
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                  >
                    <path
                      d="M2.5 7L8 2.5 13.5 7v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V7z"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>{activeItem?.group ?? "Overview"}</span>
                </PrefetchLink>
                <span className="hidden sm:inline text-ink-muted">/</span>
                <span className="truncate font-[family-name:var(--font-display)] font-semibold text-foreground">
                  {activeItem?.label ?? storeName}
                </span>
              </div>
            </div>

            {/* Right Utility Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="md:hidden">
                <CommandSearch routes={allRoutes} compact />
              </div>
              <DemoModeBar storeId={storeId} />
              <ThemeToggle />
              {storeId ? (
                <SaathiDrawer
                  storeId={storeId}
                  language={language}
                  mode="drawer"
                />
              ) : null}
              <LanguageSwitcher
                value={language}
                persistToProfile={Boolean(storeId && !storeId.startsWith("demo-"))}
                label={dict.languageLabel}
              />
              <UserAvatar name={storeName} size="sm" />
              {storeId && !storeId.startsWith("demo-") ? (
                <SignOutButton label={dict.nav.signOut} />
              ) : null}
            </div>
          </div>

          <AwningDivider />
          <TodaySummaryBar
            storeId={storeId}
            language={language}
            initialSummary={initialTodaySummary}
          />
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-8 md:pb-8 animate-gf-enter">
          {children}
        </main>

        <nav
          aria-label="Merchant navigation"
          style={{ borderRadius: "1rem" }}
          className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 flex md:hidden min-h-11 items-stretch justify-between gap-1 border border-border-strong bg-surface px-2 py-1.5 shadow-[0_10px_24px_rgba(15,23,42,0.2)]"
        >
          {allRoutes.map((item) => {
            const isActive = item.key === activeRoute;
            return (
              <PrefetchLink
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                aria-label={item.label}
                title={item.label}
                className={cn(
                  "relative flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-none px-1 transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-saffron",
                  isActive
                    ? "bg-saffron-soft text-saffron-ink shadow-[inset_0_-2px_0_var(--accent-saffron)]"
                    : "text-ink-secondary hover:bg-sandstone hover:text-foreground",
                )}
              >
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2.5 top-0 h-0.5 rounded-none bg-saffron"
                  />
                ) : null}
                <NavIcon route={item.key as MerchantRouteKey} size="21" />
              </PrefetchLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
