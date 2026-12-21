import type { SupabaseClient } from "@supabase/supabase-js";
import type { InventoryBatchRecord } from "@/features/inventory/types";
import {
  createCounterSaleSchema,
  type CreateCounterSaleInput,
} from "./schemas";
import type {
  CounterSaleItemRecord,
  CounterSaleRecord,
  CounterSaleWithItems,
  FefoAllocationStep,
  TodayRecordedSalesSummary,
} from "./types";

export class CounterSaleServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "CounterSaleServiceError";
  }
}

function round3(n: number): number {
  return Number(n.toFixed(3));
}

function getTodayIsoIst(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Deterministic FEFO batch allocator mirroring `public.create_counter_sale`:
 * 1. Exclude RECALLED, EXPIRED, DEPLETED, and past-expiry batches.
 * 2. Consume known valid expiry dates ascending (including DEFAULT_MANUAL with opening expiry).
 * 3. Consume no-expiry DEFAULT_MANUAL before no-expiry PURCHASE batches.
 * 4. Consume no-expiry PURCHASE batches by ascending `received_at`.
 */
export function allocateFefoBatches(
  batches: ReadonlyArray<
    Pick<
      InventoryBatchRecord,
      | "id"
      | "batch_kind"
      | "is_default_batch"
      | "expiry_date"
      | "received_at"
      | "quantity_on_hand"
      | "status"
    >
  >,
  requestedQuantityBaseUnits: number,
  referenceDateIso = getTodayIsoIst(),
  activeReservedBaseUnits = 0,
): FefoAllocationStep[] {
  if (!Number.isFinite(requestedQuantityBaseUnits) || requestedQuantityBaseUnits <= 0) {
    throw new CounterSaleServiceError(
      "INVALID_ITEM_QUANTITY",
      "Requested sale quantity must be greater than zero.",
      400,
    );
  }

  const eligible = batches
    .filter((b) => {
      if (b.status !== "ACTIVE") return false;
      if (Number(b.quantity_on_hand) <= 0) return false;
      if (b.expiry_date && b.expiry_date < referenceDateIso) return false;
      return true;
    })
    .sort((a, b) => {
      const aHasExpiry = a.expiry_date !== null;
      const bHasExpiry = b.expiry_date !== null;
      if (aHasExpiry !== bHasExpiry) {
        return aHasExpiry ? -1 : 1;
      }
      if (a.expiry_date && b.expiry_date && a.expiry_date !== b.expiry_date) {
        return a.expiry_date.localeCompare(b.expiry_date);
      }
      if (a.is_default_batch !== b.is_default_batch) {
        return a.is_default_batch ? -1 : 1;
      }
      const receivedCompare = a.received_at.localeCompare(b.received_at);
      if (receivedCompare !== 0) {
        return receivedCompare;
      }
      return a.id.localeCompare(b.id);
    });

  const eligibleOnHand = round3(
    eligible.reduce((sum, b) => sum + Number(b.quantity_on_hand), 0),
  );
  const available = Math.max(0, round3(eligibleOnHand - activeReservedBaseUnits));

  if (available < requestedQuantityBaseUnits) {
    throw new CounterSaleServiceError(
      "INSUFFICIENT_STOCK",
      `Requested ${requestedQuantityBaseUnits}, but only ${available} available after reservations.`,
      409,
    );
  }

  let remaining = round3(requestedQuantityBaseUnits);
  const allocations: FefoAllocationStep[] = [];

  for (const batch of eligible) {
    if (remaining <= 0) break;
    const batchQty = round3(Number(batch.quantity_on_hand));
    const take = round3(Math.min(remaining, batchQty));
    if (take > 0) {
      allocations.push({
        batchId: batch.id,
        batchKind: batch.batch_kind,
        expiryDate: batch.expiry_date,
        quantityDeductedBaseUnits: take,
      });
      remaining = round3(remaining - take);
    }
  }

  return allocations;
}

async function requireAuthenticatedUser(supabase: SupabaseClient) {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new CounterSaleServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }
  return user;
}

/**
 * Confirms an atomic, idempotent Quick Sale via `create_counter_sale` RPC
 * using the caller's user-scoped Supabase client.
 */
