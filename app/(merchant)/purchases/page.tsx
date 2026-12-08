import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { MerchantHeader } from "@/components/layout/merchant-header";
import { PurchasesWorkspace } from "@/components/purchases/purchases-workspace";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { listStoreCatalog } from "@/features/catalog/service";
import {
  getInvoiceDetail,
  listStoreInvoices,
} from "@/features/purchases/service";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function PurchasesContent() {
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
    redirect("/login?next=/purchases");
  }

  if (!context.activeStore) {
    redirect("/onboarding");
  }

  const language = await getRequestLanguage(
    context.profile?.preferred_language,
  );
  const { store, role } = context.activeStore;

  const [invoices, { products }] = await Promise.all([
    listStoreInvoices(supabase, store.id),
    listStoreCatalog(supabase, store.id),
  ]);

  const initialSelectedInvoice = invoices[0]
    ? await getInvoiceDetail(supabase, store.id, invoices[0].id).catch(
        () => null,
      )
    : null;

  const isFirstInvoiceStore = products.length === 0 && invoices.length === 0;

  return (
    <>
      <MerchantHeader
        storeId={store.id}
        storeName={store.name}
        role={role}
        language={language}
        activeRoute="purchases"
      />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PurchasesWorkspace
          storeId={store.id}
          language={language}
          isFirstInvoiceStore={isFirstInvoiceStore}
          initialInvoices={invoices}
          initialProducts={products}
          initialSelectedInvoice={initialSelectedInvoice}
        />
      </main>
    </>
  );
}

export default function PurchasesPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading purchases &amp; OCR workspace...
          </div>
        }
      >
        <PurchasesContent />
      </Suspense>
    </div>
  );
}
