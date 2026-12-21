import { allocateFefoBatches } from "@/features/counter-sales/service";
import {
  fromPaise,
  toPaise,
  validateSplitAllocationsPaise,
  type NormalizedSplitAllocation,
  type SplitPaymentAllocationInput,
} from "@/features/counter-sales/split-pay";
import type {
  CounterSaleItemRecord,
  CounterSalePaymentMode,
  CounterSalePaymentStatus,
  CounterSaleWithItems,
  FefoAllocationStep,
} from "@/features/counter-sales/types";
import type { ProductCatalogItem } from "@/features/catalog/types";
import {
  computeClearanceUnitPrice,
  validateBatchClearanceEligibility,
  type BatchClearanceOfferRecord,
} from "@/features/health/expiry-rescue";
import type {
  AdjustmentReasonCategory,
  InventoryBatchRecord,
  StockLedgerWithDetails,
} from "@/features/inventory/types";
import { computeKhataSummary } from "@/features/khata/service";
import type {
  CustomerKhataSummary,
  CustomerRecord,
  KhataEntryRecord,
  KhataPaymentMethod,
} from "@/features/khata/types";
import type {
  InvoiceDetailResponse,
  PurchaseInvoiceLineRecord,
  PurchaseInvoiceRecord,
} from "@/features/purchases/types";
import {
  createJudgeDemoSnapshot,
  DEMO_ACTOR_ID,
  DEMO_STORE_ID,
  type StoreWorkspaceSnapshot,
} from "@/lib/demo/judge-preset";
import type { SyncQueueItem } from "@/lib/offline/sync-queue";