export async function createCounterSale(
  supabase: SupabaseClient,
  storeId: string,
  rawInput: CreateCounterSaleInput,
) {
  await requireAuthenticatedUser(supabase);

  const parsed = createCounterSaleSchema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    const isKhataMissingCustomer = parsed.error.issues.some((i) =>
      i.message.includes("CUSTOMER_REQUIRED_FOR_KHATA"),
    );
    throw new CounterSaleServiceError(
      isKhataMissingCustomer ? "CUSTOMER_REQUIRED_FOR_KHATA" : "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid Quick Sale request.",
      400,
      fieldErrors,
    );
  }

  const input = parsed.data;
  const rpcPayload: Record<string, unknown> = {
    p_store_id: storeId,
    p_items: input.items,
    p_payment_mode: input.paymentMode,
    p_upi_marked_received:
      input.paymentMode === "UPI" ? Boolean(input.upiMarkedReceived) : false,
    p_discount_total: input.discountTotal ?? 0,
    p_customer_id:
      input.paymentMode === "KHATA" || input.paymentMode === "SPLIT"
        ? (input.customerId ?? null)
        : null,
    p_idempotency_key: input.idempotencyKey,
  };

  if (input.paymentMode === "SPLIT" && input.paymentAllocations) {
    rpcPayload.p_payment_allocations = input.paymentAllocations;
  }

  const { data, error } = await supabase.rpc("create_counter_sale", rpcPayload);

  if (error) {
    const msg = error.message ?? "";
    if (msg.includes("INSUFFICIENT_STOCK")) {
      throw new CounterSaleServiceError(
        "INSUFFICIENT_STOCK",
        "Requested quantity exceeds available sellable stock.",
        409,
      );
    }
    if (msg.includes("CUSTOMER_REQUIRED_FOR_KHATA")) {
      throw new CounterSaleServiceError(
        "CUSTOMER_REQUIRED_FOR_KHATA",
        "Select a same-store customer for Khata credit sales.",
        400,
        { customerId: "Customer selection is required for Khata." },
      );
    }
    if (msg.includes("CUSTOMER_NOT_FOUND")) {
      throw new CounterSaleServiceError(
        "CUSTOMER_NOT_FOUND",
        "Selected customer does not belong to this store.",
        404,
      );
    }
    if (msg.includes("PRODUCT_NOT_FOUND")) {
      throw new CounterSaleServiceError(
        "PRODUCT_NOT_FOUND",
        "Selected product was not found or is inactive in this store.",
        404,
      );
    }
    if (msg.includes("ALLOCATION_MISMATCH") || msg.includes("INVALID_SPLIT_ALLOCATIONS")) {
      throw new CounterSaleServiceError(
        "ALLOCATION_MISMATCH",
        "SplitPay allocations must equal the bill total in paise.",
        400,
      );
    }
    if (msg.includes("UPI_CONFIRMATION_REQUIRED")) {
      throw new CounterSaleServiceError(
        "UPI_CONFIRMATION_REQUIRED",
        "Mark UPI allocation received at counter before finalizing SplitPay.",
        400,
      );
    }
    if (msg.includes("CLEARANCE_OFFER_INVALID")) {
      throw new CounterSaleServiceError(
        "CLEARANCE_OFFER_INVALID",
        "Selected batch clearance offer is no longer active or eligible.",
        409,
      );
    }
    if (msg.includes("FORBIDDEN")) {
      throw new CounterSaleServiceError(
        "FORBIDDEN",
        "Active store membership is required to record counter sales.",
        403,
      );
    }
    if (msg.includes("UNAUTHENTICATED")) {
      throw new CounterSaleServiceError("UNAUTHENTICATED", "Sign in required.", 401);
    }
    throw new CounterSaleServiceError(
      "COUNTER_SALE_FAILED",
      "Unable to complete Quick Sale.",
      500,
    );
  }

  return data as {
    sale: CounterSaleRecord;
    items: Array<{
      id: string;
      productId: string;
      productName: string;
      baseUnitLabel: string;
      quantityBaseUnits: number;
      unitPrice: number;
      lineTotal: number;
    }>;
    allocations: Array<{
      batchId: string;
      batchKind: string;
      expiryDate: string | null;
      quantityDeductedBaseUnits: number;
      ledgerEntryId: string;
    }>;
    idempotentReplay: boolean;
  };
}

