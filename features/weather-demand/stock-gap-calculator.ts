import type {
  ProductDemandSignalStats,
  StockGapRecommendation,
} from "./types";

const MIN_STOCK_GAP_UNITS = 5;

/**
 * Computes suggested order quantities:
 * `suggestedOrderQty = (signalDailyAvg * 2) - currentStock`
 * Only returns items where gap > 5 units, ranked by estimated revenue uplift.
 */
export function calculateStockGaps(
  stats: ReadonlyArray<ProductDemandSignalStats>,
  options?: { maxItems?: number; minGapUnits?: number },
): {
  recommendations: StockGapRecommendation[];
  totalEstimatedUpliftInr: number;
} {
  const minGap = options?.minGapUnits ?? MIN_STOCK_GAP_UNITS;
  const maxItems = options?.maxItems ?? 5;
  const recs: StockGapRecommendation[] = [];

  for (const row of stats) {
    if (row.signalDailyAvg <= 0) continue;
    const rawGap = row.signalDailyAvg * 2 - row.currentStock;
    if (rawGap <= minGap) continue;

    const suggestedOrderQty = Math.ceil(rawGap);
    const estimatedRevenueUpliftInr = Number(
      (suggestedOrderQty * row.sellingPrice).toFixed(2),
    );

    recs.push({
      productId: row.productId,
      productName: row.productName,
      baseUnitLabel: row.baseUnitLabel,
      sellingPrice: row.sellingPrice,
      currentStock: row.currentStock,
      signalDailyAvg: row.signalDailyAvg,
      normalDailyAvg: row.normalDailyAvg,
      correlationMultiplier: row.correlationMultiplier,
      suggestedOrderQty,
      estimatedRevenueUpliftInr,
    });
  }

  recs.sort(
    (a, b) =>
      b.estimatedRevenueUpliftInr - a.estimatedRevenueUpliftInr ||
      b.suggestedOrderQty - a.suggestedOrderQty,
  );

  const top = recs.slice(0, maxItems);
  const totalEstimatedUpliftInr = Number(
    top.reduce((s, r) => s + r.estimatedRevenueUpliftInr, 0).toFixed(2),
  );

  return {
    recommendations: top,
    totalEstimatedUpliftInr,
  };
}
