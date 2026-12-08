import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { MerchantHeader } from "@/components/layout/merchant-header";
import { StoreShareCard } from "@/components/storefront/store-share-card";
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { getTodayRecordedSalesSummary } from "@/features/counter-sales/service";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils/currency";

async function DashboardContent() {
  await connection();
  const fallbackLang = await getRequestLanguage();

  if (!hasSupabasePublicConfig()) {
    const dict = getDictionary(fallbackLang);
    return (
      <div className="mx-auto w-full max-w-5xl p-6">
        <Alert variant="warning" title={dict.auth.configMissingTitle}>
          {dict.auth.configMissingBody}
        </Alert>
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const context = await getCurrentMerchantContext(supabase);

  if (!context) {
    redirect("/login?next=/dashboard");
  }

  if (!context.activeStore) {
    redirect("/onboarding");
  }

  const language = await getRequestLanguage(
    context.profile?.preferred_language,
  );
  const dict = getDictionary(language);
  const { store, role } = context.activeStore;

  const salesSummary = await getTodayRecordedSalesSummary(supabase, store.id);
  const lastUpdatedText = new Date(salesSummary.lastUpdatedIso).toLocaleString(
    "en-IN",
    { timeZone: "Asia/Kolkata" },
  );
  const appBaseUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";
  const canEditSettings = role === "OWNER" || role === "MANAGER";

  return (
    <>
      <MerchantHeader
        storeId={store.id}
        storeName={store.name}
        role={role}
        language={language}
        activeRoute="dashboard"
      />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-strong bg-surface px-5 py-4 shadow-xs">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-xl font-bold text-foreground">
              {store.name}
            </h1>
            <p className="text-sm text-ink-secondary">
              {dict.dashboard.sliceNoteBody}
            </p>
          </div>
          <Link
            href="/quick-sale"
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-saffron px-5 py-3 text-base font-semibold text-white shadow-xs hover:bg-saffron-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
          >
            {dict.dashboard.quickSaleCta}
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>{dict.dashboard.recordedSalesLabel}</CardTitle>
                <Badge variant="saffron">
                  {salesSummary.saleCount} sales
                </Badge>
              </div>
              <CardDescription>
                {dict.dashboard.recordedSalesWindowLabel}:{" "}
                {salesSummary.dateWindowLabel}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="tabular-inr font-[family-name:var(--font-display)] text-3xl font-bold text-foreground">
                {formatINR(salesSummary.totalAmount)}
              </div>
              {salesSummary.upiAwaitingVerificationCount > 0 ? (
                <p className="text-xs font-medium text-amber-status">
                  {salesSummary.upiAwaitingVerificationCount} UPI sale(s)
                  recorded as INITIATED or MERCHANT_MARKED_RECEIVED (not
                  provider-verified).
                </p>
              ) : null}
              <p className="text-xs text-ink-secondary">
                {dict.dashboard.dataCoverageNote}
              </p>
            </CardContent>
            <CardFooter className="text-xs text-ink-muted">
              <span>
                {dict.dashboard.lastUpdatedLabel}: {lastUpdatedText}
              </span>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{store.name}</CardTitle>
              <CardDescription>/{store.slug}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-ink-secondary">
              <p>
                {dict.onboarding.ownerNameLabel}:{" "}
                <strong className="text-foreground">
                  {context.profile?.display_name ?? context.user.email}
                </strong>
              </p>
              <p>
                Currency:{" "}
                <strong className="text-foreground">{store.currency}</strong> ·
                Timezone:{" "}
                <strong className="text-foreground">{store.timezone}</strong>
              </p>
              <p className="text-xs text-ink-muted pt-1">
                {dict.languageRuleNote}
              </p>
            </CardContent>
            <CardFooter className="gap-2">
              <Link
                href="/purchases"
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-forest px-4 py-2 text-sm font-semibold text-white hover:bg-forest-hover"
              >
                {dict.purchases.firstBillTitle}
              </Link>
              <Link
                href="/inventory"
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-foreground hover:bg-sandstone"
              >
                {dict.nav.inventory}
              </Link>
            </CardFooter>
          </Card>
        </div>

        <StoreShareCard
          storeId={store.id}
          slug={store.slug}
          initialIsPublic={store.is_public}
          appBaseUrl={appBaseUrl}
          canEditSettings={canEditSettings}
        />
      </main>
    </>
  );
}

export default function DashboardPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading merchant workspace...
          </div>
        }
      >
        <DashboardContent />
      </Suspense>
    </div>
  );
}
