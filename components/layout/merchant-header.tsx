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
    <header className="border-b border-teal-900/[0.06] bg-white/95 backdrop-blur-md dark:border-white/[0.08] dark:bg-surface">
      <div>
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-1.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832]"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[#C2E0D7] bg-[#E6F2EE]/70">
                <Logo size={28} className="h-7 w-7 shrink-0 object-contain" />
              </span>
              <span className="hidden sm:inline-flex">
                <BrandLogo variant="compact" />
              </span>
            </Link>
            <div className="hidden h-5 w-px bg-teal-900/10 sm:block" />
            <div className="flex items-center gap-2 min-w-0">
              <UserAvatar name={storeName} size="sm" />
              <span className="truncate font-[family-name:var(--font-display)] text-sm font-bold text-[#07211D] sm:text-base dark:text-foreground">
                {storeName}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {storeId ? (
              <div className="hidden sm:block">
                <SaathiDrawer
                  storeId={storeId}
                  language={language}
                  mode="drawer"
                />
              </div>
            ) : null}
            <Badge variant="forest" className="hidden md:inline-flex">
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
