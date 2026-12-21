"use client";

import { useState } from "react";
import { SaathiDrawer } from "@/components/copilot/saathi-drawer";
import { ExpiryRescueCard } from "@/components/health/expiry-rescue-card";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import type { BatchClearanceOfferRecord } from "@/features/health/expiry-rescue";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import type { StoreHealthReport } from "@/features/health/types";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

export interface InsightsWorkspaceProps {
  storeId: string;
  storeName?: string;
  language: SupportedLanguage;
  initialReport: StoreHealthReport;
  initialProducts?: ProductCatalogItem[];
  initialSales?: CounterSaleWithItems[];
  initialClearanceOffers?: BatchClearanceOfferRecord[];
  canApproveOffers?: boolean;
}

export function InsightsWorkspace({
  storeId,
  storeName = "GallaFlow Store",
  language,
  initialReport,
  initialProducts = [],
  initialSales = [],
  initialClearanceOffers = [],
  canApproveOffers = true,
}: InsightsWorkspaceProps) {
  const dict = getDictionary(language);
  const [report, setReport] = useState<StoreHealthReport>(initialReport);
  const [isLoading, setIsLoading] = useState(false);

  async function loadWindow(windowDays: number) {
    setIsLoading(true);
    try {
      const res = await fetch(
        `/api/stores/${storeId}/health?windowDays=${windowDays}`,
        { method: "GET" },
      );
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok: boolean;
        data?: { report: StoreHealthReport };
      };
      if (json.ok && json.data?.report) {
        setReport(json.data.report);
      }
    } finally {
      setIsLoading(false);
    }
  }

  const statusBadge =
    report.status === "COMPLETE"
      ? { variant: "forest" as const, label: dict.insights.completeBadge }
      : report.status === "PROVISIONAL"
        ? { variant: "amber" as const, label: dict.insights.provisionalBadge }
        : {
            variant: "neutral" as const,
            label: dict.insights.insufficientBadge,
          };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-foreground">
            {dict.insights.title}
          </h1>
          <p className="text-sm text-ink-secondary">{dict.insights.subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-ink-secondary">
            {dict.insights.windowLabel}:
          </span>
          {[7, 14, 30].map((days) => (
            <Button
              key={days}
              type="button"
              size="sm"
              disabled={isLoading}
              variant={report.expiryWindowDays === days ? "primary" : "outline"}
              onClick={() => void loadWindow(days)}
            >
              {days}d
            </Button>
          ))}
        </div>
      </div>

      {/* Two-component Store Health Score summary */}
      <Card className="border-border-strong">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{dict.insights.overallTitle}</CardTitle>
              <CardDescription className="tabular-inr">
                Window: {report.windowStartIso} → {report.windowEndIso} (
                {report.expiryWindowDays} days)
              </CardDescription>
            </div>
            <div className="flex items-center gap-3">
              <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
              <span className="tabular-inr font-[family-name:var(--font-display)] text-4xl font-bold tracking-tight text-foreground">
                {report.overallScore !== null
                  ? `${report.overallScore}/100`
                  : "—"}
              </span>
            </div>
          </div>

          {/* Proportional visual meter for the two measurable components */}
          <div className="mt-3 grid gap-3 pt-2 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-ink-secondary">
                  {dict.insights.stockReadinessTitle}
                </span>
                <span className="tabular-inr font-semibold text-forest">
                  {report.stockReadiness.score !== null
                    ? `${report.stockReadiness.score}/100`
                    : "—"}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-none bg-sandstone">
                <div
                  className="h-full rounded-none bg-forest transition-all duration-300"
                  style={{
                    width: `${Math.max(0, Math.min(100, report.stockReadiness.score ?? 0))}%`,
                  }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-ink-secondary">
                  {dict.insights.expiryExposureTitle}
                </span>
                <span className="tabular-inr font-semibold text-saffron-hover">
                  {report.expiryExposure.score !== null
                    ? `${report.expiryExposure.score}/100`
                    : "—"}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-none bg-sandstone">
                <div
                  className="h-full rounded-none bg-saffron transition-all duration-300"
                  style={{
                    width: `${Math.max(0, Math.min(100, report.expiryExposure.score ?? 0))}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <Alert variant="info" title={dict.insights.reasonsTitle}>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              {report.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </Alert>

          <div className="grid gap-4 md:grid-cols-2">
            {/* Component 1: Stock readiness */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">
                    {dict.insights.stockReadinessTitle}
                  </CardTitle>
                  <Badge
                    variant={
                      report.stockReadiness.hasData ? "forest" : "neutral"
                    }
                    className="tabular-inr"
                  >
                    {report.stockReadiness.score !== null
                      ? `${report.stockReadiness.score}/100`
                      : "No thresholds"}
                  </Badge>
                </div>
                <CardDescription className="tabular-inr">
                  {report.stockReadiness.readyCount}/
                  {report.stockReadiness.configuredPriorityCount} priority
                  product(s) at or above reorder_level
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <p className="font-semibold text-ink-secondary">
                  {dict.insights.lowStockListTitle}
                </p>
                {report.stockReadiness.lowStockItems.length === 0 ? (
                  <p className="text-ink-muted">
                    {report.stockReadiness.hasData
                      ? "All priority products meet their reorder threshold."
                      : "Configure reorder_level on products in Inventory or Invoice Review."}
                  </p>
                ) : (
                  <div className="divide-y divide-border-warm/70 rounded-none border border-border-warm">
                    {report.stockReadiness.lowStockItems.map((item) => (
                      <div
                        key={item.productId}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <span className="font-semibold text-foreground">
                          {item.productName}
                        </span>
                        <span className="tabular-inr text-danger-status font-semibold">
                          {formatBaseQuantity(
                            item.available,
                            item.baseUnitLabel,
                          )}{" "}
                          / min {item.reorderLevel}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Component 2: Expiry exposure */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">
                    {dict.insights.expiryExposureTitle}
                  </CardTitle>
                  <Badge
                    variant={
                      report.expiryExposure.hasData ? "saffron" : "neutral"
                    }
                    className="tabular-inr"
                  >
                    {report.expiryExposure.score !== null
                      ? `${report.expiryExposure.score}/100`
                      : "No expiry data"}
                  </Badge>
                </div>
                <CardDescription className="tabular-inr">
                  Near-expiry tracked stock:{" "}
                  {formatINR(report.expiryExposure.nearExpiryValueInr)} of{" "}
                  {formatINR(report.expiryExposure.totalTrackedValueInr)}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <p className="font-semibold text-ink-secondary">
                  {dict.insights.nearExpiryListTitle}
                </p>
                {report.expiryExposure.nearExpiryBatches.length === 0 ? (
                  <p className="text-ink-muted">
                    {report.expiryExposure.hasData
                      ? `No tracked batches expire in the next ${report.expiryWindowDays} days.`
                      : "No active batches carry an expiry date yet."}
                  </p>
                ) : (
                  <div className="divide-y divide-border-warm/70 rounded-none border border-border-warm">
                    {report.expiryExposure.nearExpiryBatches.map((batch) => (
                      <div
                        key={batch.batchId}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <div>
                          <span className="font-semibold text-foreground">
                            {batch.productName}
                          </span>
                          <span className="tabular-inr ml-1.5 text-ink-muted">
                            (exp {batch.expiryDate})
                          </span>
                        </div>
                        <span className="tabular-inr font-semibold text-amber-status">
                          {formatBaseQuantity(
                            batch.quantityOnHand,
                            batch.baseUnitLabel,
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <span>{report.disclaimer}</span>
          <span className="tabular-inr">
            {dict.dashboard.lastUpdatedLabel}:{" "}
            {new Date(report.calculatedAtIso).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}
          </span>
        </CardFooter>
      </Card>

      {/* Inline Galla Saathi panel */}
      <SaathiDrawer storeId={storeId} language={language} mode="inline" />

      <ExpiryRescueCard
        storeId={storeId}
        storeName={storeName}
        language={language}
        initialProducts={initialProducts}
        initialSales={initialSales}
        initialOffers={initialClearanceOffers}
        canApproveOffers={canApproveOffers}
      />
    </div>
  );
}