const DB_NAME = "gallaflow_offline_db";
const DB_VERSION = 2;
const SNAPSHOT_STORE = "snapshots";
const QUEUE_OBJECT_STORE = "sync_queue";
const SNAPSHOT_LS_PREFIX = "gallaflow_snapshot_v1:";
export const DEMO_MODE_KEY = "gallaflow_demo_mode";

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isBrowser() || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
          db.createObjectStore(SNAPSHOT_STORE, { keyPath: "storeId" });
        }
        if (!db.objectStoreNames.contains(QUEUE_OBJECT_STORE)) {
          const qs = db.createObjectStore(QUEUE_OBJECT_STORE, { keyPath: "id" });
          qs.createIndex("by_store", "storeId", { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readStoreSnapshot(
  storeId: string,
): Promise<StoreWorkspaceSnapshot | null> {
  if (!isBrowser()) return null;

  const db = await openOfflineDb();
  if (db) {
    const fromIdb = await new Promise<StoreWorkspaceSnapshot | null>((resolve) => {
      try {
        const tx = db.transaction(SNAPSHOT_STORE, "readonly");
        const store = tx.objectStore(SNAPSHOT_STORE);
        const req = store.get(storeId);
        req.onsuccess = () =>
          resolve((req.result as StoreWorkspaceSnapshot | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    db.close();
    if (fromIdb) {
      return {
        ...fromIdb,
        clearanceOffers: fromIdb.clearanceOffers ?? [],
      };
    }
  }

  try {
    const raw = window.localStorage.getItem(`${SNAPSHOT_LS_PREFIX}${storeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoreWorkspaceSnapshot;
    return {
      ...parsed,
      clearanceOffers: parsed.clearanceOffers ?? [],
    };
  } catch {
    return null;
  }
}

export async function writeStoreSnapshot(
  snapshot: StoreWorkspaceSnapshot,
): Promise<void> {
  if (!isBrowser()) return;

  try {
    window.localStorage.setItem(
      `${SNAPSHOT_LS_PREFIX}${snapshot.storeId}`,
      JSON.stringify(snapshot),
    );
  } catch {
    // Ignore quota errors on localStorage fallback
  }

  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
      const store = tx.objectStore(SNAPSHOT_STORE);
      store.put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export function isDemoModeEnabled(): boolean {
  if (!isBrowser()) return false;
  try {
    return window.localStorage.getItem(DEMO_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDemoModeEnabled(enabled: boolean): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(DEMO_MODE_KEY, enabled ? "1" : "0");
    document.cookie = `${DEMO_MODE_KEY}=${enabled ? "1" : "0"}; path=/; max-age=2592000; SameSite=Lax`;
  } catch {
    // Ignore storage failures
  }
}

export async function ensureJudgeDemoSnapshot(): Promise<StoreWorkspaceSnapshot> {
  const existing = await readStoreSnapshot(DEMO_STORE_ID);
  if (existing) return existing;
  const fresh = createJudgeDemoSnapshot(new Date(), 0);
  await writeStoreSnapshot(fresh);
  return fresh;
}

export async function resetJudgeDemoSnapshot(): Promise<StoreWorkspaceSnapshot> {
  const existing = await readStoreSnapshot(DEMO_STORE_ID);
  const nextCount = (existing?.demoResetCount ?? 0) + 1;
  const fresh = createJudgeDemoSnapshot(new Date(), nextCount);
  await writeStoreSnapshot(fresh);
  return fresh;
}

export interface QueuedCounterSaleLine {
  productId: string;
  productName: string;
  baseUnitLabel: string;
  unitPrice: number;
  originalUnitPrice?: number;
  discountPerUnit?: number;
  quantityBaseUnits: number;
  clearanceOfferId?: string | null;
  batchId?: string | null;
}

export interface QueuedCounterSalePayload {
  items?: QueuedCounterSaleLine[];
  // Backward-compatible single-item fields
  productId: string;
  productName: string;
  baseUnitLabel: string;
  unitPrice: number;
  quantityBaseUnits: number;
  paymentMode: CounterSalePaymentMode;
  upiMarkedReceived: boolean;
  paymentAllocations?: SplitPaymentAllocationInput[];
  grandTotalPaise?: number;
  customerId: string | null;
  customerName?: string | null;
  saleNumber: string;
}

export interface QueuedKhataPaymentPayload {
  customerId: string;
  customerName: string;
  amount: number;
  paymentMethod: KhataPaymentMethod;
  note: string;
}

export interface QueuedStockAdjustmentPayload {
  productId: string;
  batchId: string;
  reasonCategory: AdjustmentReasonCategory;
  reasonDetail: string;
  quantityDeltaBaseUnits: number;
}

export interface ReceiptBreakdown {
  previousBalance: number;
  deltaAmount: number;
  runningTotal: number;
}

function getSaleLines(payload: QueuedCounterSalePayload): QueuedCounterSaleLine[] {
  if (payload.items && payload.items.length > 0) {
    return payload.items;
  }
  return [
    {
      productId: payload.productId,
      productName: payload.productName,
      baseUnitLabel: payload.baseUnitLabel,
      unitPrice: payload.unitPrice,
      quantityBaseUnits: payload.quantityBaseUnits,
    },
  ];
}

function computePayloadGrandPaise(payload: QueuedCounterSalePayload): number {
  if (typeof payload.grandTotalPaise === "number") {
    return Math.trunc(payload.grandTotalPaise);
  }
  const lines = getSaleLines(payload);
  return lines.reduce(
    (sum, line) => sum + toPaise(line.unitPrice * line.quantityBaseUnits),
    0,
  );
}

function extractKhataCreditRupeesFromSale(
  payload: QueuedCounterSalePayload,
): number {
  if (payload.paymentMode === "KHATA") {
    return fromPaise(computePayloadGrandPaise(payload));
  }
  if (payload.paymentMode === "SPLIT" && payload.paymentAllocations) {
    const khataAlloc = payload.paymentAllocations.find(
      (a) => a.paymentMode === "KHATA",
    );
    return khataAlloc ? fromPaise(khataAlloc.amountPaise) : 0;
  }
  return 0;
}

/**
 * Single-source selector for receipt balances before/after a bill or repayment.
 */
export function deriveReceiptBreakdown(input: {
  previousBalance: number;
  deltaAmount: number;
  entryType: "CREDIT_GIVEN" | "PAYMENT_RECEIVED";
}): ReceiptBreakdown {
  const prev = Number(input.previousBalance.toFixed(2));
  const delta = Number(Math.max(0, input.deltaAmount).toFixed(2));
  const runningTotal =
    input.entryType === "CREDIT_GIVEN"
      ? Number((prev + delta).toFixed(2))
      : Number(Math.max(0, prev - delta).toFixed(2));
  return {
    previousBalance: prev,
    deltaAmount: delta,
    runningTotal,
  };
}

/**
 * Single-source selector computing a customer's Khata summary over
 * `(baseEntries + un-synced queued deltas)` while deduplicating by `idempotency_key`
 * so optimistic state and queue replay never double-count.
 * For SplitPay, only the KHATA allocation is posted to Khata.
 */
export function selectCustomerKhataWithQueue(input: {
  customer: CustomerRecord;
  baseEntries: ReadonlyArray<KhataEntryRecord>;
  queueItems: ReadonlyArray<SyncQueueItem>;
}): CustomerKhataSummary {
  const customerBase = input.baseEntries.filter(
    (entry) => entry.customer_id === input.customer.id,
  );
  const seenKeys = new Set<string>();
  for (const entry of customerBase) {
    if (entry.idempotency_key) {
      seenKeys.add(entry.idempotency_key);
      if (entry.idempotency_key.startsWith("sale:")) {
        seenKeys.add(entry.idempotency_key.slice(5));
      }
    }
  }

  const queuedEntries: KhataEntryRecord[] = [];
  for (const item of input.queueItems) {
    if (item.storeId !== input.customer.store_id) continue;
    if (item.status === "Synced") continue;
    if (seenKeys.has(item.idempotency_key)) continue;

    if (item.kind === "KHATA_PAYMENT") {
      const payload = item.payload as unknown as QueuedKhataPaymentPayload;
      if (payload.customerId !== input.customer.id) continue;
      seenKeys.add(item.idempotency_key);
      queuedEntries.push({
        id: `queued-${item.idempotency_key}`,
        store_id: item.storeId,
        customer_id: payload.customerId,
        entry_type: "PAYMENT_RECEIVED",
        amount: payload.amount,
        reference_order_id: null,
        reference_counter_sale_id: null,
        payment_method: payload.paymentMethod,
        note: `${payload.note || "Counter repayment"} [${item.status}]`,
        actor_profile_id: DEMO_ACTOR_ID,
        idempotency_key: item.idempotency_key,
        created_at: item.createdAtIso,
      });
    } else if (item.kind === "COUNTER_SALE") {
      const payload = item.payload as unknown as QueuedCounterSalePayload;
      if (payload.customerId !== input.customer.id) continue;
      const khataAmount = extractKhataCreditRupeesFromSale(payload);
      if (khataAmount <= 0) continue;

      seenKeys.add(item.idempotency_key);
      queuedEntries.push({
        id: `queued-${item.idempotency_key}`,
        store_id: item.storeId,
        customer_id: payload.customerId,
        entry_type: "CREDIT_GIVEN",
        amount: khataAmount,
        reference_order_id: null,
        reference_counter_sale_id: `queued-${item.idempotency_key}`,
        payment_method: null,
        note:
          payload.paymentMode === "SPLIT"
            ? `SplitPay credit share ${payload.saleNumber} [${item.status}]`
            : `Quick Sale ${payload.saleNumber} [${item.status}]`,
        actor_profile_id: DEMO_ACTOR_ID,
        idempotency_key: item.idempotency_key,
        created_at: item.createdAtIso,
      });
    }
  }

  const combined = [...queuedEntries, ...customerBase].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const totals = computeKhataSummary(combined);

  return {
    customer: input.customer,
    ...totals,
    entries: combined,
  };
}

/**
 * Single-source selector projecting product batch quantities over `(baseProducts + queued deltas)`
 * using deterministic FEFO order and `idempotency_key` deduplication.
 */
export function selectProductsWithQueue(input: {
  baseProducts: ReadonlyArray<ProductCatalogItem>;
  baseSales: ReadonlyArray<CounterSaleWithItems>;
  queueItems: ReadonlyArray<SyncQueueItem>;
}): ProductCatalogItem[] {
  const seenSaleKeys = new Set<string>(
    input.baseSales.map((sale) => sale.idempotency_key),
  );

  const cloned: ProductCatalogItem[] = input.baseProducts.map((product) => ({
    ...product,
    batches: product.batches.map((b) => ({ ...b })),
  }));
  const productById = new Map(cloned.map((p) => [p.id, p]));

  for (const item of input.queueItems) {
    if (item.status === "Synced") continue;
    if (item.kind === "COUNTER_SALE") {
      if (seenSaleKeys.has(item.idempotency_key)) continue;
      seenSaleKeys.add(item.idempotency_key);
      const payload = item.payload as unknown as QueuedCounterSalePayload;
      const lines = getSaleLines(payload);

      for (const line of lines) {
        const product = productById.get(line.productId);
        if (!product) continue;
        try {
          const targetBatches = line.batchId
            ? product.batches.filter((b) => b.id === line.batchId)
            : product.batches;
          const steps = allocateFefoBatches(targetBatches, line.quantityBaseUnits);
          for (const step of steps) {
            const batch = product.batches.find((b) => b.id === step.batchId);
            if (!batch) continue;
            batch.quantity_on_hand = Number(
              Math.max(
                0,
                batch.quantity_on_hand - step.quantityDeductedBaseUnits,
              ).toFixed(3),
            );
            if (batch.quantity_on_hand <= 0) {
              batch.status = "DEPLETED";
            }
          }
        } catch {
          // Ignore if optimistic batch already depleted
        }
      }
    } else if (item.kind === "STOCK_ADJUSTMENT") {
      const payload = item.payload as unknown as QueuedStockAdjustmentPayload;
      const product = productById.get(payload.productId);
      if (!product) continue;
      const batch = product.batches.find((b) => b.id === payload.batchId);
      if (!batch) continue;
      batch.quantity_on_hand = Number(
        Math.max(0, batch.quantity_on_hand + payload.quantityDeltaBaseUnits).toFixed(3),
      );
      batch.status = batch.quantity_on_hand > 0 ? "ACTIVE" : "DEPLETED";
    }
  }

  for (const product of cloned) {
    product.quantityAvailableBaseUnits = Number(
      product.batches
        .filter((b) => b.status === "ACTIVE")
        .reduce((sum, b) => sum + Number(b.quantity_on_hand), 0)
        .toFixed(3),
    );
  }

  return cloned;
}

export function selectSalesWithQueue(input: {
  baseSales: ReadonlyArray<CounterSaleWithItems>;
  queueItems: ReadonlyArray<SyncQueueItem>;
}): CounterSaleWithItems[] {
  const seenKeys = new Set(input.baseSales.map((s) => s.idempotency_key));
  const queuedSales: CounterSaleWithItems[] = [];

  for (const item of input.queueItems) {
    if (item.kind !== "COUNTER_SALE") continue;
    if (item.status === "Synced") continue;
    if (seenKeys.has(item.idempotency_key)) continue;
    seenKeys.add(item.idempotency_key);

    const payload = item.payload as unknown as QueuedCounterSalePayload;
    const lines = getSaleLines(payload);
    const total = fromPaise(computePayloadGrandPaise(payload));

    let paymentStatus: CounterSalePaymentStatus = "CASH_RECEIVED";
    let normalizedAllocs: NormalizedSplitAllocation[] = [];

    if (payload.paymentMode === "SPLIT" && payload.paymentAllocations) {
      const validated = validateSplitAllocationsPaise({
        grandTotalPaise: computePayloadGrandPaise(payload),
        allocations: payload.paymentAllocations,
        customerId: payload.customerId,
      });
      normalizedAllocs = validated.normalized;
      paymentStatus =
        validated.upiPaise > 0
          ? "MERCHANT_MARKED_RECEIVED"
          : validated.khataPaise > 0
            ? "KHATA_RECORDED"
            : "CASH_RECEIVED";
    } else if (payload.paymentMode === "KHATA") {
      paymentStatus = "KHATA_RECORDED";
    } else if (payload.paymentMode === "UPI") {
      paymentStatus = payload.upiMarkedReceived
        ? "MERCHANT_MARKED_RECEIVED"
        : "INITIATED";
    }

    const saleId = `queued-${item.idempotency_key}`;
    queuedSales.push({
      id: saleId,
      store_id: item.storeId,
      sale_number: payload.saleNumber,
      status: "COMPLETED",
      subtotal: total,
      discount_total: 0,
      grand_total: total,
      payment_mode: payload.paymentMode,
      payment_status: paymentStatus,
      payment_allocations: normalizedAllocs,
      customer_id: payload.customerId,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: item.idempotency_key,
      created_at: item.createdAtIso,
      items: lines.map((line, idx) => ({
        id: `queued-item-${item.idempotency_key}-${idx}`,
        store_id: item.storeId,
        counter_sale_id: saleId,
        product_id: line.productId,
        product_name_snapshot: line.productName,
        base_unit_label_snapshot: line.baseUnitLabel,
        quantity_base_units: line.quantityBaseUnits,
        unit_price_snapshot: line.unitPrice,
        original_unit_price_snapshot: line.originalUnitPrice ?? line.unitPrice,
        discount_amount: Number(
          ((line.discountPerUnit ?? 0) * line.quantityBaseUnits).toFixed(2),
        ),
        clearance_offer_id: line.clearanceOfferId ?? null,
        batch_id: line.batchId ?? null,
        line_total: Number((line.unitPrice * line.quantityBaseUnits).toFixed(2)),
        created_at: item.createdAtIso,
      })),
    });
  }

  return [...queuedSales, ...input.baseSales].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
}

/**
 * Applies a confirmed Quick Sale (single-mode or SplitPay, with optional batch-specific
 * Expiry Rescue clearance revalidation) atomically into a local snapshot (idempotent on `idempotencyKey`).
 */
export function applyDemoCounterSale(
  snapshot: StoreWorkspaceSnapshot,
  input: QueuedCounterSalePayload & { idempotencyKey: string },
): {
  snapshot: StoreWorkspaceSnapshot;
  sale: CounterSaleWithItems;
  allocations: FefoAllocationStep[];
  idempotentReplay: boolean;
} {
  const existing = snapshot.sales.find(
    (s) => s.idempotency_key === input.idempotencyKey,
  );
  if (existing) {
    return {
      snapshot,
      sale: existing,
      allocations: [],
      idempotentReplay: true,
    };
  }

  const requestedLines = getSaleLines(input);
  const nowIso = new Date().toISOString();
  const nextProducts = snapshot.products.map((p) => ({
    ...p,
    batches: p.batches.map((b) => ({ ...b })),
  }));
  const allAllocations: FefoAllocationStep[] = [];
  const saleItems: CounterSaleItemRecord[] = [];
  const newLedgerEntries: StockLedgerWithDetails[] = [];
  const saleId = `sale-${input.idempotencyKey}`;

  let originalSubtotalPaise = 0;
  let subtotalPaise = 0;
  let clearanceDiscountPaise = 0;

  for (let idx = 0; idx < requestedLines.length; idx += 1) {
    const reqLine = requestedLines[idx];
    const targetProduct = nextProducts.find((p) => p.id === reqLine.productId);
    if (!targetProduct) {
      throw new Error(`Product ${reqLine.productName} not found in snapshot.`);
    }

    let effectiveUnitPrice = targetProduct.selling_price;
    let targetBatches = targetProduct.batches;

    if (reqLine.clearanceOfferId) {
      const offer = (snapshot.clearanceOffers ?? []).find(
        (o) => o.id === reqLine.clearanceOfferId,
      );
      const targetBatch = targetProduct.batches.find(
        (b) => b.id === (reqLine.batchId ?? offer?.batch_id),
      );
      const check = validateBatchClearanceEligibility({
        product: targetProduct,
        batch: targetBatch,
        offer,
        requestedQuantityBaseUnits: reqLine.quantityBaseUnits,
      });
      if (!check.eligible) {
        throw new Error(check.reason ?? "Clearance offer is no longer eligible.");
      }
      effectiveUnitPrice = check.finalUnitPrice;
      targetBatches = targetBatch ? [targetBatch] : [];
    }

    const lineAllocations = allocateFefoBatches(
      targetBatches,
      reqLine.quantityBaseUnits,
    );

    for (const alloc of lineAllocations) {
      const batch = targetProduct.batches.find((b) => b.id === alloc.batchId);
      if (!batch) continue;
      batch.quantity_on_hand = Number(
        Math.max(0, batch.quantity_on_hand - alloc.quantityDeductedBaseUnits).toFixed(
          3,
        ),
      );
      if (batch.quantity_on_hand <= 0) {
        batch.status = "DEPLETED";
      }
      batch.updated_at = nowIso;

      allAllocations.push(alloc);
      newLedgerEntries.push({
        id: `ledger-${input.idempotencyKey}-${idx}-${alloc.batchId}`,
        store_id: snapshot.storeId,
        product_id: targetProduct.id,
        batch_id: alloc.batchId,
        movement_type: "COUNTER_SALE",
        quantity_delta_base_units: -alloc.quantityDeductedBaseUnits,
        unit_cost: batch.purchase_cost_per_base_unit,
        reference_type: "counter_sale",
        reference_id: saleId,
        reason: reqLine.clearanceOfferId
          ? `Clearance Quick Sale ${input.saleNumber} (FEFO)`
          : `Counter sale ${input.saleNumber} (FEFO)`,
        actor_profile_id: DEMO_ACTOR_ID,
        idempotency_key: `${input.idempotencyKey}:${idx}:${alloc.batchId}`,
        created_at: nowIso,
        productName: targetProduct.name,
        baseUnitLabel: targetProduct.base_unit_label,
        batchKind: alloc.batchKind,
        batchCode: batch.batch_code,
      });
    }

    targetProduct.quantityAvailableBaseUnits = Number(
      targetProduct.batches
        .filter((b) => b.status === "ACTIVE")
        .reduce((sum, b) => sum + b.quantity_on_hand, 0)
        .toFixed(3),
    );
    targetProduct.updated_at = nowIso;

    const lineOrigPaise = toPaise(
      targetProduct.selling_price * reqLine.quantityBaseUnits,
    );
    const lineFinalPaise = toPaise(
      effectiveUnitPrice * reqLine.quantityBaseUnits,
    );
    const lineDiscPaise = Math.max(0, lineOrigPaise - lineFinalPaise);

    originalSubtotalPaise += lineOrigPaise;
    subtotalPaise += lineFinalPaise;
    clearanceDiscountPaise += lineDiscPaise;

    saleItems.push({
      id: `sale-item-${input.idempotencyKey}-${idx}`,
      store_id: snapshot.storeId,
      counter_sale_id: saleId,
      product_id: targetProduct.id,
      product_name_snapshot: targetProduct.name,
      base_unit_label_snapshot: targetProduct.base_unit_label,
      quantity_base_units: reqLine.quantityBaseUnits,
      unit_price_snapshot: effectiveUnitPrice,
      original_unit_price_snapshot: targetProduct.selling_price,
      discount_amount: fromPaise(lineDiscPaise),
      clearance_offer_id: reqLine.clearanceOfferId ?? null,
      batch_id: reqLine.batchId ?? null,
      line_total: fromPaise(lineFinalPaise),
      created_at: nowIso,
    });
  }

  let paymentStatus: CounterSalePaymentStatus = "CASH_RECEIVED";
  let normalizedAllocations: NormalizedSplitAllocation[] = [];
  let khataCreditRupees = 0;

  if (input.paymentMode === "SPLIT") {
    const splitCheck = validateSplitAllocationsPaise({
      grandTotalPaise: subtotalPaise,
      allocations: input.paymentAllocations ?? [],
      customerId: input.customerId,
    });
    if (!splitCheck.valid) {
      throw new Error(splitCheck.errorMessage ?? "Invalid SplitPay allocations.");
    }
    normalizedAllocations = splitCheck.normalized;
    khataCreditRupees = fromPaise(splitCheck.khataPaise);
    paymentStatus =
      splitCheck.upiPaise > 0
        ? "MERCHANT_MARKED_RECEIVED"
        : splitCheck.khataPaise > 0
          ? "KHATA_RECORDED"
          : "CASH_RECEIVED";
  } else if (input.paymentMode === "KHATA") {
    if (!input.customerId) {
      throw new Error("Customer is required for Khata sale.");
    }
    paymentStatus = "KHATA_RECORDED";
    khataCreditRupees = fromPaise(subtotalPaise);
  } else if (input.paymentMode === "UPI") {
    paymentStatus = input.upiMarkedReceived
      ? "MERCHANT_MARKED_RECEIVED"
      : "INITIATED";
  }

  const grandTotal = fromPaise(subtotalPaise);
  const sale: CounterSaleWithItems = {
    id: saleId,
    store_id: snapshot.storeId,
    sale_number: input.saleNumber,
    status: "COMPLETED",
    subtotal: grandTotal,
    original_subtotal: fromPaise(originalSubtotalPaise),
    clearance_discount_total: fromPaise(clearanceDiscountPaise),
    discount_total: 0,
    grand_total: grandTotal,
    payment_mode: input.paymentMode,
    payment_status: paymentStatus,
    payment_allocations: normalizedAllocations,
    customer_id:
      input.paymentMode === "KHATA" || khataCreditRupees > 0
        ? input.customerId
        : null,
    actor_profile_id: DEMO_ACTOR_ID,
    idempotency_key: input.idempotencyKey,
    created_at: nowIso,
    items: saleItems,
  };

  // Post ONLY the credit allocation to Khata atomically
  const nextKhata = [...snapshot.khataEntries];
  if (khataCreditRupees > 0 && input.customerId) {
    nextKhata.unshift({
      id: `khata-${input.idempotencyKey}`,
      store_id: snapshot.storeId,
      customer_id: input.customerId,
      entry_type: "CREDIT_GIVEN",
      amount: khataCreditRupees,
      reference_order_id: null,
      reference_counter_sale_id: saleId,
      payment_method: null,
      note:
        input.paymentMode === "SPLIT"
          ? `SplitPay credit share ${input.saleNumber}`
          : `Quick Sale ${input.saleNumber}`,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: `sale:${input.idempotencyKey}`,
      created_at: nowIso,
    });
  }

  // Update clearance offer status if batch depleted
  const nextOffers = (snapshot.clearanceOffers ?? []).map((offer) => {
    const prod = nextProducts.find((p) => p.id === offer.product_id);
    const batch = prod?.batches.find((b) => b.id === offer.batch_id);
    if (batch && batch.quantity_on_hand <= 0 && offer.status === "ACTIVE") {
      return { ...offer, status: "DEPLETED" as const, updated_at: nowIso };
    }
    return offer;
  });

  return {
    snapshot: {
      ...snapshot,
      products: nextProducts,
      sales: [sale, ...snapshot.sales],
      khataEntries: nextKhata,
      ledger: [...newLedgerEntries, ...snapshot.ledger],
      clearanceOffers: nextOffers,
      updatedAtIso: nowIso,
    },
    sale,
    allocations: allAllocations,
    idempotentReplay: false,
  };
}

/**
 * Approves or pauses a batch-specific Expiry Rescue clearance offer in the local demo snapshot.
 */
export function upsertDemoClearanceOffer(
  snapshot: StoreWorkspaceSnapshot,
  input: {
    productId: string;
    batchId: string;
    discountPercent: number;
    status?: "ACTIVE" | "PAUSED";
  },
): { snapshot: StoreWorkspaceSnapshot; offer: BatchClearanceOfferRecord | null } {
  const product = snapshot.products.find((p) => p.id === input.productId);
  const batch = product?.batches.find((b) => b.id === input.batchId);
  if (!product || !batch) {
    throw new Error("Product batch not found.");
  }

  const nowIso = new Date().toISOString();
  const pausedPrev = (snapshot.clearanceOffers ?? []).map((o) =>
    o.batch_id === batch.id && o.status === "ACTIVE"
      ? { ...o, status: "PAUSED" as const, updated_at: nowIso }
      : o,
  );

  if (input.status === "PAUSED") {
    return {
      snapshot: {
        ...snapshot,
        clearanceOffers: pausedPrev,
        updatedAtIso: nowIso,
      },
      offer: null,
    };
  }

  const offer: BatchClearanceOfferRecord = {
    id: `clearance-${batch.id}-${Date.now()}`,
    store_id: snapshot.storeId,
    product_id: product.id,
    batch_id: batch.id,
    discount_percent: Number(input.discountPercent.toFixed(2)),
    original_unit_price: product.selling_price,
    clearance_unit_price: computeClearanceUnitPrice(
      product.selling_price,
      input.discountPercent,
    ),
    max_quantity_base_units: batch.quantity_on_hand,
    status: "ACTIVE",
    expires_on: batch.expiry_date,
    approved_by_profile_id: DEMO_ACTOR_ID,
    approved_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  };

  return {
    snapshot: {
      ...snapshot,
      clearanceOffers: [offer, ...pausedPrev],
      updatedAtIso: nowIso,
    },
    offer,
  };
}

/**
 * Applies a Khata repayment append-only into a local snapshot (deduplicated by `idempotencyKey`).
 */
export function applyDemoKhataPayment(
  snapshot: StoreWorkspaceSnapshot,
  input: QueuedKhataPaymentPayload & { idempotencyKey: string },
): {
  snapshot: StoreWorkspaceSnapshot;
  summary: CustomerKhataSummary;
  idempotentReplay: boolean;
} {
  const customer = snapshot.customers.find((c) => c.id === input.customerId);
  if (!customer) {
    throw new Error("Customer not found.");
  }

  const existing = snapshot.khataEntries.find(
    (e) => e.idempotency_key === input.idempotencyKey,
  );
  if (existing) {
    const entries = snapshot.khataEntries.filter(
      (e) => e.customer_id === input.customerId,
    );
    return {
      snapshot,
      summary: { customer, ...computeKhataSummary(entries), entries },
      idempotentReplay: true,
    };
  }

  const nowIso = new Date().toISOString();
  const nextEntry: KhataEntryRecord = {
    id: `khata-${input.idempotencyKey}`,
    store_id: snapshot.storeId,
    customer_id: input.customerId,
    entry_type: "PAYMENT_RECEIVED",
    amount: Number(input.amount.toFixed(2)),
    reference_order_id: null,
    reference_counter_sale_id: null,
    payment_method: input.paymentMethod,
    note: input.note || "Counter repayment",
    actor_profile_id: DEMO_ACTOR_ID,
    idempotency_key: input.idempotencyKey,
    created_at: nowIso,
  };

  const nextEntries = [nextEntry, ...snapshot.khataEntries];
  const customerEntries = nextEntries.filter(
    (e) => e.customer_id === input.customerId,
  );
  return {
    snapshot: {
      ...snapshot,
      khataEntries: nextEntries,
      updatedAtIso: nowIso,
    },
    summary: {
      customer,
      ...computeKhataSummary(customerEntries),
      entries: customerEntries,
    },
    idempotentReplay: false,
  };
}

/**
 * Gates invoice confirmation on `NEEDS_REVIEW` conversion completeness and commits verified batches
 * atomically with FEFO expiry tracking into the demo snapshot.
 */
export function applyDemoInvoiceConfirm(
  snapshot: StoreWorkspaceSnapshot,
  input: {
    invoiceId: string;
    lines: PurchaseInvoiceLineRecord[];
    idempotencyKey: string;
  },
): { snapshot: StoreWorkspaceSnapshot; detail: InvoiceDetailResponse } {
  const detail = snapshot.invoiceDetails[input.invoiceId];
  if (!detail) {
    throw new Error("Invoice not found.");
  }
  if (detail.invoice.status === "CONFIRMED") {
    return { snapshot, detail };
  }
  if (detail.invoice.status !== "NEEDS_REVIEW") {
    throw new Error(
      `Invoice status ${detail.invoice.status} cannot be confirmed without NEEDS_REVIEW verification.`,
    );
  }

  for (const line of input.lines) {
    if (
      !line.quantity_purchased ||
      line.quantity_purchased <= 0 ||
      !line.units_per_purchase_unit ||
      line.units_per_purchase_unit <= 0 ||
      !line.base_unit_label
    ) {
      throw new Error(
        `Line ${line.line_number} (${line.raw_description}) requires complete conversion factors before confirmation.`,
      );
    }
  }

  const nowIso = new Date().toISOString();
  const nextProducts = snapshot.products.map((p) => ({
    ...p,
    batches: [...p.batches],
  }));
  const addedLedger: StockLedgerWithDetails[] = [];

  for (const line of input.lines) {
    const qtyBase = Number(
      ((line.quantity_purchased ?? 0) * (line.units_per_purchase_unit ?? 0)).toFixed(3),
    );
    const unitCost =
      line.line_total_payable !== null && qtyBase > 0
        ? Number((line.line_total_payable / qtyBase).toFixed(4))
        : null;

    const targetProduct = nextProducts.find(
      (p) => p.id === line.matched_product_id,
    );
    if (!targetProduct) continue;

    const batchId = `batch-${input.idempotencyKey}-${line.line_number}`;
    const newBatch: InventoryBatchRecord = {
      id: batchId,
      store_id: snapshot.storeId,
      product_id: targetProduct.id,
      batch_kind: "PURCHASE",
      is_default_batch: false,
      batch_code: line.batch_code || `INV-${line.line_number}`,
      manufactured_at: null,
      expiry_date: line.expiry_date || null,
      source_purchase_id: input.invoiceId,
      quantity_received_base_units: qtyBase,
      quantity_on_hand: qtyBase,
      purchase_cost_per_base_unit: unitCost,
      mrp: line.mrp,
      received_at: nowIso,
      status: "ACTIVE",
      created_at: nowIso,
      updated_at: nowIso,
    };

    targetProduct.batches.push(newBatch);
    targetProduct.quantityAvailableBaseUnits = Number(
      targetProduct.batches
        .filter((b) => b.status === "ACTIVE")
        .reduce((sum, b) => sum + b.quantity_on_hand, 0)
        .toFixed(3),
    );

    addedLedger.push({
      id: `ledger-${input.idempotencyKey}-${line.line_number}`,
      store_id: snapshot.storeId,
      product_id: targetProduct.id,
      batch_id: batchId,
      movement_type: "PURCHASE",
      quantity_delta_base_units: qtyBase,
      unit_cost: unitCost,
      reference_type: "purchase_invoice",
      reference_id: input.invoiceId,
      reason: `Confirmed invoice ${detail.invoice.invoice_number ?? input.invoiceId}`,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: `${input.idempotencyKey}:line:${line.line_number}`,
      created_at: nowIso,
      productName: targetProduct.name,
      baseUnitLabel: targetProduct.base_unit_label,
      batchKind: "PURCHASE",
      batchCode: newBatch.batch_code,
    });
  }

  const confirmedInvoice: PurchaseInvoiceRecord = {
    ...detail.invoice,
    status: "CONFIRMED",
    confirmed_at: nowIso,
    updated_at: nowIso,
  };
  const confirmedLines: PurchaseInvoiceLineRecord[] = input.lines.map((line) => {
    const qtyBase = Number(
      ((line.quantity_purchased ?? 0) * (line.units_per_purchase_unit ?? 0)).toFixed(3),
    );
    const unitCost =
      line.line_total_payable !== null && qtyBase > 0
        ? Number((line.line_total_payable / qtyBase).toFixed(4))
        : null;
    return {
      ...line,
      quantity_base_units: qtyBase,
      inventory_cost_per_base_unit: unitCost,
      review_status: "ACCEPTED",
      warnings: [],
    };
  });

  const nextDetail: InvoiceDetailResponse = {
    ...detail,
    invoice: confirmedInvoice,
    lines: confirmedLines,
  };

  return {
    snapshot: {
      ...snapshot,
      products: nextProducts,
      ledger: [...addedLedger, ...snapshot.ledger],
      invoices: snapshot.invoices.map((inv) =>
        inv.id === input.invoiceId ? confirmedInvoice : inv,
      ),
      invoiceDetails: {
        ...snapshot.invoiceDetails,
        [input.invoiceId]: nextDetail,
      },
      updatedAtIso: nowIso,
    },
    detail: nextDetail,
  };
}
