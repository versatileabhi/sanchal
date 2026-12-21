import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { KhataWorkspace } from "@/components/khata/khata-workspace";
import { MerchantShell } from "@/components/layout/merchant-shell";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import {
  computeKhataSummary,
  getCustomerKhata,
  listStoreCustomers,
} from "@/features/khata/service";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";
import { isServerDemoRequested } from "@/lib/demo/server-mode";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function KhataContent({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const fallbackLang = await getRequestLanguage();
  const demoRequested = await isServerDemoRequested(searchParams);

  if (demoRequested) {
    const demo = createJudgeDemoSnapshot();
    const firstCustomer = demo.customers[0];
    const firstEntries = demo.khataEntries.filter(
      (e) => e.customer_id === firstCustomer.id,
    );
    return (
      <MerchantShell
        storeId={demo.storeId}
        storeName={demo.storeName}
        storeSlug={demo.storeSlug}
        role="OWNER"
        language={fallbackLang}
        activeRoute="khata"
      >
        <KhataWorkspace
          storeId={demo.storeId}
          language={fallbackLang}
          initialCustomers={demo.customers}
          initialSelectedKhata={{
            customer: firstCustomer,
            ...computeKhataSummary(firstEntries),
            entries: firstEntries,
          }}
          isDemoMode
          upiVpa={demo.upiVpa}
          storeName={demo.storeName}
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
    redirect("/login?next=/khata");
  }

  if (!context.activeStore) {
    redirect("/onboarding");
  }

  const language = await getRequestLanguage(
    context.profile?.preferred_language,
  );
  const { store, role } = context.activeStore;

  const customers = await listStoreCustomers(supabase, store.id);
  const initialSelectedKhata = customers[0]
    ? await getCustomerKhata(supabase, store.id, customers[0].id).catch(
        () => null,
      )
    : null;

  return (
    <MerchantShell
      storeId={store.id}
      storeName={store.name}
      storeSlug={store.slug}
      role={role}
      language={language}
      activeRoute="khata"
    >
      <KhataWorkspace
        storeId={store.id}
        language={language}
        initialCustomers={customers}
        initialSelectedKhata={initialSelectedKhata}
        upiVpa={store.upi_vpa ?? undefined}
        storeName={store.name}
      />
    </MerchantShell>
  );
}

export default function KhataPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading customer Khata...
          </div>
        }
      >
        <KhataContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
