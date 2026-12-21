import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { MerchantShell } from "@/components/layout/merchant-shell";
import { PurchasesWorkspace } from "@/components/purchases/purchases-workspace";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { listStoreCatalog } from "@/features/catalog/service";
import {
  getInvoiceDetail,
  listStoreInvoices,
} from "@/features/purchases/service";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";
import { isServerDemoRequested } from "@/lib/demo/server-mode";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function PurchasesContent({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const fallbackLang = await getRequestLanguage();
  const demoRequested = await isServerDemoRequested(searchParams);

  if (demoRequested) {
    const demo = createJudgeDemoSnapshot();
    const firstInvoice = demo.invoices[0];
    return (
      <MerchantShell
        storeId={demo.storeId}
        storeName={demo.storeName}
        storeSlug={demo.storeSlug}
        role="OWNER"
        language={fallbackLang}
        activeRoute="purchases"
      >
        <PurchasesWorkspace
          storeId={demo.storeId}
          language={fallbackLang}
          isFirstInvoiceStore={false}
          initialInvoices={demo.invoices}
          initialProducts={demo.products}
          initialSelectedInvoice={
            firstInvoice ? demo.invoiceDetails[firstInvoice.id] ?? null : null
          }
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
    <MerchantShell
      storeId={store.id}
      storeName={store.name}
      storeSlug={store.slug}
      role={role}
      language={language}
      activeRoute="purchases"
    >
      <PurchasesWorkspace
        storeId={store.id}
        language={language}
        isFirstInvoiceStore={isFirstInvoiceStore}
        initialInvoices={invoices}
        initialProducts={products}
        initialSelectedInvoice={initialSelectedInvoice}
      />
    </MerchantShell>
  );
}

export default function PurchasesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading purchases &amp; OCR workspace...
          </div>
        }
      >
        <PurchasesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
