"use client";

import dynamic from "next/dynamic";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";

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
  recordedSalesLabel,
  storeId,
  slug,
  initialIsPublic,
  appBaseUrl,
  canEditSettings,
}: {
  sales: CounterSaleWithItems[];
  recordedSalesLabel: string;
  storeId: string;
  slug: string;
  initialIsPublic: boolean;
  appBaseUrl: string;
  canEditSettings: boolean;
}) {
  return (
    <>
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
