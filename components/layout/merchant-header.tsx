import Link from "next/link";
import { SaathiDrawer } from "@/components/copilot/saathi-drawer";
import { SignOutButton } from "@/components/merchant/sign-out-button";
import {
  AwningDivider,
  Badge,
  BrandLogo,
  LanguageSwitcher,
  Logo,
  UserAvatar,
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
  role,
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

  return (
    <header className="border-b border-black/[0.05] bg-white/90 backdrop-blur-md dark:border-white/[0.08] dark:bg-surface">
      <div>
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fresh"
            >
              <Logo size={34} className="h-8 w-8 shrink-0 object-contain" />
              <BrandLogo variant="compact" />
            </Link>
            <div className="hidden h-6 w-px bg-border-warm sm:block" />
            <div className="flex items-center gap-2">
              <UserAvatar name={storeName} size="sm" />
              <div className="flex items-baseline gap-2">
                <span className="text-xs text-ink-muted">
                  {dict.dashboard.activeStoreLabel}
                </span>
                {/* Store name remains untranslated per Blueprint Section 14.3 */}
                <span className="font-[family-name:var(--font-display)] text-sm font-semibold text-foreground sm:text-base">
                  {storeName}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {storeId ? (
              <SaathiDrawer
                storeId={storeId}
                language={language}
                mode="drawer"
              />
            ) : null}
            <Badge variant="forest">
              {dict.dashboard.roleLabel}: {role}
            </Badge>
            <LanguageSwitcher
              value={language}
              persistToProfile
              label={dict.languageLabel}
            />
            <SignOutButton label={dict.nav.signOut} />
          </div>
        </div>
      </div>

      <nav
        aria-label="Merchant navigation"
        className="border-b border-border-warm bg-surface/95"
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
                  "inline-flex min-h-11 shrink-0 items-center border-b-2 px-3.5 py-2 text-sm font-semibold transition-colors",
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
      <AwningDivider />
    </header>
  );
}
