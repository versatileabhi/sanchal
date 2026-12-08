import Link from "next/link";
import { SaathiDrawer } from "@/components/copilot/saathi-drawer";
import { SignOutButton } from "@/components/merchant/sign-out-button";
import {
  AwningDivider,
  Badge,
  BrandLogo,
  LanguageSwitcher,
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
    <header className="border-b border-border-warm bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
          >
            <BrandLogo variant="compact" />
          </Link>
          <div className="hidden h-6 w-px bg-border-warm sm:block" />
          <div className="flex flex-col">
            <span className="text-[11px] font-medium text-ink-muted">
              {dict.dashboard.activeStoreLabel}
            </span>
            {/* Store name remains untranslated per Blueprint Section 14.3 */}
            <span className="font-[family-name:var(--font-display)] text-base font-semibold text-foreground">
              {storeName}
            </span>
          </div>
          <nav className="flex flex-wrap items-center gap-1.5 pl-1 text-sm font-semibold">
            {navLinks.map((item) => {
              const isActive = item.key === activeRoute;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  className={cn(
                    "min-h-10 inline-flex items-center rounded-lg px-3 py-1.5 transition-colors",
                    isActive
                      ? "bg-saffron-soft text-saffron-hover"
                      : "text-ink-secondary hover:bg-sandstone hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
      <AwningDivider />
    </header>
  );
}
