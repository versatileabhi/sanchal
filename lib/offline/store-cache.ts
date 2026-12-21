import { allocateFefoBatches } from "@/features/counter-sales/service";
import type {
  CounterSalePaymentMode,
  CounterSalePaymentStatus,
  CounterSaleWithItems,
  FefoAllocationStep,
} from "@/features/counter-sales/types";
import type { ProductCatalogItem } from "@/features/catalog/types";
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
const DB_VERSION = 1;
const SNAPSHOT_STORE = "snapshots";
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
    if (fromIdb) return fromIdb;
  }

  try {
    const raw = window.localStorage.getItem(`${SNAPSHOT_LS_PREFIX}${storeId}`);
    if (!raw) return null;
    return JSON.parse(raw) as StoreWorkspaceSnapshot;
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

export interface QueuedCounterSalePayload {
  productId: string;
  productName: string;
  baseUnitLabel: string;
  unitPrice: number;
  quantityBaseUnits: number;
  paymentMode: CounterSalePaymentMode;
  upiMarkedReceived: boolean;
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
 * `(baseEntries + unverified queued deltas)` while deduplicating by `idempotency_key`
 * so optimistic state and queue replay never double-count.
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
    }
  }

  const queuedEntries: KhataEntryRecord[] = [];
  for (const item of input.queueItems) {
    if (item.storeId !== input.customer.store_id) continue;
    if (item.status === "Verified") continue;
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
      if (
        payload.paymentMode !== "KHATA" ||
        payload.customerId !== input.customer.id
      ) {
        continue;
      }
      seenKeys.add(item.idempotency_key);
      const grandTotal = Number(
        (payload.unitPrice * payload.quantityBaseUnits).toFixed(2),
      );
      queuedEntries.push({
        id: `queued-${item.idempotency_key}`,
        store_id: item.storeId,
        customer_id: payload.customerId,
        entry_type: "CREDIT_GIVEN",
        amount: grandTotal,
        reference_order_id: null,
        reference_counter_sale_id: `queued-${item.idempotency_key}`,
        payment_method: null,
        note: `Quick Sale ${payload.saleNumber} [${item.status}]`,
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
    if (item.status === "Verified") continue;
    if (item.kind === "COUNTER_SALE") {
      if (seenSaleKeys.has(item.idempotency_key)) continue;
      seenSaleKeys.add(item.idempotency_key);
      const payload = item.payload as unknown as QueuedCounterSalePayload;
      const product = productById.get(payload.productId);
      if (!product) continue;

      try {
        const steps = allocateFefoBatches(
          product.batches,
          payload.quantityBaseUnits,
        );
        for (const step of steps) {
          const batch = product.batches.find((b) => b.id === step.batchId);
          if (!batch) continue;
          batch.quantity_on_hand = Number(
            Math.max(0, batch.quantity_on_hand - step.quantityDeductedBaseUnits).toFixed(3),
          );
          if (batch.quantity_on_hand <= 0) {
            batch.status = "DEPLETED";
          }
        }
      } catch {
        // Ignore if optimistic batch already depleted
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
    if (item.status === "Verified") continue;
    if (seenKeys.has(item.idempotency_key)) continue;
    seenKeys.add(item.idempotency_key);

    const payload = item.payload as unknown as QueuedCounterSalePayload;
    const total = Number(
      (payload.unitPrice * payload.quantityBaseUnits).toFixed(2),
    );
    const paymentStatus: CounterSalePaymentStatus =
      payload.paymentMode === "CASH"
        ? "CASH_RECEIVED"
        : payload.paymentMode === "KHATA"
          ? "KHATA_RECORDED"
          : payload.upiMarkedReceived
            ? "MERCHANT_MARKED_RECEIVED"
            : "INITIATED";

    queuedSales.push({
      id: `queued-${item.idempotency_key}`,
      store_id: item.storeId,
      sale_number: payload.saleNumber,
      status: "COMPLETED",
      subtotal: total,
      discount_total: 0,
      grand_total: total,
      payment_mode: payload.paymentMode,
      payment_status: paymentStatus,
      customer_id: payload.customerId,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: item.idempotency_key,
      created_at: item.createdAtIso,
      items: [
        {
          id: `queued-item-${item.idempotency_key}`,
          store_id: item.storeId,
          counter_sale_id: `queued-${item.idempotency_key}`,
          product_id: payload.productId,
          product_name_snapshot: payload.productName,
          base_unit_label_snapshot: payload.baseUnitLabel,
          quantity_base_units: payload.quantityBaseUnits,
          unit_price_snapshot: payload.unitPrice,
          line_total: total,
          created_at: item.createdAtIso,
        },
      ],
    });
  }

  return [...queuedSales, ...input.baseSales].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
}

/**
 * Applies a confirmed Quick Sale atomically into a local snapshot (idempotent on `idempotencyKey`).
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

  const productIndex = snapshot.products.findIndex(
    (p) => p.id === input.productId,
  );
  if (productIndex === -1) {
    throw new Error("Product not found in demo snapshot.");
  }

  const targetProduct = snapshot.products[productIndex];
  const allocations = allocateFefoBatches(
    targetProduct.batches,
    input.quantityBaseUnits,
  );

  const nowIso = new Date().toISOString();
  const updatedBatches = targetProduct.batches.map((batch) => {
    const alloc = allocations.find((a) => a.batchId === batch.id);
    if (!alloc) return batch;
    const nextQty = Number(
      Math.max(0, batch.quantity_on_hand - alloc.quantityDeductedBaseUnits).toFixed(3),
    );
    return {
      ...batch,
      quantity_on_hand: nextQty,
      status: nextQty > 0 ? ("ACTIVE" as const) : ("DEPLETED" as const),
      updated_at: nowIso,
    };
  });

  const updatedProduct: ProductCatalogItem = {
    ...targetProduct,
    batches: updatedBatches,
    quantityAvailableBaseUnits: Number(
      updatedBatches
        .filter((b) => b.status === "ACTIVE")
        .reduce((sum, b) => sum + b.quantity_on_hand, 0)
        .toFixed(3),
    ),
    updated_at: nowIso,
  };

  const nextProducts = [...snapshot.products];
  nextProducts[productIndex] = updatedProduct;

  const total = Number((input.unitPrice * input.quantityBaseUnits).toFixed(2));
  const paymentStatus: CounterSalePaymentStatus =
    input.paymentMode === "CASH"
      ? "CASH_RECEIVED"
      : input.paymentMode === "KHATA"
        ? "KHATA_RECORDED"
        : input.upiMarkedReceived
          ? "MERCHANT_MARKED_RECEIVED"
          : "INITIATED";

  const saleId = `sale-${input.idempotencyKey}`;
  const sale: CounterSaleWithItems = {
    id: saleId,
    store_id: snapshot.storeId,
    sale_number: input.saleNumber,
    status: "COMPLETED",
    subtotal: total,
    discount_total: 0,
    grand_total: total,
    payment_mode: input.paymentMode,
    payment_status: paymentStatus,
    customer_id: input.customerId,
    actor_profile_id: DEMO_ACTOR_ID,
    idempotency_key: input.idempotencyKey,
    created_at: nowIso,
    items: [
      {
        id: `sale-item-${input.idempotencyKey}`,
        store_id: snapshot.storeId,
        counter_sale_id: saleId,
        product_id: input.productId,
        product_name_snapshot: input.productName,
        base_unit_label_snapshot: input.baseUnitLabel,
        quantity_base_units: input.quantityBaseUnits,
        unit_price_snapshot: input.unitPrice,
        line_total: total,
        created_at: nowIso,
      },
    ],
  };

  const nextKhata = [...snapshot.khataEntries];
  if (input.paymentMode === "KHATA" && input.customerId) {
    nextKhata.unshift({
      id: `khata-${input.idempotencyKey}`,
      store_id: snapshot.storeId,
      customer_id: input.customerId,
      entry_type: "CREDIT_GIVEN",
      amount: total,
      reference_order_id: null,
      reference_counter_sale_id: saleId,
      payment_method: null,
      note: `Quick Sale ${input.saleNumber}`,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: input.idempotencyKey,
      created_at: nowIso,
    });
  }

  const newLedgerEntries: StockLedgerWithDetails[] = allocations.map((step, idx) => ({
    id: `ledger-${input.idempotencyKey}-${idx}`,
    store_id: snapshot.storeId,
    product_id: input.productId,
    batch_id: step.batchId,
    movement_type: "COUNTER_SALE",
    quantity_delta_base_units: -step.quantityDeductedBaseUnits,
    unit_cost: null,
    reference_type: "counter_sale",
    reference_id: saleId,
    reason: `Counter sale ${input.saleNumber} (FEFO)`,
    actor_profile_id: DEMO_ACTOR_ID,
    idempotency_key: `${input.idempotencyKey}:${step.batchId}`,
    created_at: nowIso,
    productName: input.productName,
    baseUnitLabel: input.baseUnitLabel,
    batchKind: step.batchKind,
    batchCode: null,
  }));

  return {
    snapshot: {
      ...snapshot,
      products: nextProducts,
      sales: [sale, ...snapshot.sales],
      khataEntries: nextKhata,
      ledger: [...newLedgerEntries, ...snapshot.ledger],
      updatedAtIso: nowIso,
    },
    sale,
    allocations,
    idempotentReplay: false,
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
