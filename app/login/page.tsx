import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { AwningDivider, BrandLogo, ThemeToggle } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function LoginContent({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{ next?: string }>;
}) {
  await connection();
  const supabaseConfigured = hasSupabasePublicConfig();
  const initialLanguage = await getRequestLanguage();
  const params = await searchParamsPromise;

  if (supabaseConfigured) {
    const supabase = await createSupabaseServerClient();
    const context = await getCurrentMerchantContext(supabase);
    if (context) {
      redirect(context.activeStore ? "/dashboard" : "/onboarding");
    }
  }

  return (
    <LoginForm
      initialLanguage={initialLanguage}
      supabaseConfigured={supabaseConfigured}
      nextPath={params.next}
    />
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border-warm bg-surface">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/" className="rounded-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron">
            <BrandLogo variant="full" showTagline />
          </Link>
          <ThemeToggle />
        </div>
        <AwningDivider />
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <Suspense
          fallback={
            <div className="h-96 w-full max-w-md rounded-none border border-border-warm bg-surface/80 p-6 text-sm text-ink-muted">
              Loading sign-in form...
            </div>
          }
        >
          <LoginContent searchParamsPromise={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
