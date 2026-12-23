"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { DEMO_UPDATED_EVENT } from "@/components/layout/demo-mode-bar";
import { fromPaise } from "@/features/counter-sales/split-pay";
import { analyzeSupplierPrices } from "@/features/sasta-supplier/price-analyzer";
import { extractSupplierPricePoints } from "@/features/sasta-supplier/price-extractor";
import { computeSupplierSavingsAndOrders } from "@/features/sasta-supplier/savings-calculator";
import type { SastaSupplierReport } from "@/features/sasta-supplier/types";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  ensureJudgeDemoSnapshot,
  readStoreSnapshot,
} from "@/lib/offline/store-cache";
import { formatINR } from "@/lib/utils/currency";

const INSIGHTS_CACHE_PREFIX = "gallaflow_price_insights_v1:";
const ONE_HOUR_MS = 60 * 60 * 1000;

function readCachedReport(storeId: string): SastaSupplierReport | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${INSIGHTS_CACHE_PREFIX}${storeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SastaSupplierReport;
    const ms = Date.parse(parsed.generatedAtIso);
    if (!Number.isFinite(ms) || Date.now() - ms > ONE_HOUR_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedReport(storeId: string, report: SastaSupplierReport): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${INSIGHTS_CACHE_PREFIX}${storeId}`,
      JSON.stringify(report),
    );
  } catch {
    // Ignore
  }
}

export interface SastaSupplierCardProps {
  storeId: string;
  storeName: string;
  language: SupportedLanguage;
}

export function SastaSupplierCard({
  storeId,
  storeName,
  language,
}: SastaSupplierCardProps) {
  const dict = getDictionary(language);
  const demoActive = storeId === DEMO_STORE_ID;

  const [report, setReport] = useState<SastaSupplierReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [orderSheetOpen, setOrderSheetOpen] = useState(false);

  useEffect(() => {
    let active = true;

    const loadInsights = async () => {
      if (demoActive) {
        const snap = await ensureJudgeDemoSnapshot();
        if (!active) return;
        const productNamesById: Record<string, string> = {};
        for (const p of snap.products) {
          productNamesById[p.id] = p.name;
        }
        const combinedInvoices = [
          ...snap.invoices,
          ...(snap.historicalSupplierInvoices ?? []),
        ];
        const combinedDetails = {
          ...snap.invoiceDetails,
          ...(snap.historicalSupplierInvoiceDetails ?? {}),
        };
        const points = extractSupplierPricePoints({
          invoices: combinedInvoices,
          detailsByInvoiceId: combinedDetails,
          productNamesById,
        });
        const analyzed = analyzeSupplierPrices({ points, windowDays: 90 });
        const computed = computeSupplierSavingsAndOrders({
          insights: analyzed.insights,
          totalInvoicesAnalyzed: analyzed.totalInvoicesAnalyzed,
          windowDays: 90,
        });
        setReport(computed);
        setIsLoading(false);
        return;
      }

      const cached = readCachedReport(storeId);
      if (cached) {
        setReport(cached);
        setIsLoading(false);
        return;
      }

      try {
        const res = await fetch(`/api/stores/${storeId}/price-insights`, {
          method: "GET",
        });
        if (res.ok) {
          const json = (await res.json()) as {
            ok: boolean;
            data?: { report: SastaSupplierReport };
          };
          if (active && json.ok && json.data?.report) {
            writeCachedReport(storeId, json.data.report);
            setReport(json.data.report);
            setIsLoading(false);
            return;
          }
        }
      } catch {
        // Fallback to local snapshot if offline
      }

      const snap = await readStoreSnapshot(storeId);
      if (active && snap) {
        const points = extractSupplierPricePoints({
          invoices: snap.invoices,
          detailsByInvoiceId: snap.invoiceDetails,
        });
        const analyzed = analyzeSupplierPrices({ points, windowDays: 90 });
        setReport(
          computeSupplierSavingsAndOrders({
            insights: analyzed.insights,
            totalInvoicesAnalyzed: analyzed.totalInvoicesAnalyzed,
            windowDays: 90,
          }),
        );
      }
      if (active) setIsLoading(false);
    };

    void loadInsights();
    const onDemoUpdate = () => void loadInsights();
    window.addEventListener(DEMO_UPDATED_EVENT, onDemoUpdate);
    return () => {
      active = false;
      window.removeEventListener(DEMO_UPDATED_EVENT, onDemoUpdate);
    };
  }, [storeId, demoActive]);

  function buildWhatsAppSummaryUrl(): string {
    if (!report) return "https://wa.me/";
    const lines = [
      `*${storeName} — Sasta Supplier Price Insights (Estimate)*`,
      `Estimated monthly savings: ${formatINR(fromPaise(report.estimatedMonthlySavingsPaise))}`,
      "",
      ...report.smartOrderGroups.map(
        (g) =>
          `*${g.supplierName}*: ${g.items
            .map(
              (i) =>
                `${i.productName} (${i.suggestedMonthlyQty}u @ ${formatINR(fromPaise(i.bestUnitPricePaise))})`,
            )
            .join(", ")}`,
      ),
    ];
    return `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`;
  }

  return (
    <Card className="border-black/[0.05]">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>{dict.sastaSupplier.title}</CardTitle>
            <CardDescription>{dict.sastaSupplier.subtitle}</CardDescription>
          </div>
          {report ? (
            <Badge
              variant={
                report.overpayingProductCount > 0 ? "forest" : "neutral"
              }
              className="tabular-inr"
            >
              {report.totalInvoicesAnalyzed} verified invoice(s)
            </Badge>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading ? (
          <div className="rounded-2xl bg-sandstone/60 p-4 text-xs text-ink-muted">
            Analyzing verified OCR invoice price history...
          </div>
        ) : !report || report.insights.length === 0 ? (
          <Alert variant="info" title={dict.sastaSupplier.emptyTitle}>
            {dict.sastaSupplier.emptyBody}
          </Alert>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#EDF7D9]/75 px-4 py-3.5 text-xs tabular-inr">
              <div>
                <span className="block font-semibold text-zinc-900 text-sm">
                  {report.overpayingProductCount > 0
                    ? `Potential savings spotted on ${report.overpayingProductCount} product(s)`
                    : "Supplier rates reviewed across confirmed bills"}
                </span>
                <span className="text-xs text-zinc-600">
                  Estimate based on verified OCR invoices (≥80% confidence, ≥3
                  invoices/supplier)
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[10px] text-zinc-600">
                  Estimated Monthly Savings
                </span>
                <strong className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#3B6607]">
                  {formatINR(fromPaise(report.estimatedMonthlySavingsPaise))}
                </strong>
              </div>
            </div>

            <div className="space-y-3">
              {report.insights.slice(0, 5).map((item) => (
                <div
                  key={item.productKey}
                  className="rounded-2xl border border-black/[0.05] bg-surface p-4 text-xs space-y-2.5 shadow-2xs dark:border-white/10"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-[family-name:var(--font-display)] text-sm font-bold text-foreground">
                      {item.productName}
                    </span>
                    <div className="flex items-center gap-2 tabular-inr">
                      {item.estimatedMonthlySavingsPaise > 0 ? (
                        <Badge variant="forest">
                          Est. save{" "}
                          {formatINR(fromPaise(item.estimatedMonthlySavingsPaise))}
                          /mo
                        </Badge>
                      ) : null}
                      <span className="text-[11px] text-ink-muted">
                        Last {report.windowDays}d • {item.invoiceCountTotal} inv
                      </span>
                    </div>
                  </div>

                  <div className="divide-y divide-black/[0.04] rounded-2xl bg-sandstone/45">
                    {item.suppliers.map((s) => (
                      <div
                        key={s.normalizedSupplierKey}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5 tabular-inr"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium text-foreground truncate">
                            {s.displaySupplierName}
                          </span>
                          <span className="text-[10px] text-ink-muted shrink-0">
                            ({s.invoiceCount} inv)
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-foreground">
                            {formatINR(fromPaise(s.lastPricePaise))}
                          </span>
                          {s.isBest ? (
                            <Badge variant="forest">★ BEST</Badge>
                          ) : s.trendDirection === "up" ? (
                            <span className="font-semibold text-danger-ink">
                              ↑ {s.trendPercent}%
                            </span>
                          ) : s.trendDirection === "down" ? (
                            <span className="font-semibold text-forest">
                              ↓ {s.trendPercent}%
                            </span>
                          ) : (
                            <span className="text-ink-muted">—</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={report.smartOrderGroups.length === 0}
                onClick={() => setOrderSheetOpen(true)}
              >
                {dict.sastaSupplier.generateOrderCta}
              </Button>
              <a
                href={buildWhatsAppSummaryUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center justify-center rounded-full bg-[#88C62A] px-4 py-1.5 text-xs font-bold text-zinc-900 hover:bg-[#74B816]"
              >
                Share on WhatsApp →
              </a>
            </div>
          </>
        )}
      </CardContent>

      {orderSheetOpen && report && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Smart Order List by Best Supplier"
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
              onClick={() => setOrderSheetOpen(false)}
            >
              <div
                className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl border border-black/[0.08] bg-surface shadow-2xl sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3 border-b border-black/[0.06] px-5 py-4">
                  <div>
                    <h3 className="font-[family-name:var(--font-display)] text-base font-bold text-foreground">
                      Draft Smart Order List (Grouped by ★ BEST Supplier)
                    </h3>
                    <p className="text-xs text-ink-muted">
                      Review quantities before sharing with suppliers.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setOrderSheetOpen(false)}
                  >
                    Close
                  </Button>
                </div>

                <div className="space-y-4 p-5 text-xs">
                  {report.smartOrderGroups.map((group) => (
                    <div
                      key={group.supplierKey}
                      className="rounded-2xl border border-black/[0.06] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-foreground text-sm">
                          {group.supplierName}
                        </span>
                        <Badge variant="forest" className="tabular-inr">
                          Est. Spend:{" "}
                          {formatINR(fromPaise(group.totalEstimatedSpendPaise))}
                        </Badge>
                      </div>
                      <div className="divide-y divide-border-warm/60">
                        {group.items.map((item, idx) => (
                          <div
                            key={`${item.productName}-${idx}`}
                            className="flex items-center justify-between py-1.5 tabular-inr"
                          >
                            <span>
                              {item.productName} × {item.suggestedMonthlyQty}
                            </span>
                            <span className="font-semibold">
                              @ {formatINR(fromPaise(item.bestUnitPricePaise))}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  <a
                    href={buildWhatsAppSummaryUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-[#88C62A] px-5 py-2.5 text-sm font-bold text-zinc-900 hover:bg-[#74B816]"
                  >
                    Share Smart Order on WhatsApp →
                  </a>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </Card>
  );
}
