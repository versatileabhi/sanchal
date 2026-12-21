import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import type { InventoryBatchRecord } from "@/features/inventory/types";

export interface BatchClearanceOfferRecord {
  id: string;
  store_id: string;
  product_id: string;
  batch_id: string;
  discount_percent: number;
  original_unit_price: number;
  clearance_unit_price: number;
  max_quantity_base_units: number | null;
  status: "ACTIVE" | "PAUSED" | "EXPIRED" | "DEPLETED";
  expires_on: string | null;
  approved_by_profile_id: string;
  approved_at: string;
  created_at: string;
  updated_at: string;
}

export interface ExpiryRescueBatchRecommendation {
  batchId: string;
  productId: string;
  productName: string;
  batchKind: "DEFAULT_MANUAL" | "PURCHASE";
  batchCode: string | null;
  expiryDate: string;
  daysRemaining: number;
  quantityOnHand: number;
  baseUnitLabel: string;
  unitCostInr: number;
  originalUnitPriceInr: number;
  stockCostAtRiskInr: number;
  dailySalesVelocity: number | null;
  insufficientSalesHistory: boolean;
  projectedUnsoldUnits: number;
  projectedUnsoldCostInr: number;
  discountTierLabel: "1-3d Urgent (10–20%)" | "4-7d Early (5%)";
  suggestedDiscountPercent: number;
  suggestedClearancePriceInr: number;
  projectedRecoveryInr: number;
  approvedOffer: BatchClearanceOfferRecord | null;
}

export interface ExpiryRescueSummary {
  windowDays: number;
  referenceDateIso: string;
  affectedBatchCount: number;
  totalUnitsAtRisk: number;
  totalCostAtRiskInr: number;
  totalProjectedRecoveryInr: number;
  actualClearanceRevenueInr: number;
  actualClearanceUnitsSold: number;
  recommendations: ExpiryRescueBatchRecommendation[];
}

