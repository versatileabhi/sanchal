"use client";

import dynamic from "next/dynamic";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import type { BatchClearanceOfferRecord } from "@/features/health/expiry-rescue";
import type { SupportedLanguage } from "@/lib/i18n/types";

const LazyMausamMarginCard = dynamic(
  () =>
    import("@/components/weather-demand/mausam-margin-card").then(
      (mod) => mod.MausamMarginCard,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-44 border border-border-warm bg-surface p-6 text-xs text-ink-muted">
        Loading Mausam Margin weather demand forecast...
      </div>
    ),
  },
);

const LazySastaSupplierCard = dynamic(
  () =>
    import("@/components/sasta-supplier/sasta-supplier-card").then(
      (mod) => mod.SastaSupplierCard,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-44 border border-border-warm bg-surface p-6 text-xs text-ink-muted">
        Loading Sasta Supplier price intelligence...
      </div>
    ),
  },
);

const LazySalesTelemetryChart = dynamic(
  () =>
    import("@/components/dashboard/sales-telemetry-chart").then(
      (mod) => mod.SalesTelemetryChart,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-56 border border-border-warm bg-surface p-6 text-xs text-ink-muted">
        Loading 7-day sales telemetry...
      </div>
    ),
  },
);

const LazyExpiryRescueCard = dynamic(
  () =>
    import("@/components/health/expiry-rescue-card").then(
      (mod) => mod.ExpiryRescueCard,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-48 border border-border-warm bg-surface p-6 text-xs text-ink-muted">
        Loading Expiry Rescue smart clearance engine...
      </div>
    ),
  },
);

const LazyStoreShareCard = dynamic(
  () =>
    import("@/components/storefront/store-share-card").then(
      (mod) => mod.StoreShareCard,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-44 border border-border-warm bg-surface p-6 text-xs text-ink-muted">
        Loading QR storefront card...
      </div>
    ),
  },
);

export function DashboardLazyPanels({
  sales,
  products,
  clearanceOffers,
  storeName,
  language,
  recordedSalesLabel,
  storeId,
  slug,
  initialIsPublic,
  appBaseUrl,
  canEditSettings,
}: {
  sales: CounterSaleWithItems[];
  products: ProductCatalogItem[];
  clearanceOffers: BatchClearanceOfferRecord[];
  storeName: string;
  language: SupportedLanguage;
  recordedSalesLabel: string;
  storeId: string;
  slug: string;
  initialIsPublic: boolean;
  appBaseUrl: string;
  canEditSettings: boolean;
}) {
  return (
    <>
      <WorkspaceErrorBoundary fallbackTitle="Mausam Margin unavailable">
        <LazyMausamMarginCard
          storeId={storeId}
          storeName={storeName}
          language={language}
          initialProducts={products}
          initialSales={sales}
        />
      </WorkspaceErrorBoundary>
      <WorkspaceErrorBoundary fallbackTitle="Sasta Supplier unavailable">
        <LazySastaSupplierCard
          storeId={storeId}
          storeName={storeName}
          language={language}
        />
      </WorkspaceErrorBoundary>
      <WorkspaceErrorBoundary fallbackTitle="Expiry Rescue unavailable">
        <LazyExpiryRescueCard
          storeId={storeId}
          storeName={storeName}
          language={language}
          initialProducts={products}
          initialSales={sales}
          initialOffers={clearanceOffers}
          canApproveOffers={canEditSettings || storeId.startsWith("demo-")}
        />
      </WorkspaceErrorBoundary>
      <WorkspaceErrorBoundary fallbackTitle="Telemetry chart unavailable">
        <LazySalesTelemetryChart
          sales={sales}
          recordedSalesLabel={recordedSalesLabel}
        />
      </WorkspaceErrorBoundary>
      <WorkspaceErrorBoundary fallbackTitle="Store QR card unavailable">
        <LazyStoreShareCard
          storeId={storeId}
          slug={slug}
          initialIsPublic={initialIsPublic}
          appBaseUrl={appBaseUrl}
          canEditSettings={canEditSettings}
        />
      </WorkspaceErrorBoundary>
    </>
  );
}
