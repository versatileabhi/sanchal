import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  AwningDivider,
  Badge,
  BrandLogo,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  LanguageSwitcher,
  Logo,
  ThemeToggle,
} from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

async function HomeContent() {
  await connection();
  const supabaseConfigured = hasSupabasePublicConfig();
  let activeStoreName: string | null = null;
  let profileLanguage: string | null = null;
  let isSignedIn = false;

  if (supabaseConfigured) {
    try {
      const supabase = await createSupabaseServerClient();
      const context = await getCurrentMerchantContext(supabase);
      if (context) {
        isSignedIn = true;
        profileLanguage = context.profile?.preferred_language ?? null;
        activeStoreName = context.activeStore?.store.name ?? null;
      }
    } catch {
      // Keep public entry resilient if session lookup fails cleanly
    }
  }

  const language = await getRequestLanguage(profileLanguage);
  const dict = getDictionary(language);

  return (
    <div lang={language} className="contents">
      <header className="border-b border-border-warm bg-surface">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="inline-flex items-center gap-3">
            <Logo size={42} className="h-10 w-10 shrink-0 object-contain" />
            <BrandLogo
              variant="full"
              showTagline
              tagline={dict.brandTagline}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="saffron">{dict.home.badge}</Badge>
            <ThemeToggle />
            <LanguageSwitcher
              value={language}
              persistToProfile={isSignedIn}
              label={dict.languageLabel}
            />
          </div>
        </div>
        <AwningDivider />
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <section className="rounded-none border border-border-warm bg-surface p-6 sm:p-8 shadow-[var(--card-shadow)] animate-gf-enter">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-2.5">
              <p className="inline-flex items-center gap-2 text-xs font-semibold text-forest">
                <span className="h-1.5 w-1.5 rounded-none bg-forest animate-gf-pulse" />
                {dict.brandTagline}
              </p>
              <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                {dict.campaignLine}
              </h1>
              <p className="text-sm leading-relaxed text-ink-secondary">
                {dict.home.statusBody}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/quick-sale?demo=1"
                className="inline-flex min-h-11 items-center justify-center rounded-none bg-forest px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all duration-150 hover:bg-forest-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
              >
                Launch Judge Demo Counter →
              </Link>
              {!isSignedIn ? (
                <Link
                  href="/login"
                  className="inline-flex min-h-11 items-center justify-center rounded-none bg-saffron px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all duration-150 hover:bg-saffron-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                >
                  {dict.home.openLoginCta}
                </Link>
              ) : activeStoreName ? (
                <Link
                  href="/dashboard"
                  className="inline-flex min-h-11 items-center justify-center rounded-none bg-saffron px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all duration-150 hover:bg-saffron-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                >
                  {dict.home.openDashboardCta}
                </Link>
              ) : (
                <Link
                  href="/onboarding"
                  className="inline-flex min-h-11 items-center justify-center rounded-none bg-saffron px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all duration-150 hover:bg-saffron-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                >
                  {dict.home.openOnboardingCta}
                </Link>
              )}
            </div>
          </div>

          {activeStoreName ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-none border border-forest/20 bg-forest-soft/70 px-4 py-2.5 text-sm">
              <span className="text-forest font-medium">
                {dict.dashboard.activeStoreLabel}
              </span>
              <span className="font-[family-name:var(--font-display)] font-semibold text-foreground">
                {activeStoreName}
              </span>
            </div>
          ) : null}
        </section>

        <div className="grid gap-5 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{dict.dashboard.recordedSalesLabel}</CardTitle>
              <CardDescription>{dict.languageRuleNote}</CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-border-warm/70 text-sm">
              <div className="flex items-baseline justify-between gap-3 py-3 first:pt-0">
                <span className="text-ink-secondary">
                  {dict.dashboard.recordedSalesLabel}
                </span>
                <span className="tabular-inr font-[family-name:var(--font-display)] text-lg font-bold text-foreground">
                  {formatINR(0)}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3 py-3 last:pb-0">
                <span className="text-ink-secondary">
                  {dict.inventory.availableLabel}
                </span>
                <span className="tabular-inr font-semibold text-forest">
                  {formatBaseQuantity(0, "packet")}
                </span>
              </div>
            </CardContent>
            <CardFooter className="text-xs text-ink-muted">
              <span>{dict.home.statusTitle}</span>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Daily Counter Loop</CardTitle>
              <CardDescription>
                Purchase bills, walk-in Quick Sale, Khata &amp; Galla Saathi
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-border-warm/70 text-sm text-ink-secondary">
              <div className="py-2.5 first:pt-0">
                <span className="font-semibold text-foreground">
                  1. Wholesale Bill → Batches:
                </span>{" "}
                Upload a single-page supplier bill, verify pack conversions, and
                post stock into tracked batches.
              </div>
              <div className="py-2.5">
                <span className="font-semibold text-foreground">
                  2. Quick Sale &amp; Khata:
                </span>{" "}
                Record counter sales in seconds with automatic FEFO deduction
                and customer credit tracking.
              </div>
              <div className="py-2.5 last:pb-0">
                <span className="font-semibold text-foreground">
                  3. Store Health &amp; Galla Saathi:
                </span>{" "}
                Check stock readiness, expiry exposure, and ask read-only
                questions in Marathi, Hindi, or English.
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-5xl p-6 text-sm text-ink-muted">
            Loading GallaFlow workspace...
          </div>
        }
      >
        <HomeContent />
      </Suspense>
    </div>
  );
}
