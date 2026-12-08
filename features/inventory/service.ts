import type { SupabaseClient } from "@supabase/supabase-js";
import {
  inventoryAdjustmentSchema,
  resolveAdjustmentMovementType,
  type InventoryAdjustmentInput,
} from "./schemas";
import type {
  BatchKind,
  BatchReconciliationDiscrepancy,
  InventoryBatchRecord,
  ProductAvailabilitySummary,
  StockLedgerRecord,
  StockLedgerWithDetails,
} from "./types";

export class InventoryServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "InventoryServiceError";
  }
}

function getTodayIsoUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Pure derived availability calculation: sums eligible ACTIVE non-expired
 * batch on-hand quantities minus active reservations (0 in Slice 2).
 */
export function computeDerivedAvailability(
  batches: ReadonlyArray<
    Pick<InventoryBatchRecord, "status" | "expiry_date" | "quantity_on_hand">
  >,
  referenceDateIso = getTodayIsoUtc(),
  activeReservedBaseUnits = 0,
): number {
  let eligibleOnHand = 0;
  for (const batch of batches) {
    if (batch.status !== "ACTIVE") {
      continue;
    }
    if (batch.expiry_date && batch.expiry_date < referenceDateIso) {
      continue;
    }
    eligibleOnHand += Number(batch.quantity_on_hand);
  }

  return Math.max(0, Number((eligibleOnHand - activeReservedBaseUnits).toFixed(3)));
}

/**
 * Pure reconciliation check proving each batch's cached `quantity_on_hand`
 * equals the sum of its append-only `stock_ledger` deltas.
 */
export function reconcileBatchesAgainstLedger(
  batches: ReadonlyArray<
    Pick<InventoryBatchRecord, "id" | "product_id" | "quantity_on_hand">
  >,
  ledgerRows: ReadonlyArray<
    Pick<StockLedgerRecord, "batch_id" | "quantity_delta_base_units">
  >,
): BatchReconciliationDiscrepancy[] {
  const sumByBatch = new Map<string, number>();
  for (const row of ledgerRows) {
    const prev = sumByBatch.get(row.batch_id) ?? 0;
    sumByBatch.set(
      row.batch_id,
      Number((prev + Number(row.quantity_delta_base_units)).toFixed(3)),
    );
  }

  const discrepancies: BatchReconciliationDiscrepancy[] = [];
  for (const batch of batches) {
    const projectedOnHand = Number(Number(batch.quantity_on_hand).toFixed(3));
    const ledgerSum = sumByBatch.get(batch.id) ?? 0;
    const diff = Number((projectedOnHand - ledgerSum).toFixed(3));
    if (diff !== 0) {
      discrepancies.push({
        batchId: batch.id,
        productId: batch.product_id,
        projectedOnHand,
        ledgerSum,
        discrepancy: diff,
      });
    }
  }

  return discrepancies;
}

async function requireAuthenticatedUser(supabase: SupabaseClient) {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new InventoryServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }
  return user;
}

/**
 * Posts an atomic manual stock adjustment via `record_inventory_adjustment` RPC
 * using the caller's user-scoped client.
 */
export async function recordInventoryAdjustment(
  supabase: SupabaseClient,
  storeId: string,
  rawInput: InventoryAdjustmentInput,
) {
  await requireAuthenticatedUser(supabase);

  const parsed = inventoryAdjustmentSchema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    throw new InventoryServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid stock adjustment payload.",
      400,
      fieldErrors,
    );
  }

  const input = parsed.data;
  const movementType = resolveAdjustmentMovementType(
    input.reasonCategory,
    input.movementType,
  );
  const formattedReason = `${input.reasonCategory}: ${input.reasonDetail}`;

  const { data, error } = await supabase.rpc("record_inventory_adjustment", {
    p_store_id: storeId,
    p_product_id: input.productId,
    p_movement_type: movementType,
    p_quantity_delta_base_units: input.quantityDeltaBaseUnits,
    p_reason: formattedReason,
    p_batch_id: input.batchId ?? null,
    p_opening_expiry_date: input.openingExpiryDate || null,
    p_idempotency_key: input.idempotencyKey || null,
  });

  if (error) {
    const msg = error.message ?? "";
    if (msg.includes("INSUFFICIENT_BATCH_STOCK")) {
      throw new InventoryServiceError(
        "INSUFFICIENT_STOCK",
        "Adjustment would drive batch stock below zero.",
        409,
        { quantityDeltaBaseUnits: "Insufficient stock in selected batch." },
      );
    }
    if (msg.includes("BATCH_NOT_FOUND")) {
      throw new InventoryServiceError(
        "BATCH_NOT_FOUND",
        "Target inventory batch was not found for this product.",
        404,
      );
    }
    if (msg.includes("FORBIDDEN")) {
      throw new InventoryServiceError(
        "FORBIDDEN",
        "Active store membership is required to adjust inventory.",
        403,
      );
    }
    if (msg.includes("UNAUTHENTICATED")) {
      throw new InventoryServiceError("UNAUTHENTICATED", "Sign in required.", 401);
    }
    throw new InventoryServiceError(
      "ADJUSTMENT_FAILED",
      "Unable to record inventory adjustment.",
      500,
    );
  }

  return data;
}

