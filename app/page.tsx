import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  Alert,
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
    <>
      <header className="border-b border-border-warm bg-surface">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <BrandLogo
            variant="full"
            showTagline
            tagline={dict.brandTagline}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="saffron">{dict.home.badge}</Badge>
            <LanguageSwitcher
              value={language}
              persistToProfile={isSignedIn}
              label={dict.languageLabel}
            />
          </div>
        </div>
        <AwningDivider />
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <Alert variant="info" title={dict.home.statusTitle}>
          {dict.home.statusBody}
        </Alert>

        <div className="grid gap-5 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{dict.campaignLine}</CardTitle>
              <CardDescription>{dict.languageRuleNote}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-warm px-3 py-2.5">
                <span className="text-ink-secondary">
                  {dict.dashboard.recordedSalesLabel}
                </span>
                <span className="tabular-inr font-semibold text-foreground">
                  {formatINR(0)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-warm px-3 py-2.5">
                <span className="text-ink-secondary">Default manual batch</span>
                <span className="tabular-inr font-semibold text-forest">
                  {formatBaseQuantity(0, "packet")}
                </span>
              </div>
              {activeStoreName ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-forest/25 bg-forest-soft px-3 py-2.5">
                  <span className="text-forest">
                    {dict.dashboard.activeStoreLabel}
                  </span>
                  <span className="font-semibold text-foreground">
                    {activeStoreName}
                  </span>
                </div>
              ) : null}
            </CardContent>
            <CardFooter className="gap-2">
              {!isSignedIn ? (
                <Link
                  href="/login"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-saffron px-4 py-2.5 text-sm font-semibold text-white hover:bg-saffron-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                >
                  {dict.home.openLoginCta}
                </Link>
              ) : activeStoreName ? (
                <Link
                  href="/dashboard"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-saffron px-4 py-2.5 text-sm font-semibold text-white hover:bg-saffron-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                >
                  {dict.home.openDashboardCta}
                </Link>
              ) : (
                <Link
                  href="/onboarding"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-saffron px-4 py-2.5 text-sm font-semibold text-white hover:bg-saffron-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                >
                  {dict.home.openOnboardingCta}
                </Link>
              )}
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tenancy &amp; RLS Guardrails</CardTitle>
              <CardDescription>
                User-scoped @supabase/ssr session path
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-sm text-ink-secondary">
              <p>
                • Merchant CRUD and <code>/api/me</code> run through a
                user-scoped Supabase client with Row-Level Security enabled.
              </p>
              <p>
                • Store creation calls <code>create_store_with_owner</code> to
                create the store and <code>ACTIVE</code> <code>OWNER</code>{" "}
                membership atomically.
              </p>
              <p>
                • Sample product names such as <code>Amul Taaza 500 ml</code>{" "}
                remain untranslated across Marathi, Hindi, and English switches.
              </p>
            </CardContent>
          </Card>
        </div>
      </main>
    </>
  );
}

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-5xl p-6 text-sm text-ink-muted">
            Loading Sanchal workspace...
          </div>
        }
      >
        <HomeContent />
      </Suspense>
    </div>
  );
}
