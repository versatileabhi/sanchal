import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InsightsWorkspace } from "@/components/health/insights-workspace";
import { MerchantShell } from "@/components/layout/merchant-shell";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { listStoreCatalog } from "@/features/catalog/service";
import { listCounterSales } from "@/features/counter-sales/service";
import { listStoreClearanceOffers } from "@/features/health/expiry-rescue";
import {
  calculateStoreHealthScore,
  getStoreHealthReport,
} from "@/features/health/service";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";
import { isServerDemoRequested } from "@/lib/demo/server-mode";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function InsightsContent({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const fallbackLang = await getRequestLanguage();
  const demoRequested = await isServerDemoRequested(searchParams);

  if (demoRequested) {
    const demo = createJudgeDemoSnapshot();
    const initialReport = calculateStoreHealthScore(demo.products, {
      expiryWindowDays: 14,
    });
    return (
      <MerchantShell
        storeId={demo.storeId}
        storeName={demo.storeName}
        storeSlug={demo.storeSlug}
        role="OWNER"
        language={fallbackLang}
        activeRoute="insights"
      >
        <InsightsWorkspace
          storeId={demo.storeId}
          storeName={demo.storeName}
          language={fallbackLang}
          initialReport={initialReport}
          initialProducts={demo.products}
          initialSales={demo.sales}
          initialClearanceOffers={demo.clearanceOffers}
          canApproveOffers
        />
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
    redirect("/login?next=/insights");
  }

  if (!context.activeStore) {
    redirect("/onboarding");
  }

  const language = await getRequestLanguage(
    context.profile?.preferred_language,
  );
  const { store, role } = context.activeStore;

  const [initialReport, { products }, sales, clearanceOffers] = await Promise.all([
    getStoreHealthReport(supabase, store.id, { expiryWindowDays: 14 }),
    listStoreCatalog(supabase, store.id),
    listCounterSales(supabase, store.id, { limit: 60 }),
    listStoreClearanceOffers(supabase, store.id),
  ]);
  const canApproveOffers = role === "OWNER" || role === "MANAGER";

  return (
    <MerchantShell
      storeId={store.id}
      storeName={store.name}
      storeSlug={store.slug}
      role={role}
      language={language}
      activeRoute="insights"
    >
      <InsightsWorkspace
        storeId={store.id}
        storeName={store.name}
        language={language}
        initialReport={initialReport}
        initialProducts={products}
        initialSales={sales}
        initialClearanceOffers={clearanceOffers}
        canApproveOffers={canApproveOffers}
      />
    </MerchantShell>
  );
}

export default function InsightsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading insights &amp; Galla Saathi...
          </div>
        }
      >
        <InsightsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