export function getTodayIsoIst(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function computeClearanceUnitPrice(
  originalPrice: number,
  discountPercent: number,
): number {
  const clampedDiscount = Math.max(0, Math.min(80, discountPercent));
  const raw = originalPrice * (1 - clampedDiscount / 100);
  return Number(Math.max(0.01, raw).toFixed(2));
}

/**
 * Deterministic discount tier:
 * - 4–7 days remaining -> 5%
 * - 1–3 days remaining (or expiring today, 0 days) -> 10% to 20% scaled by projected unsold ratio
 */
export function suggestExpiryDiscountPercent(input: {
  daysRemaining: number;
  projectedUnsoldUnits: number;
  quantityOnHand: number;
}): { tierLabel: ExpiryRescueBatchRecommendation["discountTierLabel"]; percent: number } {
  if (input.daysRemaining >= 4) {
    return {
      tierLabel: "4-7d Early (5%)",
      percent: 5,
    };
  }

  const ratio =
    input.quantityOnHand > 0
      ? Math.max(0, Math.min(1, input.projectedUnsoldUnits / input.quantityOnHand))
      : 1;
  // Scale 10%..20% cleanly
  const percent = Math.round(10 + ratio * 10);
  return {
    tierLabel: "1-3d Urgent (10–20%)",
    percent: Math.max(10, Math.min(20, percent)),
  };
}

/**
 * Computes historical daily sales velocity per product from COMPLETED counter sales
 * within the lookback window (`lookbackDays`, default 14). Returns null when no sales history exists.
 */
export function computeDailySalesVelocityMap(
  sales: ReadonlyArray<CounterSaleWithItems>,
  now = new Date(),
  lookbackDays = 14,
): Map<string, number> {
  const cutoffMs = now.getTime() - lookbackDays * 86_400_000;
  const totalsByProduct = new Map<string, number>();

  for (const sale of sales) {
    if (sale.status !== "COMPLETED") continue;
    const saleMs = Date.parse(sale.created_at);
    if (!Number.isFinite(saleMs) || saleMs < cutoffMs) continue;
    for (const item of sale.items) {
      totalsByProduct.set(
        item.product_id,
        (totalsByProduct.get(item.product_id) ?? 0) + Number(item.quantity_base_units),
      );
    }
  }

  const velocityMap = new Map<string, number>();
  for (const [productId, totalQty] of totalsByProduct.entries()) {
    if (totalQty > 0) {
      velocityMap.set(productId, Number((totalQty / lookbackDays).toFixed(3)));
    }
  }
  return velocityMap;
}

/**
 * Pure deterministic Expiry Rescue engine.
 * Strictly separates projected recovery from actual clearance revenue, handles
 * insufficient sales history explicitly, and never discounts expired batches.
 */
export function computeExpiryRescuePlan(input: {
  products: ReadonlyArray<ProductCatalogItem>;
  sales: ReadonlyArray<CounterSaleWithItems>;
  offers: ReadonlyArray<BatchClearanceOfferRecord>;
  now?: Date;
  windowDays?: number;
  lookbackDays?: number;
}): ExpiryRescueSummary {
  const now = input.now ?? new Date();
  const windowDays = Math.max(1, Math.min(14, input.windowDays ?? 7));
  const referenceDateIso = getTodayIsoIst(now);
  const velocityMap = computeDailySalesVelocityMap(
    input.sales,
    now,
    input.lookbackDays ?? 14,
  );

  const activeOfferByBatchId = new Map<string, BatchClearanceOfferRecord>();
  for (const offer of input.offers) {
    if (offer.status === "ACTIVE") {
      activeOfferByBatchId.set(offer.batch_id, offer);
    }
  }

  const recommendations: ExpiryRescueBatchRecommendation[] = [];
  let totalUnitsAtRisk = 0;
  let totalCostAtRiskInr = 0;
  let totalProjectedRecoveryInr = 0;

  for (const product of input.products) {
    if (!product.is_active) continue;
    const velocity = velocityMap.get(product.id) ?? null;
    const insufficientSalesHistory = velocity === null;

    for (const batch of product.batches) {
      if (batch.status !== "ACTIVE" || Number(batch.quantity_on_hand) <= 0) {
        continue;
      }
      if (!batch.expiry_date) continue;

      const daysRemaining = diffDaysIso(referenceDateIso, batch.expiry_date);
      // Never suggest clearance for already-expired batches or > windowDays
      if (daysRemaining < 0 || daysRemaining > windowDays) continue;

      const qty = Number(batch.quantity_on_hand);
      const unitCost =
        batch.purchase_cost_per_base_unit !== null &&
        batch.purchase_cost_per_base_unit >= 0
          ? Number(batch.purchase_cost_per_base_unit)
          : Number((product.selling_price * 0.82).toFixed(2));
      const stockCostAtRisk = Number((qty * unitCost).toFixed(2));

      // When sales history is insufficient, assume full batch is at risk of going unsold (conservative)
      const expectedNormalSold =
        velocity !== null ? velocity * Math.max(1, daysRemaining) : 0;
      const projectedUnsoldUnits = Number(
        Math.max(0, qty - expectedNormalSold).toFixed(3),
      );
      const projectedUnsoldCost = Number(
        (projectedUnsoldUnits * unitCost).toFixed(2),
      );

      const suggested = suggestExpiryDiscountPercent({
        daysRemaining,
        projectedUnsoldUnits,
        quantityOnHand: qty,
      });

      const approvedOffer = activeOfferByBatchId.get(batch.id) ?? null;
      const effectiveDiscountPct =
        approvedOffer?.discount_percent ?? suggested.percent;
      const suggestedClearancePrice =
        approvedOffer?.clearance_unit_price ??
        computeClearanceUnitPrice(product.selling_price, effectiveDiscountPct);

      const projectedRecovery = Number(
        (projectedUnsoldUnits * suggestedClearancePrice).toFixed(2),
      );

      totalUnitsAtRisk = Number((totalUnitsAtRisk + qty).toFixed(3));
      totalCostAtRiskInr = Number((totalCostAtRiskInr + stockCostAtRisk).toFixed(2));
      totalProjectedRecoveryInr = Number(
        (totalProjectedRecoveryInr + projectedRecovery).toFixed(2),
      );

      recommendations.push({
        batchId: batch.id,
        productId: product.id,
        productName: product.name,
        batchKind: batch.batch_kind,
        batchCode: batch.batch_code,
        expiryDate: batch.expiry_date,
        daysRemaining,
        quantityOnHand: qty,
        baseUnitLabel: product.base_unit_label,
        unitCostInr: unitCost,
        originalUnitPriceInr: product.selling_price,
        stockCostAtRiskInr: stockCostAtRisk,
        dailySalesVelocity: velocity,
        insufficientSalesHistory,
        projectedUnsoldUnits,
        projectedUnsoldCostInr: projectedUnsoldCost,
        discountTierLabel: suggested.tierLabel,
        suggestedDiscountPercent: suggested.percent,
        suggestedClearancePriceInr: suggestedClearancePrice,
        projectedRecoveryInr: projectedRecovery,
        approvedOffer,
      });
    }
  }

  recommendations.sort((a, b) => a.daysRemaining - b.daysRemaining);

  // Actual clearance revenue from completed sales that applied a batch clearance offer
  let actualClearanceRevenueInr = 0;
  let actualClearanceUnitsSold = 0;
  for (const sale of input.sales) {
    if (sale.status !== "COMPLETED") continue;
    for (const item of sale.items) {
      if (item.clearance_offer_id) {
        actualClearanceRevenueInr += Number(item.line_total);
        actualClearanceUnitsSold += Number(item.quantity_base_units);
      }
    }
  }

  return {
    windowDays,
    referenceDateIso,
    affectedBatchCount: recommendations.length,
    totalUnitsAtRisk,
    totalCostAtRiskInr,
    totalProjectedRecoveryInr,
    actualClearanceRevenueInr: Number(actualClearanceRevenueInr.toFixed(2)),
    actualClearanceUnitsSold: Number(actualClearanceUnitsSold.toFixed(3)),
    recommendations,
  };
}

/**
 * Revalidates batch-specific clearance eligibility at checkout time.
 * Never discounts unrelated batches and rejects expired/depleted/paused offers.
 */
export function validateBatchClearanceEligibility(input: {
  product: ProductCatalogItem;
  batch: InventoryBatchRecord | undefined;
  offer: BatchClearanceOfferRecord | undefined;
  requestedQuantityBaseUnits: number;
  referenceDateIso?: string;
}): {
  eligible: boolean;
  reason?: string;
  originalUnitPrice: number;
  finalUnitPrice: number;
  discountPerUnit: number;
} {
  const todayIso = input.referenceDateIso ?? getTodayIsoIst();

  if (!input.offer || input.offer.status !== "ACTIVE") {
    return {
      eligible: false,
      reason: "Clearance offer is inactive or missing.",
      originalUnitPrice: input.product.selling_price,
      finalUnitPrice: input.product.selling_price,
      discountPerUnit: 0,
    };
  }

  if (
    input.offer.product_id !== input.product.id ||
    !input.batch ||
    input.batch.id !== input.offer.batch_id ||
    input.batch.product_id !== input.product.id
  ) {
    return {
      eligible: false,
      reason: "Clearance offer does not match the selected product batch.",
      originalUnitPrice: input.product.selling_price,
      finalUnitPrice: input.product.selling_price,
      discountPerUnit: 0,
    };
  }

  if (input.batch.status !== "ACTIVE") {
    return {
      eligible: false,
      reason: `Batch ${input.batch.batch_code ?? input.batch.id} is ${input.batch.status} and cannot be sold.`,
      originalUnitPrice: input.product.selling_price,
      finalUnitPrice: input.product.selling_price,
      discountPerUnit: 0,
    };
  }

  if (input.batch.expiry_date && input.batch.expiry_date < todayIso) {
    return {
      eligible: false,
      reason: `Batch ${input.batch.batch_code ?? input.batch.id} expired on ${input.batch.expiry_date} and cannot be sold.`,
      originalUnitPrice: input.product.selling_price,
      finalUnitPrice: input.product.selling_price,
      discountPerUnit: 0,
    };
  }

  if (Number(input.batch.quantity_on_hand) < input.requestedQuantityBaseUnits) {
    return {
      eligible: false,
      reason: `Only ${input.batch.quantity_on_hand} ${input.product.base_unit_label} remaining in clearance batch.`,
      originalUnitPrice: input.product.selling_price,
      finalUnitPrice: input.product.selling_price,
      discountPerUnit: 0,
    };
  }

  const originalUnitPrice = Number(input.product.selling_price);
  const finalUnitPrice = Number(input.offer.clearance_unit_price);
  const discountPerUnit = Number(
    Math.max(0, originalUnitPrice - finalUnitPrice).toFixed(2),
  );

  return {
    eligible: true,
    originalUnitPrice,
    finalUnitPrice,
    discountPerUnit,
  };
}

export async function listStoreClearanceOffers(
  supabase: SupabaseClient,
  storeId: string,
): Promise<BatchClearanceOfferRecord[]> {
  const { data, error } = await supabase
    .from("batch_clearance_offers")
    .select("*")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .returns<BatchClearanceOfferRecord[]>();

  if (error) {
    return [];
  }
  return (data ?? []).map((row) => ({
    ...row,
    discount_percent: Number(row.discount_percent),
    original_unit_price: Number(row.original_unit_price),
    clearance_unit_price: Number(row.clearance_unit_price),
    max_quantity_base_units:
      row.max_quantity_base_units != null
        ? Number(row.max_quantity_base_units)
        : null,
  }));
}
