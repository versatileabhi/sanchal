import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { QuickSaleWorkspace } from "@/components/counter-sales/quick-sale-workspace";
import { MerchantShell } from "@/components/layout/merchant-shell";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { listStoreCatalog } from "@/features/catalog/service";
import { listCounterSales } from "@/features/counter-sales/service";
import { listStoreClearanceOffers } from "@/features/health/expiry-rescue";
import { listStoreCustomers } from "@/features/khata/service";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";
import { isServerDemoRequested } from "@/lib/demo/server-mode";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function QuickSaleContent({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const fallbackLang = await getRequestLanguage();
  const demoRequested = await isServerDemoRequested(searchParams);

  if (demoRequested) {
    const demo = createJudgeDemoSnapshot();
    return (
      <MerchantShell
        storeId={demo.storeId}
        storeName={demo.storeName}
        storeSlug={demo.storeSlug}
        role="OWNER"
        language={fallbackLang}
        activeRoute="quick-sale"
      >
        <QuickSaleWorkspace
          storeId={demo.storeId}
          storeName={demo.storeName}
          upiVpa={demo.upiVpa}
          language={fallbackLang}
          initialProducts={demo.products}
          initialSales={demo.sales}
          initialCustomers={demo.customers}
          initialClearanceOffers={demo.clearanceOffers}
          isDemoMode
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
    redirect("/login?next=/quick-sale");
  }

  if (!context.activeStore) {
    redirect("/onboarding");
  }

  const language = await getRequestLanguage(
    context.profile?.preferred_language,
  );
  const { store, role } = context.activeStore;

  const [{ products }, sales, customers, clearanceOffers] = await Promise.all([
    listStoreCatalog(supabase, store.id),
    listCounterSales(supabase, store.id, { limit: 40 }),
    listStoreCustomers(supabase, store.id),
    listStoreClearanceOffers(supabase, store.id),
  ]);

  return (
    <MerchantShell
      storeId={store.id}
      storeName={store.name}
      storeSlug={store.slug}
      role={role}
      language={language}
      activeRoute="quick-sale"
    >
      <QuickSaleWorkspace
        storeId={store.id}
        storeName={store.name}
        upiVpa={store.upi_vpa ?? undefined}
        language={language}
        initialProducts={products}
        initialSales={sales}
        initialCustomers={customers}
        initialClearanceOffers={clearanceOffers}
      />
    </MerchantShell>
  );
}

export default function QuickSalePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading Quick Sale...
          </div>
        }
      >
        <QuickSaleContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
