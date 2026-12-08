import type { SupabaseClient } from "@supabase/supabase-js";
import { listStoreCatalog } from "@/features/catalog/service";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type {
  LowStockProductSignal,
  NearExpiryBatchSignal,
  StoreHealthReport,
} from "./types";

export class HealthServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "HealthServiceError";
  }
}

function getTodayIsoIst(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function addDaysIso(baseIso: string, days: number): string {
  const date = new Date(`${baseIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Pure deterministic two-component Store Health Score:
 * 1. Stock readiness: share of products with configured `reorder_level` meeting threshold.
 * 2. Expiry exposure: share/value of tracked-expiry active stock approaching expiry.
 * Combines 50/50 ONLY when both components have real data; otherwise provisional/incomplete.
 */
export function calculateStoreHealthScore(
  products: ReadonlyArray<ProductCatalogItem>,
  options: { expiryWindowDays?: number; now?: Date } = {},
): StoreHealthReport {
  const now = options.now ?? new Date();
  const expiryWindowDays = Math.max(
    1,
    Math.min(90, Math.round(options.expiryWindowDays ?? 14)),
  );
  const windowStartIso = getTodayIsoIst(now);
  const windowEndIso = addDaysIso(windowStartIso, expiryWindowDays);

  // 1. Stock readiness
  const priorityProducts = products.filter(
    (p) => p.is_active && p.reorder_level !== null,
  );
  const unconfiguredProductCount = products.filter(
    (p) => p.is_active && p.reorder_level === null,
  ).length;

  const lowStockItems: LowStockProductSignal[] = [];
  let readyCount = 0;

  for (const product of priorityProducts) {
    const threshold = Number(product.reorder_level);
    const available = Number(product.quantityAvailableBaseUnits);
    if (available >= threshold) {
      readyCount += 1;
    } else {
      lowStockItems.push({
        productId: product.id,
        productName: product.name,
        baseUnitLabel: product.base_unit_label,
        available,
        reorderLevel: threshold,
      });
    }
  }

  const stockHasData = priorityProducts.length > 0;
  const stockScore = stockHasData
    ? Math.round((readyCount / priorityProducts.length) * 100)
    : null;

  // 2. Expiry exposure (strictly excludes batches with unknown/null expiry_date)
  let trackedBatchCount = 0;
  let untrackedNoExpiryBatchCount = 0;
  let totalTrackedBaseUnits = 0;
  let nearExpiryBaseUnits = 0;
  let totalTrackedValueInr = 0;
  let nearExpiryValueInr = 0;
  const nearExpiryBatches: NearExpiryBatchSignal[] = [];

  for (const product of products) {
    if (!product.is_active) continue;
    for (const batch of product.batches) {
      if (batch.status !== "ACTIVE" || Number(batch.quantity_on_hand) <= 0) {
        continue;
      }
      if (!batch.expiry_date) {
        untrackedNoExpiryBatchCount += 1;
        continue;
      }

      trackedBatchCount += 1;
      const qty = Number(batch.quantity_on_hand);
      const unitValue =
        batch.purchase_cost_per_base_unit ?? product.selling_price ?? 0;
      const valueInr = Number((qty * unitValue).toFixed(2));

      totalTrackedBaseUnits += qty;
      totalTrackedValueInr += valueInr;

      if (batch.expiry_date <= windowEndIso) {
        nearExpiryBaseUnits += qty;
        nearExpiryValueInr += valueInr;
        nearExpiryBatches.push({
          batchId: batch.id,
          productId: product.id,
          productName: product.name,
          batchKind: batch.batch_kind,
          batchCode: batch.batch_code,
          expiryDate: batch.expiry_date,
          daysRemaining: diffDaysIso(windowStartIso, batch.expiry_date),
          quantityOnHand: qty,
          baseUnitLabel: product.base_unit_label,
          estimatedValueInr: valueInr,
        });
      }
    }
  }

  nearExpiryBatches.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  const expiryHasData = trackedBatchCount > 0 && totalTrackedBaseUnits > 0;
  let expiryScore: number | null = null;
  if (expiryHasData) {
    const exposureRatio =
      totalTrackedValueInr > 0
        ? nearExpiryValueInr / totalTrackedValueInr
        : nearExpiryBaseUnits / totalTrackedBaseUnits;
    expiryScore = Math.round(
      Math.max(0, Math.min(100, (1 - exposureRatio) * 100)),
    );
  }

  // Combine 50/50 ONLY when both components have sufficient real data
  const isComplete = stockHasData && expiryHasData;
  let overallScore: number | null = null;
  let status: StoreHealthReport["status"] = "INSUFFICIENT_DATA";

  if (isComplete && stockScore !== null && expiryScore !== null) {
    overallScore = Math.round((stockScore + expiryScore) / 2);
    status = "COMPLETE";
  } else if (stockHasData && stockScore !== null) {
    overallScore = stockScore;
    status = "PROVISIONAL";
  } else if (expiryHasData && expiryScore !== null) {
    overallScore = expiryScore;
    status = "PROVISIONAL";
  }

  const reasons: string[] = [];
  if (stockHasData) {
    reasons.push(
      `Stock readiness: ${readyCount}/${priorityProducts.length} configured priority product(s) meet their reorder threshold.`,
    );
    if (unconfiguredProductCount > 0) {
      reasons.push(
        `${unconfiguredProductCount} product(s) have no reorder_level configured and are excluded rather than guessed.`,
      );
    }
  } else {
    reasons.push(
      "Stock readiness unavailable: no products have a merchant-configured reorder_level yet.",
    );
  }

  if (expiryHasData) {
    reasons.push(
      `Expiry exposure: ${nearExpiryBatches.length} tracked batch(es) (${nearExpiryBaseUnits} base units) expire on or before ${windowEndIso}.`,
    );
    if (untrackedNoExpiryBatchCount > 0) {
      reasons.push(
        `${untrackedNoExpiryBatchCount} active batch(es) have no printed expiry date and are excluded from expiry claims.`,
      );
    }
  } else {
    reasons.push(
      "Expiry exposure unavailable: no active stock batches carry a known expiry date yet.",
    );
  }

  if (!isComplete) {
    reasons.push(
      "Overall score is provisional/incomplete until both priority reorder thresholds and expiry-dated stock batches exist.",
    );
  }

  return {
    status,
    isComplete,
    overallScore,
    expiryWindowDays,
    windowStartIso,
    windowEndIso,
    calculatedAtIso: now.toISOString(),
    disclaimer:
      "Operational inventory signal only—not creditworthiness, solvency, profitability, or a business certification.",
    reasons,
    stockReadiness: {
      hasData: stockHasData,
      score: stockScore,
      configuredPriorityCount: priorityProducts.length,
      readyCount,
      unconfiguredProductCount,
      lowStockItems,
    },
    expiryExposure: {
      hasData: expiryHasData,
      score: expiryScore,
      trackedBatchCount,
      untrackedNoExpiryBatchCount,
      totalTrackedBaseUnits: Number(totalTrackedBaseUnits.toFixed(3)),
      nearExpiryBaseUnits: Number(nearExpiryBaseUnits.toFixed(3)),
      totalTrackedValueInr: Number(totalTrackedValueInr.toFixed(2)),
      nearExpiryValueInr: Number(nearExpiryValueInr.toFixed(2)),
      nearExpiryBatches,
    },
  };
}

/**
 * Computes the two-component Store Health Score using user-scoped RLS data
 * and optionally stores an audit snapshot in `store_health_snapshots`.
 */
export async function getStoreHealthReport(
  supabase: SupabaseClient,
  storeId: string,
  options: { expiryWindowDays?: number; persistSnapshot?: boolean } = {},
): Promise<StoreHealthReport> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    throw new HealthServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }

  const { products } = await listStoreCatalog(supabase, storeId);
  const report = calculateStoreHealthScore(products, {
    expiryWindowDays: options.expiryWindowDays,
  });

  if (options.persistSnapshot) {
    await supabase.from("store_health_snapshots").insert({
      store_id: storeId,
      score: report.overallScore,
      is_complete: report.isComplete,
      stock_readiness_score: report.stockReadiness.score,
      expiry_exposure_score: report.expiryExposure.score,
      reasons: report.reasons,
      window_days: report.expiryWindowDays,
      calculated_at: report.calculatedAtIso,
    });
  }

  return report;
}