interface RawCounterSaleRow extends CounterSaleRecord {
  counter_sale_items: CounterSaleItemRecord[] | null;
}

/**
 * Lists store counter sales with line-item snapshots via user-scoped RLS.
 */
export async function listCounterSales(
  supabase: SupabaseClient,
  storeId: string,
  options: { from?: string; to?: string; limit?: number } = {},
): Promise<CounterSaleWithItems[]> {
  await requireAuthenticatedUser(supabase);

  let query = supabase
    .from("counter_sales")
    .select(
      "id, store_id, sale_number, status, subtotal, original_subtotal, clearance_discount_total, discount_total, grand_total, payment_mode, payment_status, payment_allocations, customer_id, actor_profile_id, idempotency_key, created_at, counter_sale_items ( id, store_id, counter_sale_id, product_id, product_name_snapshot, base_unit_label_snapshot, quantity_base_units, unit_price_snapshot, original_unit_price_snapshot, discount_amount, clearance_offer_id, batch_id, line_total, created_at )",
    )
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 30);

  if (options.from) {
    query = query.gte("created_at", options.from);
  }
  if (options.to) {
    query = query.lte("created_at", options.to);
  }

  const { data, error } = await query.returns<RawCounterSaleRow[]>();
  if (error) {
    throw new CounterSaleServiceError(
      "COUNTER_SALES_READ_FAILED",
      "Unable to load counter sales.",
      500,
    );
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    store_id: row.store_id,
    sale_number: row.sale_number,
    status: row.status,
    subtotal: Number(row.subtotal),
    original_subtotal:
      row.original_subtotal != null ? Number(row.original_subtotal) : null,
    clearance_discount_total: Number(row.clearance_discount_total ?? 0),
    discount_total: Number(row.discount_total),
    grand_total: Number(row.grand_total),
    payment_mode: row.payment_mode,
    payment_status: row.payment_status,
    payment_allocations: Array.isArray(row.payment_allocations)
      ? row.payment_allocations
      : [],
    customer_id: row.customer_id,
    actor_profile_id: row.actor_profile_id,
    idempotency_key: row.idempotency_key,
    created_at: row.created_at,
    items: (row.counter_sale_items ?? []).map((item) => ({
      ...item,
      quantity_base_units: Number(item.quantity_base_units),
      unit_price_snapshot: Number(item.unit_price_snapshot),
      original_unit_price_snapshot:
        item.original_unit_price_snapshot != null
          ? Number(item.original_unit_price_snapshot)
          : null,
      discount_amount: Number(item.discount_amount ?? 0),
      line_total: Number(item.line_total),
    })),
  }));
}

/**
 * Computes today's GallaFlow-recorded sales in Asia/Kolkata from COMPLETED counter sales.
 */
export async function getTodayRecordedSalesSummary(
  supabase: SupabaseClient,
  storeId: string,
  now = new Date(),
): Promise<TodayRecordedSalesSummary> {
  const istDate = getTodayIsoIst(now);
  const fromIso = `${istDate}T00:00:00+05:30`;
  const toIso = `${istDate}T23:59:59.999+05:30`;

  const sales = await listCounterSales(supabase, storeId, {
    from: fromIso,
    to: toIso,
    limit: 500,
  });

  const completed = sales.filter((s) => s.status === "COMPLETED");
  const totalAmount = Number(
    completed.reduce((sum, s) => sum + Number(s.grand_total), 0).toFixed(2),
  );
  const upiAwaitingVerificationCount = completed.filter(
    (s) =>
      s.payment_mode === "UPI" &&
      (s.payment_status === "INITIATED" ||
        s.payment_status === "MERCHANT_MARKED_RECEIVED"),
  ).length;

  return {
    istDate,
    dateWindowLabel: `${istDate} (Asia/Kolkata)`,
    totalAmount,
    saleCount: completed.length,
    upiAwaitingVerificationCount,
    lastUpdatedIso: now.toISOString(),
  };
}
