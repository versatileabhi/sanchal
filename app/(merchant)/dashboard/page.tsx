import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DashboardLazyPanels } from "@/components/dashboard/dashboard-lazy-panels";
import { DashboardVoiceHero } from "@/components/dashboard/dashboard-voice-hero";
import { MerchantShell } from "@/components/layout/merchant-shell";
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
import { listStoreCatalog } from "@/features/catalog/service";
import {
  getTodayRecordedSalesSummary,
  listCounterSales,
} from "@/features/counter-sales/service";
import { listStoreClearanceOffers } from "@/features/health/expiry-rescue";
import {
  calculateStoreHealthScore,
  getStoreHealthReport,
} from "@/features/health/service";
import { listStoreCustomers } from "@/features/khata/service";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";
import { isServerDemoRequested } from "@/lib/demo/server-mode";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils/currency";

async function DashboardContent({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const fallbackLang = await getRequestLanguage();
  const demoRequested = await isServerDemoRequested(searchParams);

  if (demoRequested) {
    const demo = createJudgeDemoSnapshot();
    const dict = getDictionary(fallbackLang);
    const healthReport = calculateStoreHealthScore(demo.products, {
      expiryWindowDays: 14,
    });
    const totalSales = demo.sales.reduce((acc, s) => acc + s.grand_total, 0);
    const appBaseUrl =
      process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";

    return (
      <MerchantShell
        storeId={demo.storeId}
        storeName={demo.storeName}
        storeSlug={demo.storeSlug}
        role="OWNER"
        language={fallbackLang}
        activeRoute="dashboard"
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-black/[0.05] bg-surface px-6 py-5 shadow-[0_4px_24px_rgba(0,0,0,0.03)]">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-ink-muted tabular-inr">
                <span className="h-2 w-2 rounded-full bg-forest animate-gf-pulse" />
                <span>Judge Demo Preset · Offline-First Ready</span>
              </div>
              <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                {demo.storeName}
              </h1>
              <p className="text-sm text-ink-secondary">
                15 SKUs · 2 near-expiry FEFO batches · 3 Khata customers · 1 NEEDS_REVIEW bill
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/purchases?demo=1"
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-zinc-200/90 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50"
              >
                {dict.nav.purchases}
              </Link>
              <Link
                href="/quick-sale?demo=1"
                className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#181A20] px-6 py-3 text-sm sm:text-base font-semibold text-white shadow-sm transition-all duration-150 hover:bg-[#111827]"
              >
                {dict.dashboard.quickSaleCta}
              </Link>
            </div>
          </div>

          <DashboardVoiceHero
            storeId={demo.storeId}
            language={fallbackLang}
            initialProducts={demo.products}
            initialCustomers={demo.customers}
          />

          <div className="grid gap-4 md:grid-cols-12">
            <Card className="md:col-span-5 border-border-strong">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>{dict.dashboard.recordedSalesLabel}</CardTitle>
                  <Badge variant="forest" className="tabular-inr">
                    {demo.sales.length} sales
                  </Badge>
                </div>
                <CardDescription>Judge Demo local ledger</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="tabular-inr font-[family-name:var(--font-display)] text-4xl font-bold tracking-tight text-foreground">
                  {formatINR(totalSales)}
                </div>
                <p className="text-xs leading-relaxed text-ink-muted">
                  {dict.dashboard.dataCoverageNote}
                </p>
              </CardContent>
            </Card>

            <Card className="md:col-span-4">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>{dict.insights.overallTitle}</CardTitle>
                  <Badge
                    variant={
                      healthReport.status === "COMPLETE"
                        ? "forest"
                        : healthReport.status === "PROVISIONAL"
                          ? "amber"
                          : "neutral"
                    }
                  >
                    {healthReport.status}
                  </Badge>
                </div>
                <CardDescription className="tabular-inr">
                  {healthReport.stockReadiness.lowStockItems.length} low-stock ·{" "}
                  {healthReport.expiryExposure.nearExpiryBatches.length} near-expiry
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="tabular-inr font-[family-name:var(--font-display)] text-4xl font-bold tracking-tight text-foreground">
                  {healthReport.overallScore !== null
                    ? `${healthReport.overallScore}/100`
                    : "—"}
                </div>
                <Link
                  href="/insights?demo=1"
                  className="inline-flex text-xs font-semibold text-saffron-ink hover:underline"
                >
                  Open {dict.nav.insights} &amp; {dict.insights.saathiTitle} →
                </Link>
              </CardContent>
            </Card>

            <Card className="md:col-span-3">
              <CardHeader>
                <CardTitle>Demo Workspace</CardTitle>
                <CardDescription className="font-mono text-xs">
                  /{demo.storeSlug}
                </CardDescription>
              </CardHeader>
              <CardFooter className="gap-2">
                <Link
                  href="/khata?demo=1"
                  className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full border border-zinc-200/90 bg-white px-4 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
                >
                  {dict.nav.khata}
                </Link>
                <Link
                  href="/inventory?demo=1"
                  className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full border border-zinc-200/90 bg-white px-4 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
                >
                  {dict.nav.inventory}
                </Link>
              </CardFooter>
            </Card>
          </div>

          <DashboardLazyPanels
            sales={demo.sales}
            products={demo.products}
            clearanceOffers={demo.clearanceOffers}
            storeName={demo.storeName}
            language={fallbackLang}
            recordedSalesLabel={dict.dashboard.recordedSalesLabel}
            storeId={demo.storeId}
            slug={demo.storeSlug}
            initialIsPublic
            appBaseUrl={appBaseUrl}
            canEditSettings={false}
          />
        </div>
      </MerchantShell>
    );
  }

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

  const [
    salesSummary,
    recentSales,
    healthReport,
    { products },
    clearanceOffers,
    customers,
  ] = await Promise.all([
    getTodayRecordedSalesSummary(supabase, store.id),
    listCounterSales(supabase, store.id, { limit: 40 }),
    getStoreHealthReport(supabase, store.id, { expiryWindowDays: 14 }),
    listStoreCatalog(supabase, store.id),
    listStoreClearanceOffers(supabase, store.id),
    listStoreCustomers(supabase, store.id),
  ]);

  const lastUpdatedText = new Date(salesSummary.lastUpdatedIso).toLocaleString(
    "en-IN",
    { timeZone: "Asia/Kolkata" },
  );
  const appBaseUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";
  const canEditSettings = role === "OWNER" || role === "MANAGER";

  return (
    <MerchantShell
      storeId={store.id}
      storeName={store.name}
      storeSlug={store.slug}
      role={role}
      language={language}
      activeRoute="dashboard"
      initialTodaySummary={{
        totalAmount: salesSummary.totalAmount,
        billCount: salesSummary.saleCount,
      }}
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-black/[0.05] bg-surface px-6 py-5 shadow-[0_4px_24px_rgba(0,0,0,0.03)]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-ink-muted tabular-inr">
              <span className="h-2 w-2 rounded-full bg-forest animate-gf-pulse" />
              <span>
                {dict.dashboard.lastUpdatedLabel}: {lastUpdatedText}
              </span>
            </div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {store.name}
            </h1>
            <p className="text-sm text-ink-secondary">
              {dict.dashboard.sliceNoteBody}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/purchases"
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-zinc-200/90 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fresh"
            >
              {dict.nav.purchases}
            </Link>
            <Link
              href="/quick-sale"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#181A20] px-6 py-3 text-sm sm:text-base font-semibold text-white shadow-sm transition-all duration-150 hover:bg-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900"
            >
              {dict.dashboard.quickSaleCta}
            </Link>
          </div>
        </div>

        <DashboardVoiceHero
          storeId={store.id}
          language={language}
          initialProducts={products}
          initialCustomers={customers}
        />

        <div className="grid gap-4 md:grid-cols-12">
          <Card className="md:col-span-5 border-border-strong">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>{dict.dashboard.recordedSalesLabel}</CardTitle>
                <Badge variant="forest" className="tabular-inr">
                  {salesSummary.saleCount} sales
                </Badge>
              </div>
              <CardDescription className="tabular-inr">
                {dict.dashboard.recordedSalesWindowLabel}:{" "}
                {salesSummary.dateWindowLabel}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="tabular-inr font-[family-name:var(--font-display)] text-4xl font-bold tracking-tight text-foreground">
                {formatINR(salesSummary.totalAmount)}
              </div>
              {salesSummary.upiAwaitingVerificationCount > 0 ? (
                <p className="rounded-none border border-amber-status/30 bg-amber-soft px-3 py-2 text-xs font-medium text-amber-ink tabular-inr">
                  {salesSummary.upiAwaitingVerificationCount} UPI sale(s)
                  awaiting provider verification.
                </p>
              ) : null}
              <p className="text-xs leading-relaxed text-ink-muted">
                {dict.dashboard.dataCoverageNote}
              </p>
            </CardContent>
          </Card>

          <Card className="md:col-span-4">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>{dict.insights.overallTitle}</CardTitle>
                <Badge
                  variant={
                    healthReport.status === "COMPLETE"
                      ? "forest"
                      : healthReport.status === "PROVISIONAL"
                        ? "amber"
                        : "neutral"
                  }
                >
                  {healthReport.status}
                </Badge>
              </div>
              <CardDescription className="tabular-inr">
                {healthReport.stockReadiness.lowStockItems.length} low-stock ·{" "}
                {healthReport.expiryExposure.nearExpiryBatches.length} near-expiry
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="tabular-inr font-[family-name:var(--font-display)] text-4xl font-bold tracking-tight text-foreground">
                {healthReport.overallScore !== null
                  ? `${healthReport.overallScore}/100`
                  : "—"}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-none bg-sandstone">
                <div
                  className="h-full rounded-none bg-forest transition-all duration-300"
                  style={{
                    width: `${Math.max(0, Math.min(100, healthReport.overallScore ?? 0))}%`,
                  }}
                />
              </div>
              <Link
                href="/insights"
                className="inline-flex text-xs font-semibold text-saffron-ink hover:underline"
              >
                Open {dict.nav.insights} &amp; {dict.insights.saathiTitle} →
              </Link>
            </CardContent>
          </Card>

          <Card className="md:col-span-3">
            <CardHeader>
              <CardTitle>{dict.onboarding.title}</CardTitle>
              <CardDescription className="font-mono text-xs">
                /{store.slug}
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-border-warm text-xs">
              <div className="flex items-baseline justify-between gap-2 py-2 first:pt-0">
                <span className="text-ink-muted">
                  {dict.onboarding.ownerNameLabel}
                </span>
                <span className="font-semibold text-foreground truncate">
                  {context.profile?.display_name ?? context.user.email}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2 py-2">
                <span className="text-ink-muted">Currency</span>
                <span className="tabular-inr font-semibold text-foreground">
                  {store.currency} · IST
                </span>
              </div>
            </CardContent>
            <CardFooter className="gap-2">
              <Link
                href="/khata"
                className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full border border-zinc-200/90 bg-white px-4 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
              >
                {dict.nav.khata}
              </Link>
              <Link
                href="/inventory"
                className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full border border-zinc-200/90 bg-white px-4 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
              >
                {dict.nav.inventory}
              </Link>
            </CardFooter>
          </Card>
        </div>

        <DashboardLazyPanels
          sales={recentSales}
          products={products}
          clearanceOffers={clearanceOffers}
          storeName={store.name}
          language={language}
          recordedSalesLabel={dict.dashboard.recordedSalesLabel}
          storeId={store.id}
          slug={store.slug}
          initialIsPublic={store.is_public}
          appBaseUrl={appBaseUrl}
          canEditSettings={canEditSettings}
        />
      </div>
    </MerchantShell>
  );
}

export default function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading merchant workspace...
          </div>
        }
      >
        <DashboardContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
