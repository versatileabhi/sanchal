"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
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
import {
  DEMO_UPDATED_EVENT,
  emitDemoSnapshotUpdated,
} from "@/components/layout/demo-mode-bar";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import {
  computeClearanceUnitPrice,
  computeExpiryRescuePlan,
  type BatchClearanceOfferRecord,
  type ExpiryRescueBatchRecommendation,
} from "@/features/health/expiry-rescue";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  ensureJudgeDemoSnapshot,
  readStoreSnapshot,
  selectProductsWithQueue,
  selectSalesWithQueue,
  upsertDemoClearanceOffer,
  writeStoreSnapshot,
} from "@/lib/offline/store-cache";
import { readSyncQueue, subscribeSyncQueue } from "@/lib/offline/sync-queue";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

export interface ExpiryRescueCardProps {
  storeId: string;
  storeName: string;
  language: SupportedLanguage;
  initialProducts: ProductCatalogItem[];
  initialSales: CounterSaleWithItems[];
  initialOffers: BatchClearanceOfferRecord[];
  canApproveOffers?: boolean;
}

export function ExpiryRescueCard({
  storeId,
  storeName,
  language,
  initialProducts,
  initialSales,
  initialOffers,
  canApproveOffers = true,
}: ExpiryRescueCardProps) {
  const dict = getDictionary(language);
  const demoActive = storeId === DEMO_STORE_ID;

  const [products, setProducts] = useState<ProductCatalogItem[]>(initialProducts);
  const [sales, setSales] = useState<CounterSaleWithItems[]>(initialSales);
  const [offers, setOffers] = useState<BatchClearanceOfferRecord[]>(initialOffers);
  const [selectedDiscounts, setSelectedDiscounts] = useState<Record<string, number>>(
    {},
  );
  const [savingBatchId, setSavingBatchId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const syncLocal = async () => {
      const snap = demoActive
        ? await ensureJudgeDemoSnapshot()
        : await readStoreSnapshot(storeId);
      if (!active || !snap) return;
      const queue = readSyncQueue(storeId);
      setProducts(
        selectProductsWithQueue({
          baseProducts: snap.products,
          baseSales: snap.sales,
          queueItems: queue,
        }),
      );
      setSales(
        selectSalesWithQueue({
          baseSales: snap.sales,
          queueItems: queue,
        }),
      );
      setOffers(snap.clearanceOffers ?? []);
    };

    void syncLocal();
    const unsubQueue = subscribeSyncQueue(storeId, () => void syncLocal());
    const onDemoUpdate = () => void syncLocal();
    window.addEventListener(DEMO_UPDATED_EVENT, onDemoUpdate);
    return () => {
      active = false;
      unsubQueue();
      window.removeEventListener(DEMO_UPDATED_EVENT, onDemoUpdate);
    };
  }, [storeId, demoActive]);

  const plan = useMemo(
    () =>
      computeExpiryRescuePlan({
        products,
        sales,
        offers,
        windowDays: 7,
      }),
    [products, sales, offers],
  );

  async function handleApproveOrToggleOffer(
    rec: ExpiryRescueBatchRecommendation,
    status: "ACTIVE" | "PAUSED",
  ) {
    setSavingBatchId(rec.batchId);
    setFeedback(null);
    const discountPct =
      selectedDiscounts[rec.batchId] ??
      rec.approvedOffer?.discount_percent ??
      rec.suggestedDiscountPercent;

    try {
      if (demoActive) {
        const snap = await ensureJudgeDemoSnapshot();
        const updated = upsertDemoClearanceOffer(snap, {
          productId: rec.productId,
          batchId: rec.batchId,
          discountPercent: discountPct,
          status,
        });
        await writeStoreSnapshot(updated.snapshot);
        setOffers(updated.snapshot.clearanceOffers ?? []);
        emitDemoSnapshotUpdated();
        setFeedback(
          status === "ACTIVE"
            ? `Approved ${discountPct}% clearance offer for ${rec.productName} (${rec.batchCode ?? "batch"}).`
            : `Paused clearance offer for ${rec.productName}.`,
        );
        return;
      }

      const res = await fetch(`/api/stores/${storeId}/clearance-offers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: rec.productId,
          batchId: rec.batchId,
          discountPercent: discountPct,
          status,
        }),
      });
      if (res.ok) {
        const listRes = await fetch(`/api/stores/${storeId}/clearance-offers`);
        if (listRes.ok) {
          const listJson = (await listRes.json()) as {
            ok: boolean;
            data?: { offers: BatchClearanceOfferRecord[] };
          };
          if (listJson.ok && listJson.data) {
            setOffers(listJson.data.offers);
          }
        }
        setFeedback(
          status === "ACTIVE"
            ? `Approved ${discountPct}% batch clearance offer.`
            : "Clearance offer paused.",
        );
      }
    } finally {
      setSavingBatchId(null);
    }
  }

  function buildWhatsAppPromoUrl(rec: ExpiryRescueBatchRecommendation): string {
    const discountPct =
      rec.approvedOffer?.discount_percent ??
      selectedDiscounts[rec.batchId] ??
      rec.suggestedDiscountPercent;
    const finalPrice =
      rec.approvedOffer?.clearance_unit_price ??
      computeClearanceUnitPrice(rec.originalUnitPriceInr, discountPct);
    const msg = [
      `*${storeName} — Fresh Stock Clearance Offer*`,
      `${rec.productName} (${formatBaseQuantity(rec.quantityOnHand, rec.baseUnitLabel)} available)`,
      `MRP / Regular: ~${formatINR(rec.originalUnitPriceInr)}~ → *Today Only: ${formatINR(finalPrice)}* (${discountPct}% OFF)`,
      `Best before: ${rec.expiryDate} (Batch ${rec.batchCode ?? rec.batchKind})`,
    ].join("\n");
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }

  return (
    <Card className="border-border-strong">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>{dict.expiryRescue.title}</CardTitle>
            <CardDescription>{dict.expiryRescue.subtitle}</CardDescription>
          </div>
          <Badge
            variant={plan.affectedBatchCount > 0 ? "amber" : "forest"}
            className="tabular-inr"
          >
            {plan.affectedBatchCount} batch(es) in 7d window
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Strictly Separated Risk vs Projected Recovery vs Actual Revenue */}
        <div className="grid gap-3 sm:grid-cols-3 tabular-inr">
          <div className="border border-amber-status/40 bg-amber-soft/25 p-3">
            <span className="block text-[11px] font-medium text-ink-muted">
              {dict.expiryRescue.costAtRiskLabel}
            </span>
            <strong className="mt-1 block font-[family-name:var(--font-display)] text-2xl font-bold text-amber-ink">
              {formatINR(plan.totalCostAtRiskInr)}
            </strong>
            <span className="text-[11px] text-ink-secondary">
              {plan.totalUnitsAtRisk} units across {plan.affectedBatchCount} batch(es)
            </span>
          </div>

          <div className="border border-saffron/30 bg-saffron-soft/25 p-3">
            <span className="block text-[11px] font-medium text-ink-muted">
              {dict.expiryRescue.projectedRecoveryLabel}
            </span>
            <strong className="mt-1 block font-[family-name:var(--font-display)] text-2xl font-bold text-saffron-ink">
              {formatINR(plan.totalProjectedRecoveryInr)}
            </strong>
            <span className="text-[11px] text-ink-secondary">
              Forecast on projected unsold stock
            </span>
          </div>

          <div className="border border-forest/30 bg-forest-soft/25 p-3">
            <span className="block text-[11px] font-medium text-ink-muted">
              {dict.expiryRescue.actualRevenueLabel}
            </span>
            <strong className="mt-1 block font-[family-name:var(--font-display)] text-2xl font-bold text-forest">
              {formatINR(plan.actualClearanceRevenueInr)}
            </strong>
            <span className="text-[11px] text-ink-secondary">
              {plan.actualClearanceUnitsSold} unit(s) sold via clearance
            </span>
          </div>
        </div>

        {feedback ? <Alert variant="success">{feedback}</Alert> : null}

        {plan.recommendations.length === 0 ? (
          <p className="border border-border-warm bg-sandstone/30 p-4 text-xs text-ink-muted">
            No active non-expired stock batches expiring within the next 7 days.
          </p>
        ) : (
          <div className="space-y-3">
            {plan.recommendations.map((rec) => {
              const currentDiscount =
                selectedDiscounts[rec.batchId] ??
                rec.approvedOffer?.discount_percent ??
                rec.suggestedDiscountPercent;
              const previewPrice = computeClearanceUnitPrice(
                rec.originalUnitPriceInr,
                currentDiscount,
              );
              const quickSaleHref = demoActive
                ? `/quick-sale?demo=1&clearanceProductId=${encodeURIComponent(rec.productId)}&clearanceBatchId=${encodeURIComponent(rec.batchId)}${rec.approvedOffer ? `&clearanceOfferId=${encodeURIComponent(rec.approvedOffer.id)}` : ""}`
                : `/quick-sale?clearanceProductId=${encodeURIComponent(rec.productId)}&clearanceBatchId=${encodeURIComponent(rec.batchId)}${rec.approvedOffer ? `&clearanceOfferId=${encodeURIComponent(rec.approvedOffer.id)}` : ""}`;

              return (
                <div
                  key={rec.batchId}
                  className="border border-border-strong bg-surface p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-[family-name:var(--font-display)] text-sm font-bold text-foreground">
                          {rec.productName}
                        </span>
                        <Badge
                          variant={rec.daysRemaining <= 3 ? "danger" : "amber"}
                        >
                          {rec.daysRemaining === 0
                            ? "Expires today"
                            : `${rec.daysRemaining}d left (${rec.expiryDate})`}
                        </Badge>
                        {rec.batchCode ? (
                          <Badge variant="neutral">{rec.batchCode}</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-ink-secondary tabular-inr">
                        On hand:{" "}
                        <strong>
                          {formatBaseQuantity(rec.quantityOnHand, rec.baseUnitLabel)}
                        </strong>{" "}
                        · Cost at risk:{" "}
                        <strong>{formatINR(rec.stockCostAtRiskInr)}</strong> ·{" "}
                        {rec.insufficientSalesHistory ? (
                          <span className="text-amber-ink font-medium">
                            {dict.expiryRescue.insufficientHistoryNote}
                          </span>
                        ) : (
                          <span>
                            Velocity: {rec.dailySalesVelocity}/day · Projected unsold:{" "}
                            {rec.projectedUnsoldUnits} {rec.baseUnitLabel}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="text-right tabular-inr">
                      <span className="block text-[10px] text-ink-muted">
                        {rec.discountTierLabel}
                      </span>
                      <span className="line-through text-ink-muted mr-1.5">
                        {formatINR(rec.originalUnitPriceInr)}
                      </span>
                      <strong className="text-base font-bold text-forest">
                        {formatINR(previewPrice)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-warm pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-ink-muted mr-1">
                        Discount:
                      </span>
                      {[5, 10, 15, 20].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() =>
                            setSelectedDiscounts((prev) => ({
                              ...prev,
                              [rec.batchId]: pct,
                            }))
                          }
                          className={`min-h-8 border px-2.5 py-1 text-[11px] font-semibold tabular-inr ${
                            currentDiscount === pct
                              ? "border-saffron bg-saffron text-white"
                              : "border-border-warm bg-sandstone/40 text-foreground hover:bg-sandstone"
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canApproveOffers ? (
                        rec.approvedOffer ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={savingBatchId === rec.batchId}
                            onClick={() =>
                              void handleApproveOrToggleOffer(rec, "PAUSED")
                            }
                          >
                            Approved ({rec.approvedOffer.discount_percent}% Off) · Pause
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            disabled={savingBatchId === rec.batchId}
                            onClick={() =>
                              void handleApproveOrToggleOffer(rec, "ACTIVE")
                            }
                          >
                            {dict.expiryRescue.approveOfferCta} ({currentDiscount}%)
                          </Button>
                        )
                      ) : null}

                      {rec.approvedOffer ? (
                        <Link
                          href={quickSaleHref}
                          className="inline-flex min-h-9 items-center justify-center bg-forest px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-hover"
                        >
                          {dict.expiryRescue.applyInSaleCta} →
                        </Link>
                      ) : null}

                      <a
                        href={buildWhatsAppPromoUrl(rec)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center justify-center border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-sandstone"
                      >
                        WhatsApp Offer
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
