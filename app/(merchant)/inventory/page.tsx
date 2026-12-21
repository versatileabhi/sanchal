import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InventoryWorkspace } from "@/components/inventory/inventory-workspace";
import { MerchantShell } from "@/components/layout/merchant-shell";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { listStoreCatalog } from "@/features/catalog/service";
import { getStoreStockLedger } from "@/features/inventory/service";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";
import { isServerDemoRequested } from "@/lib/demo/server-mode";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function InventoryContent({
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
        activeRoute="inventory"
      >
        <InventoryWorkspace
          storeId={demo.storeId}
          language={fallbackLang}
          initialProducts={demo.products}
          initialCategories={demo.categories}
          initialLedger={demo.ledger}
          canManageCatalog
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
    <MerchantShell
      storeId={store.id}
      storeName={store.name}
      storeSlug={store.slug}
      role={role}
      language={language}
      activeRoute="inventory"
    >
      <InventoryWorkspace
        storeId={store.id}
        language={language}
        initialProducts={products}
        initialCategories={categories}
        initialLedger={ledger}
        canManageCatalog={canManageCatalog}
      />
    </MerchantShell>
  );
}

export default function InventoryPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading inventory workspace...
          </div>
        }
      >
        <InventoryContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
