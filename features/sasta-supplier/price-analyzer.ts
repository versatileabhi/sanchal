import { groupSupplierNames } from "./supplier-matcher";
import type {
  ProductPriceInsight,
  SupplierPriceComparisonRow,
  SupplierPricePoint,
} from "./types";

const MIN_INVOICES_PER_SUPPLIER_FOR_BEST = 3;

function computeTrend(
  sortedAsc: ReadonlyArray<SupplierPricePoint>,
): { direction: "up" | "down" | "stable"; percent: number } {
  if (sortedAsc.length < 2) {
    return { direction: "stable", percent: 0 };
  }
  const first = sortedAsc[0]!.unitPricePaise;
  const last = sortedAsc[sortedAsc.length - 1]!.unitPricePaise;
  if (first <= 0) return { direction: "stable", percent: 0 };

  const pct = Math.round(((last - first) / first) * 100);
  if (pct >= 2) return { direction: "up", percent: pct };
  if (pct <= -2) return { direction: "down", percent: Math.abs(pct) };
  return { direction: "stable", percent: 0 };
}

/**
 * Analyzes per-product supplier price trends over the lookback window (default 90 days).
 * Enforces >= 3 invoices per supplier before recommending a supplier as ★ BEST.
 */
export function analyzeSupplierPrices(input: {
  points: ReadonlyArray<SupplierPricePoint>;
  windowDays?: number;
  now?: Date;
}): {
  insights: ProductPriceInsight[];
  totalInvoicesAnalyzed: number;
} {
  const now = input.now ?? new Date();
  const windowDays = input.windowDays ?? 90;
  const cutoffMs = now.getTime() - windowDays * 86_400_000;

  const filtered = input.points.filter((pt) => {
    const ms = Date.parse(`${pt.invoiceDate}T00:00:00Z`);
    return !Number.isFinite(ms) || ms >= cutoffMs;
  });

  const supplierGroupMap = groupSupplierNames(filtered.map((p) => p.supplierName));
  const distinctInvoices = new Set<string>();
  for (const pt of filtered) {
    if (pt.sourceInvoiceId) distinctInvoices.add(pt.sourceInvoiceId);
    else distinctInvoices.add(`${pt.supplierName}:${pt.invoiceDate}:${pt.invoiceNumber ?? pt.id}`);
  }

  // Group points by productKey (productId || normalized productName)
  const byProduct = new Map<
    string,
    { productId: string | null; productName: string; pts: SupplierPricePoint[] }
  >();

  for (const pt of filtered) {
    const key = pt.productId ?? pt.productName.toLowerCase().trim();
    let bucket = byProduct.get(key);
    if (!bucket) {
      bucket = {
        productId: pt.productId,
        productName: pt.productName,
        pts: [],
      };
      byProduct.set(key, bucket);
    }
    bucket.pts.push(pt);
  }

  const insights: ProductPriceInsight[] = [];

  for (const [productKey, bucket] of byProduct.entries()) {
    const bySupplier = new Map<
      string,
      { displayName: string; pts: SupplierPricePoint[] }
    >();

    for (const pt of bucket.pts) {
      const grouped = supplierGroupMap.get(pt.supplierName);
      const sKey = grouped?.canonicalKey ?? pt.normalizedSupplierKey;
      const display = grouped?.displayName ?? pt.supplierName;
      let sBucket = bySupplier.get(sKey);
      if (!sBucket) {
        sBucket = { displayName: display, pts: [] };
        bySupplier.set(sKey, sBucket);
      }
      sBucket.pts.push(pt);
    }

    const supplierRows: SupplierPriceComparisonRow[] = [];
    for (const [sKey, sBucket] of bySupplier.entries()) {
      const sortedAsc = [...sBucket.pts].sort((a, b) =>
        a.invoiceDate.localeCompare(b.invoiceDate),
      );
      const invoiceIds = new Set(
        sortedAsc.map((p) => p.sourceInvoiceId ?? `${p.invoiceDate}:${p.invoiceNumber ?? p.id}`),
      );
      const invoiceCount = invoiceIds.size;
      const avgPricePaise = Math.round(
        sortedAsc.reduce((s, p) => s + p.unitPricePaise, 0) / sortedAsc.length,
      );
      const minPricePaise = Math.min(...sortedAsc.map((p) => p.unitPricePaise));
      const maxPricePaise = Math.max(...sortedAsc.map((p) => p.unitPricePaise));
      const lastPricePaise = sortedAsc[sortedAsc.length - 1]!.unitPricePaise;
      const trend = computeTrend(sortedAsc);

      supplierRows.push({
        normalizedSupplierKey: sKey,
        displaySupplierName: sBucket.displayName,
        invoiceCount,
        lastPricePaise,
        avgPricePaise,
        minPricePaise,
        maxPricePaise,
        trendDirection: trend.direction,
        trendPercent: trend.percent,
        isBest: false,
        eligibleForBestComparison: invoiceCount >= MIN_INVOICES_PER_SUPPLIER_FOR_BEST,
      });
    }

    const eligibleRows = supplierRows.filter((r) => r.eligibleForBestComparison);
    let bestSupplierKey: string | null = null;
    if (eligibleRows.length > 0) {
      const sortedBest = [...eligibleRows].sort(
        (a, b) => a.avgPricePaise - b.avgPricePaise,
      );
      bestSupplierKey = sortedBest[0]!.normalizedSupplierKey;
      sortedBest[0]!.isBest = true;
    }

    // Current supplier = supplier on the most recent invoice for this product
    const mostRecentPt = [...bucket.pts].sort((a, b) =>
      b.invoiceDate.localeCompare(a.invoiceDate),
    )[0];
    const currentSupplierKey = mostRecentPt
      ? supplierGroupMap.get(mostRecentPt.supplierName)?.canonicalKey ??
        mostRecentPt.normalizedSupplierKey
      : null;

    const totalQty = bucket.pts.reduce((s, p) => s + Number(p.quantity), 0);
    const months = Math.max(1, windowDays / 30);
    const monthlyVolumeUnits = Number((totalQty / months).toFixed(2));

    supplierRows.sort((a, b) => a.avgPricePaise - b.avgPricePaise);

    insights.push({
      productKey,
      productId: bucket.productId,
      productName: bucket.productName,
      invoiceCountTotal: new Set(
        bucket.pts.map((p) => p.sourceInvoiceId ?? p.id),
      ).size,
      monthlyVolumeUnits,
      currentSupplierKey,
      bestSupplierKey,
      estimatedMonthlySavingsPaise: 0,
      suppliers: supplierRows,
    });
  }

  return {
    insights,
    totalInvoicesAnalyzed: distinctInvoices.size,
  };
}