interface RawAvailabilityRpcRow {
  product_id: string;
  product_name: string;
  base_unit_label: string;
  selling_price: number | string;
  reorder_level: number | string | null;
  quantity_available_base_units: number | string;
}

/**
 * Returns derived product availability using `get_store_inventory_availability`
 * via the user-scoped client.
 */
export async function getStoreAvailability(
  supabase: SupabaseClient,
  storeId: string,
  productId?: string,
): Promise<ProductAvailabilitySummary[]> {
  await requireAuthenticatedUser(supabase);

  const { data, error } = await supabase.rpc(
    "get_store_inventory_availability",
    {
      p_store_id: storeId,
      p_product_id: productId ?? null,
    },
  );

  if (error) {
    const msg = error.message ?? "";
    if (msg.includes("FORBIDDEN")) {
      throw new InventoryServiceError(
        "FORBIDDEN",
        "Store membership is required to inspect availability.",
        403,
      );
    }
    throw new InventoryServiceError(
      "AVAILABILITY_READ_FAILED",
      "Unable to compute derived stock availability.",
      500,
    );
  }

  return ((data ?? []) as RawAvailabilityRpcRow[]).map((row) => ({
    productId: row.product_id,
    productName: row.product_name,
    baseUnitLabel: row.base_unit_label,
    sellingPrice: Number(row.selling_price),
    reorderLevel: row.reorder_level === null ? null : Number(row.reorder_level),
    quantityAvailableBaseUnits: Number(row.quantity_available_base_units),
  }));
}

interface LedgerProductLookupRow {
  id: string;
  name: string;
  base_unit_label: string;
}

interface LedgerBatchLookupRow {
  id: string;
  batch_kind: BatchKind;
  batch_code: string | null;
}

/**
 * Lists append-only stock_ledger events for a store via user-scoped RLS.
 */
export async function getStoreStockLedger(
  supabase: SupabaseClient,
  storeId: string,
  options: { productId?: string; from?: string; to?: string; limit?: number } = {},
): Promise<StockLedgerWithDetails[]> {
  await requireAuthenticatedUser(supabase);

  let query = supabase
    .from("stock_ledger")
    .select(
      "id, store_id, product_id, batch_id, movement_type, quantity_delta_base_units, unit_cost, reference_type, reference_id, reason, actor_profile_id, idempotency_key, created_at",
    )
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 50);

  if (options.productId) {
    query = query.eq("product_id", options.productId);
  }
  if (options.from) {
    query = query.gte("created_at", options.from);
  }
  if (options.to) {
    query = query.lte("created_at", options.to);
  }

  const { data, error } = await query.returns<StockLedgerRecord[]>();
  if (error) {
    throw new InventoryServiceError(
      "LEDGER_READ_FAILED",
      "Unable to load stock ledger history.",
      500,
    );
  }

  const rows = data ?? [];
  if (rows.length === 0) {
    return [];
  }

  const productIds = Array.from(new Set(rows.map((row) => row.product_id)));
  const batchIds = Array.from(new Set(rows.map((row) => row.batch_id)));

  const [productsResult, batchesResult] = await Promise.all([
    supabase
      .from("products")
      .select("id, name, base_unit_label")
      .eq("store_id", storeId)
      .in("id", productIds)
      .returns<LedgerProductLookupRow[]>(),
    supabase
      .from("inventory_batches")
      .select("id, batch_kind, batch_code")
      .eq("store_id", storeId)
      .in("id", batchIds)
      .returns<LedgerBatchLookupRow[]>(),
  ]);

  if (productsResult.error || batchesResult.error) {
    throw new InventoryServiceError(
      "LEDGER_READ_FAILED",
      "Unable to load stock ledger details.",
      500,
    );
  }

  const productById = new Map<string, LedgerProductLookupRow>();
  for (const product of productsResult.data ?? []) {
    productById.set(product.id, product);
  }

  const batchById = new Map<string, LedgerBatchLookupRow>();
  for (const batch of batchesResult.data ?? []) {
    batchById.set(batch.id, batch);
  }

  return rows.map((row) => {
    const product = productById.get(row.product_id);
    const batch = batchById.get(row.batch_id);

    return {
      id: row.id,
      store_id: row.store_id,
      product_id: row.product_id,
      batch_id: row.batch_id,
      movement_type: row.movement_type,
      quantity_delta_base_units: Number(row.quantity_delta_base_units),
      unit_cost: row.unit_cost === null ? null : Number(row.unit_cost),
      reference_type: row.reference_type,
      reference_id: row.reference_id,
      reason: row.reason,
      actor_profile_id: row.actor_profile_id,
      idempotency_key: row.idempotency_key,
      created_at: row.created_at,
      productName: product?.name ?? "Unknown product",
      baseUnitLabel: product?.base_unit_label ?? "",
      batchKind: batch?.batch_kind ?? "DEFAULT_MANUAL",
      batchCode: batch?.batch_code ?? null,
    };
  });
}
