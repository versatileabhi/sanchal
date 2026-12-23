"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Badge, Button } from "@/components/ui";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import type { ProductCatalogItem } from "@/features/catalog/types";
import { fromPaise } from "@/features/counter-sales/split-pay";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import {
  computeExpiryRescuePlan,
  type BatchClearanceOfferRecord,
} from "@/features/health/expiry-rescue";
import { analyzeSupplierPrices } from "@/features/sasta-supplier/price-analyzer";
import { extractSupplierPricePoints } from "@/features/sasta-supplier/price-extractor";
import { computeSupplierSavingsAndOrders } from "@/features/sasta-supplier/savings-calculator";
import { analyzeDemandBySignal } from "@/features/weather-demand/demand-analyzer";
import { classifyWeatherSignal } from "@/features/weather-demand/signal-classifier";
import { calculateStockGaps } from "@/features/weather-demand/stock-gap-calculator";
import { createDemoRainForecast } from "@/features/weather-demand/weather-api";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { ensureJudgeDemoSnapshot, readStoreSnapshot } from "@/lib/offline/store-cache";
import { formatINR } from "@/lib/utils/currency";

const LazyMausamMarginCard = dynamic(
  () =>
    import("@/components/weather-demand/mausam-margin-card").then(
      (mod) => mod.MausamMarginCard,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-44 rounded-2xl border border-teal-900/[0.06] bg-surface p-6 text-xs text-ink-muted">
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
      <div className="h-44 rounded-2xl border border-teal-900/[0.06] bg-surface p-6 text-xs text-ink-muted">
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
      <div className="h-56 rounded-2xl border border-teal-900/[0.06] bg-surface p-6 text-xs text-ink-muted">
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
      <div className="h-48 rounded-2xl border border-teal-900/[0.06] bg-surface p-6 text-xs text-ink-muted">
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
      <div className="h-44 rounded-2xl border border-teal-900/[0.06] bg-surface p-6 text-xs text-ink-muted">
        Loading QR storefront card...
      </div>
    ),
  },
);

