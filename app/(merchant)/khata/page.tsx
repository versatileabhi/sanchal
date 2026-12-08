import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { KhataWorkspace } from "@/components/khata/khata-workspace";
import { MerchantHeader } from "@/components/layout/merchant-header";
import { Alert } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { getCustomerKhata, listStoreCustomers } from "@/features/khata/service";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function KhataContent() {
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
    <>
      <MerchantHeader
        storeId={store.id}
        storeName={store.name}
        role={role}
        language={language}
        activeRoute="khata"
      />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <KhataWorkspace
          storeId={store.id}
          language={language}
          initialCustomers={customers}
          initialSelectedKhata={initialSelectedKhata}
        />
      </main>
    </>
  );
}

export default function KhataPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-6xl p-6 text-sm text-ink-muted">
            Loading customer Khata...
          </div>
        }
      >
        <KhataContent />
      </Suspense>
    </div>
  );
}
