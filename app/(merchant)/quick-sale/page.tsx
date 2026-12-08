import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { QuickSaleWorkspace } from "@/components/counter-sales/quick-sale-workspace";
import { MerchantHeader } from "@/components/layout/merchant-header";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { listStoreCatalog } from "@/features/catalog/service";
import { listCounterSales } from "@/features/counter-sales/service";
import { listStoreCustomers } from "@/features/khata/service";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function QuickSaleContent() {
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
    redirect("/login?next=/quick-sale");
  }

  if (!context.activeStore) {
    redirect("/onboarding");
  }

  const language = await getRequestLanguage(
    context.profile?.preferred_language,
  );
  const { store, role } = context.activeStore;

  const [{ products }, sales, customers] = await Promise.all([
    listStoreCatalog(supabase, store.id),
    listCounterSales(supabase, store.id, { limit: 20 }),
    listStoreCustomers(supabase, store.id),
  ]);

  return (
    <>
      <MerchantHeader
        storeId={store.id}
        storeName={store.name}
        role={role}
        language={language}
        activeRoute="quick-sale"
      />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <QuickSaleWorkspace
          storeId={store.id}
          language={language}
          initialProducts={products}
          initialSales={sales}
          initialCustomers={customers}
        />
      </main>
    </>
  );
}

export default function QuickSalePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading Quick Sale...
          </div>
        }
      >
        <QuickSaleContent />
      </Suspense>
    </div>
  );
}
