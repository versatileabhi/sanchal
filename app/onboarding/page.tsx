import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SignOutButton } from "@/components/merchant/sign-out-button";
import { OnboardingForm } from "@/components/stores/onboarding-form";
import { Alert, AwningDivider, BrandLogo, ThemeToggle } from "@/components/ui";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getRequestLanguage } from "@/lib/i18n/server";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function OnboardingContent() {
  await connection();
  const cookieLang = await getRequestLanguage();

  if (!hasSupabasePublicConfig()) {
    const dict = getDictionary(cookieLang);
    return (
      <Alert variant="warning" title={dict.auth.configMissingTitle}>
        {dict.auth.configMissingBody}
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const context = await getCurrentMerchantContext(supabase);

  if (!context) {
    redirect("/login?next=/onboarding");
  }

  if (context.activeStore) {
    redirect("/dashboard");
  }

  const initialLanguage = await getRequestLanguage(
    context.profile?.preferred_language,
  );
  const initialOwnerName =
    context.profile?.display_name ||
    context.user.email?.split("@")[0] ||
    "Merchant";

  return (
    <OnboardingForm
      initialLanguage={initialLanguage}
      initialOwnerName={initialOwnerName}
    />
  );
}

export default function OnboardingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border-warm bg-surface">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            href="/"
            className="rounded-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
          >
            <BrandLogo variant="full" showTagline />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <SignOutButton label="Sign Out" />
          </div>
        </div>
        <AwningDivider />
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <Suspense
          fallback={
            <div className="h-96 w-full max-w-xl rounded-none border border-border-warm bg-surface/80 p-6 text-sm text-ink-muted">
              Loading store onboarding...
            </div>
          }
        >
          <OnboardingContent />
        </Suspense>
      </main>
    </div>
  );
}
