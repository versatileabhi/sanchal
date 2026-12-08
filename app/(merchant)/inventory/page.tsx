import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InventoryWorkspace } from "@/components/inventory/inventory-workspace";
import { MerchantHeader } from "@/components/layout/merchant-header";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { listStoreCatalog } from "@/features/catalog/service";
import { getStoreStockLedger } from "@/features/inventory/service";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function InventoryContent() {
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
    redirect("/login?next=/inventory");
  }

  if (!context.activeStore) {
    redirect("/onboarding");
  }

  const language = await getRequestLanguage(
    context.profile?.preferred_language,
  );
  const { store, role } = context.activeStore;

  const [{ products, categories }, ledger] = await Promise.all([
    listStoreCatalog(supabase, store.id),
    getStoreStockLedger(supabase, store.id),
  ]);

  const canManageCatalog = role === "OWNER" || role === "MANAGER";

  return (
    <>
      <MerchantHeader
        storeId={store.id}
        storeName={store.name}
        role={role}
        language={language}
        activeRoute="inventory"
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <InventoryWorkspace
          storeId={store.id}
          language={language}
          initialProducts={products}
          initialCategories={categories}
          initialLedger={ledger}
          canManageCatalog={canManageCatalog}
        />
      </main>
    </>
  );
}

export default function InventoryPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading inventory workspace...
          </div>
        }
      >
        <InventoryContent />
      </Suspense>
    </div>
  );
}