type RadarModalKind =
  | "mausam"
  | "sasta"
  | "expiry"
  | "telemetry"
  | "qr"
  | null;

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
  const demoActive = storeId === DEMO_STORE_ID;
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const [modalKind, setModalKind] = useState<RadarModalKind>(null);
  const [radarSummaries, setRadarSummaries] = useState<{
    mausamHeadline: string;
    mausamBadge: string;
    sastaHeadline: string;
    sastaBadge: string;
  }>({
    mausamHeadline: "Check weather demand forecast for top SKUs",
    mausamBadge: "Forecast",
    sastaHeadline: "Compare supplier invoice rates & savings",
    sastaBadge: "Invoices",
  });

  const expiryPlan = useMemo(
    () =>
      computeExpiryRescuePlan({
        products,
        sales,
        offers: clearanceOffers,
        windowDays: 7,
      }),
    [products, sales, clearanceOffers],
  );

  useEffect(() => {
    let active = true;
    const computeCompactRadar = async () => {
      const snap = demoActive
        ? await ensureJudgeDemoSnapshot()
        : await readStoreSnapshot(storeId);
      if (!active || !snap) return;

      const forecast = createDemoRainForecast();
      const signal = classifyWeatherSignal(forecast);
      const demand = analyzeDemandBySignal({
        products: snap.products,
        sales: snap.sales,
        signalType: signal.signal,
        historicalSignalsByDate: snap.historicalWeatherSignals ?? {},
      });
      const gaps = calculateStockGaps(demand.productStats, { maxItems: 3 });
      const topGap = gaps.recommendations[0];
      const mausamHeadline = topGap
        ? `${signal.signal} alert: ${topGap.productName} (${topGap.correlationMultiplier}× spike) · +${topGap.suggestedOrderQty} ${topGap.baseUnitLabel}`
        : signal.headline;
      const mausamBadge = `${signal.signal} · ${signal.confidencePct}%`;

      const combinedInvoices = [
        ...(snap.invoices ?? []),
        ...(snap.historicalSupplierInvoices ?? []),
      ];
      const detailsMap = {
        ...(snap.invoiceDetails ?? {}),
        ...(snap.historicalSupplierInvoiceDetails ?? {}),
      };
      const namesById: Record<string, string> = {};
      for (const p of snap.products) namesById[p.id] = p.name;

      const points = extractSupplierPricePoints({
        invoices: combinedInvoices,
        detailsByInvoiceId: detailsMap,
        productNamesById: namesById,
      });
      const analyzed = analyzeSupplierPrices({ points, windowDays: 90 });
      const report = computeSupplierSavingsAndOrders({
        insights: analyzed.insights,
        totalInvoicesAnalyzed: analyzed.totalInvoicesAnalyzed,
        windowDays: 90,
      });
      const sastaHeadline =
        report.estimatedMonthlySavingsPaise > 0
          ? `Est. save ${formatINR(fromPaise(report.estimatedMonthlySavingsPaise))}/mo across ${report.overpayingProductCount} SKU(s)`
          : `${report.totalInvoicesAnalyzed} verified supplier invoices indexed`;
      const sastaBadge = `${report.totalInvoicesAnalyzed} invoices`;

      setRadarSummaries({
        mausamHeadline,
        mausamBadge,
        sastaHeadline,
        sastaBadge,
      });
    };
    void computeCompactRadar();
    return () => {
      active = false;
    };
  }, [storeId, demoActive]);

  function scrollToSlide(idx: number) {
    setActiveSlide(idx);
    const el = scrollerRef.current;
    if (el) {
      el.scrollTo({ left: idx * el.clientWidth, behavior: "smooth" });
    }
  }

  const slides: Array<{
    key: Exclude<RadarModalKind, null | "telemetry" | "qr">;
    icon: string;
    title: string;
    badge: string;
    badgeTone: "forest" | "amber" | "saffron";
    summary: string;
  }> = [
    {
      key: "mausam",
      icon: "🌦️",
      title: "Mausam Margin",
      badge: radarSummaries.mausamBadge,
      badgeTone: "amber",
      summary: radarSummaries.mausamHeadline,
    },
    {
      key: "sasta",
      icon: "💰",
      title: "Sasta Supplier",
      badge: radarSummaries.sastaBadge,
      badgeTone: "forest",
      summary: radarSummaries.sastaHeadline,
    },
    {
      key: "expiry",
      icon: "🟠",
      title: "Expiry Rescue",
      badge: `${expiryPlan.affectedBatchCount} batch(es)`,
      badgeTone: expiryPlan.affectedBatchCount > 0 ? "amber" : "forest",
      summary:
        expiryPlan.affectedBatchCount > 0
          ? `${formatINR(expiryPlan.totalCostAtRiskInr)} at risk · Clear before expiry`
          : "All active batches clear beyond 7-day window",
    },
  ];

  return (
    <section aria-label="Smart Radar" className="animate-enter-4 space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#4A6964]">
          Smart Radar
        </h2>
        <div className="flex items-center gap-1.5">
          {slides.map((s, idx) => (
            <button
              key={s.key}
              type="button"
              aria-label={`Show ${s.title}`}
              onClick={() => scrollToSlide(idx)}
              className={`h-2 rounded-full transition-all ${
                activeSlide === idx
                  ? "w-5 bg-[#0A3832]"
                  : "w-2 bg-[#C2E0D7] hover:bg-[#5E7E79]"
              }`}
            />
          ))}
        </div>
      </div>

      {/* Horizontal Swipeable Smart Radar Carousel (~124px height on mobile) */}
      <div
        ref={scrollerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth > 0) {
            const idx = Math.round(el.scrollLeft / el.clientWidth);
            if (idx !== activeSlide) setActiveSlide(idx);
          }
        }}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 md:grid md:grid-cols-3 md:overflow-visible"
      >
        {slides.map((slide) => (
          <div
            key={slide.key}
            className="flex min-h-[124px] w-full shrink-0 snap-start flex-col justify-between rounded-2xl border border-teal-900/[0.06] bg-white p-3.5 shadow-[0_4px_20px_rgba(10,56,50,0.04)] md:w-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E6F2EE] text-base">
                  {slide.icon}
                </span>
                <span className="truncate font-[family-name:var(--font-display)] text-sm font-bold text-[#07211D]">
                  {slide.title}
                </span>
              </div>
              <Badge variant={slide.badgeTone} className="shrink-0 text-[10px]">
                {slide.badge}
              </Badge>
            </div>

            <p className="mt-1.5 line-clamp-2 text-xs text-[#4A6964]">
              {slide.summary}
            </p>

            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setModalKind(slide.key)}
                className="inline-flex min-h-11 items-center gap-1 rounded-full bg-[#E6F2EE] px-4 py-1.5 text-xs font-bold text-[#0A3832] transition-transform duration-100 ease-out active:scale-[0.96] hover:bg-[#D5ECE4]"
              >
                <span>View Details</span>
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Compact Secondary Utilities (Telemetry & Storefront QR) */}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => setModalKind("telemetry")}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-teal-900/10 bg-white px-4 py-1.5 text-xs font-semibold text-[#07211D] shadow-2xs transition-transform duration-100 ease-out active:scale-[0.96] hover:bg-[#EDF7F4]"
        >
          <span>📈</span>
          <span>7-Day Telemetry</span>
        </button>
        <button
          type="button"
          onClick={() => setModalKind("qr")}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-teal-900/10 bg-white px-4 py-1.5 text-xs font-semibold text-[#07211D] shadow-2xs transition-transform duration-100 ease-out active:scale-[0.96] hover:bg-[#EDF7F4]"
        >
          <span>🔗</span>
          <span>Storefront QR</span>
        </button>
      </div>

      {/* Full Intelligence Detail Sheet Modal */}
      {modalKind && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Smart Radar Details"
              className="fixed inset-0 z-50 flex items-end justify-center bg-[#062E28]/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
              onClick={() => setModalKind(null)}
            >
              <div
                className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-t-3xl bg-[#F2F7F5] p-4 shadow-2xl sm:rounded-3xl sm:p-6 space-y-3"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#4A6964]">
                    Smart Radar · Detailed View
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setModalKind(null)}
                  >
                    Close
                  </Button>
                </div>

                {modalKind === "mausam" ? (
                  <WorkspaceErrorBoundary fallbackTitle="Mausam Margin unavailable">
                    <LazyMausamMarginCard
                      storeId={storeId}
                      storeName={storeName}
                      language={language}
                      initialProducts={products}
                      initialSales={sales}
                    />
                  </WorkspaceErrorBoundary>
                ) : null}

                {modalKind === "sasta" ? (
                  <WorkspaceErrorBoundary fallbackTitle="Sasta Supplier unavailable">
                    <LazySastaSupplierCard
                      storeId={storeId}
                      storeName={storeName}
                      language={language}
                    />
                  </WorkspaceErrorBoundary>
                ) : null}

                {modalKind === "expiry" ? (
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
                ) : null}

                {modalKind === "telemetry" ? (
                  <WorkspaceErrorBoundary fallbackTitle="Telemetry chart unavailable">
                    <LazySalesTelemetryChart
                      sales={sales}
                      recordedSalesLabel={recordedSalesLabel}
                    />
                  </WorkspaceErrorBoundary>
                ) : null}

                {modalKind === "qr" ? (
                  <WorkspaceErrorBoundary fallbackTitle="Store QR card unavailable">
                    <LazyStoreShareCard
                      storeId={storeId}
                      slug={slug}
                      initialIsPublic={initialIsPublic}
                      appBaseUrl={appBaseUrl}
                      canEditSettings={canEditSettings}
                    />
                  </WorkspaceErrorBoundary>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
