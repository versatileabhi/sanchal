import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DashboardLazyPanels } from "@/components/dashboard/dashboard-lazy-panels";
import { DashboardVoiceHero } from "@/components/dashboard/dashboard-voice-hero";
import { GallaOverviewStrip } from "@/components/dashboard/galla-overview-strip";
import { QuickAccessGrid } from "@/components/dashboard/quick-access-grid";
import { MerchantShell } from "@/components/layout/merchant-shell";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { listStoreCatalog } from "@/features/catalog/service";
import {
  getTodayRecordedSalesSummary,
  listCounterSales,
} from "@/features/counter-sales/service";
import { listStoreClearanceOffers } from "@/features/health/expiry-rescue";
import { computeKhataSummary, listStoreCustomers } from "@/features/khata/service";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";
import { isServerDemoRequested } from "@/lib/demo/server-mode";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
    const totalSales = demo.sales.reduce((acc, s) => acc + s.grand_total, 0);
    const totalKhataDue = demo.customers.reduce((acc, c) => {
      const entries = demo.khataEntries.filter((e) => e.customer_id === c.id);
      return acc + computeKhataSummary(entries).derivedBalance;
    }, 0);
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
        <div className="flex flex-col gap-3.5 sm:gap-5">
          <DashboardVoiceHero
            storeId={demo.storeId}
            language={fallbackLang}
            initialProducts={demo.products}
            initialCustomers={demo.customers}
          />

          <GallaOverviewStrip
            storeId={demo.storeId}
            initialSalesTotal={totalSales}
            initialBillCount={demo.sales.length}
            initialKhataDue={totalKhataDue}
            initialSales={demo.sales}
            initialCustomers={demo.customers}
            initialKhataEntries={demo.khataEntries}
          />

          <QuickAccessGrid
            storeId={demo.storeId}
            language={fallbackLang}
            products={demo.products}
            customers={demo.customers}
          />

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
    { products },
    clearanceOffers,
    customers,
  ] = await Promise.all([
    getTodayRecordedSalesSummary(supabase, store.id),
    listCounterSales(supabase, store.id, { limit: 40 }),
    listStoreCatalog(supabase, store.id),
    listStoreClearanceOffers(supabase, store.id),
    listStoreCustomers(supabase, store.id),
  ]);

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
      <div className="flex flex-col gap-3.5 sm:gap-5">
        <DashboardVoiceHero
          storeId={store.id}
          language={language}
          initialProducts={products}
          initialCustomers={customers}
        />

        <GallaOverviewStrip
          storeId={store.id}
          initialSalesTotal={salesSummary.totalAmount}
          initialBillCount={salesSummary.saleCount}
          initialKhataDue={0}
          initialSales={recentSales}
          initialCustomers={customers}
        />

        <QuickAccessGrid
          storeId={store.id}
          language={language}
          products={products}
          customers={customers}
        />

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
