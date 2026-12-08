import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PublicCatalogue } from "@/components/storefront/public-catalogue";
import { Alert } from "@/components/ui";
import {
  getPublicStoreBySlug,
  getPublicStoreProducts,
} from "@/features/storefront/service";
import { hasSupabasePublicConfig } from "@/lib/supabase/config";
import { createSupabasePublicAnonClient } from "@/lib/supabase/public";

async function PublicStoreContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await paramsPromise;

  if (!hasSupabasePublicConfig()) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <Alert variant="warning" title="Storefront unavailable">
          Supabase environment variables are not configured.
        </Alert>
      </div>
    );
  }

  const supabase = createSupabasePublicAnonClient();
  const store = await getPublicStoreBySlug(supabase, slug);

  if (!store) {
    notFound();
  }

  const products = await getPublicStoreProducts(supabase, slug);

  return <PublicCatalogue store={store} products={products} />;
}

export default function PublicStorePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl p-6 text-sm text-ink-muted">
          Loading store catalogue...
        </div>
      }
    >
      <PublicStoreContent paramsPromise={params} />
    </Suspense>
  );
}
