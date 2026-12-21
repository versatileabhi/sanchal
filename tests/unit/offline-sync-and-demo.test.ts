import { describe, expect, it } from "vitest";
import { allocateFefoBatches } from "@/features/counter-sales/service";
import { parseBilingualSaathiAction } from "@/features/copilot/action-parser";
import { createJudgeDemoSnapshot, DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import {
  applyDemoCounterSale,
  applyDemoInvoiceConfirm,
  applyDemoKhataPayment,
  deriveReceiptBreakdown,
  selectCustomerKhataWithQueue,
  selectProductsWithQueue,
} from "@/lib/offline/store-cache";
import {
  computeDiagnosticsMetrics,
  computeRetryDelayMs,
  enqueueQueueItemPure,
  processQueueItemsPure,
} from "@/lib/offline/sync-queue";

describe("Judge Demo preset & relative FEFO offsets", () => {
  it("provides 15 SKUs, 2 near-expiry batches (+2d, +5d), 3 customers, and 1 NEEDS_REVIEW invoice", () => {
    const anchor = new Date("2026-12-21T10:00:00Z");
    const demo = createJudgeDemoSnapshot(anchor, 0);

    expect(demo.products).toHaveLength(15);
    expect(demo.customers).toHaveLength(3);
    expect(demo.invoices).toHaveLength(1);
    expect(demo.invoices[0]?.status).toBe("NEEDS_REVIEW");

    const milk = demo.products.find((p) => p.id === "sku-amul-milk-500");
    const butter = demo.products.find((p) => p.id === "sku-amul-butter-100");
    expect(milk?.batches[0]?.expiry_date).toBe("2026-12-23");
    expect(butter?.batches[0]?.expiry_date).toBe("2026-12-26");

    // FEFO must deduct from +2d near-expiry milk batch first before fresh batch
    const fefo = allocateFefoBatches(milk!.batches, 14, "2026-12-21");
    expect(fefo).toEqual([
      {
        batchId: "batch-milk-near-2d",
        batchKind: "PURCHASE",
        expiryDate: "2026-12-23",
        quantityDeductedBaseUnits: 12,
      },
      {
        batchId: "batch-milk-fresh",
        batchKind: "PURCHASE",
        expiryDate: "2027-01-14",
        quantityDeductedBaseUnits: 2,
      },
    ]);
  });
});

describe("Idempotent offline sync queue, 409/timeout dedup & single-source selectors", () => {
  it("deduplicates repeated enqueues with the same idempotency_key", () => {
    const first = enqueueQueueItemPure([], {
      storeId: DEMO_STORE_ID,
      kind: "KHATA_PAYMENT",
      payload: { customerId: "cust-ramesh-patil", amount: 200 },
      idempotencyKey: "key-123",
      nowMs: 1_000,
    });
    expect(first.deduplicated).toBe(false);
    expect(first.queue).toHaveLength(1);

    const second = enqueueQueueItemPure(first.queue, {
      storeId: DEMO_STORE_ID,
      kind: "KHATA_PAYMENT",
      payload: { customerId: "cust-ramesh-patil", amount: 200 },
      idempotencyKey: "key-123",
      nowMs: 1_050,
    });
    expect(second.deduplicated).toBe(true);
    expect(second.queue).toHaveLength(1);
  });

  it("handles transient timeout retries with bounded jitter and resolves HTTP 409 replay as Verified", async () => {
    const { queue } = enqueueQueueItemPure([], {
      storeId: DEMO_STORE_ID,
      kind: "COUNTER_SALE",
      payload: { productId: "sku-amul-milk-500", quantityBaseUnits: 2 },
      idempotencyKey: "sale-retry-1",
      nowMs: 10_000,
    });

    // Attempt 1: simulated network timeout -> stays Saved Offline with bounded retry delay
    const afterTimeout = await processQueueItemsPure(
      queue,
      async () => {
        throw new Error("ETIMEDOUT");
      },
      { nowMs: 10_000, randomFactor: 0.5 },
    );
    expect(afterTimeout[0]?.status).toBe("Saved Offline");
    expect(afterTimeout[0]?.attemptCount).toBe(1);
    expect(afterTimeout[0]?.nextRetryAtMs).toBe(10_000 + computeRetryDelayMs(1, 0.5));

    // Attempt 2: server returns 409 (already processed for same idempotency_key) -> Verified without duplicate write
    const after409 = await processQueueItemsPure(
      afterTimeout,
      async () => ({ ok: false, statusCode: 409 }),
      { nowMs: 20_000 },
    );
    expect(after409[0]?.status).toBe("Verified");
    expect(after409[0]?.serverConfirmedAtIso).not.toBeNull();
  });

  it("never double-counts Khata or stock when queued item matches base ledger/sales by idempotency_key", () => {
    const demo = createJudgeDemoSnapshot(new Date("2026-12-21T10:00:00Z"));
    const customer = demo.customers[0]!; // Ramesh Patil: 640 credit - 200 paid = 440 due

    // Enqueue a queued repayment of 100
    const { queue } = enqueueQueueItemPure([], {
      storeId: DEMO_STORE_ID,
      kind: "KHATA_PAYMENT",
      payload: {
        customerId: customer.id,
        customerName: customer.display_name,
        amount: 100,
        paymentMethod: "UPI",
        note: "Partial UPI",
      },
      idempotencyKey: "idem-pay-100",
    });

    const optimisticSummary = selectCustomerKhataWithQueue({
      customer,
      baseEntries: demo.khataEntries,
      queueItems: queue,
    });
    expect(optimisticSummary.derivedBalance).toBe(340);

    // Even if baseEntries ALSO contains the committed entry with the same idempotency_key before queue marks Verified,
    // single-source selector deduplicates by idempotency_key and still produces 340 (never 240!).
    const applied = applyDemoKhataPayment(demo, {
      customerId: customer.id,
      customerName: customer.display_name,
      amount: 100,
      paymentMethod: "UPI",
      note: "Partial UPI",
      idempotencyKey: "idem-pay-100",
    });
    const afterCommitSummary = selectCustomerKhataWithQueue({
      customer,
      baseEntries: applied.snapshot.khataEntries,
      queueItems: queue,
    });
    expect(afterCommitSummary.derivedBalance).toBe(340);

    // Same invariant for product stock + counter sale idempotency_key
    const saleQueue = enqueueQueueItemPure([], {
      storeId: DEMO_STORE_ID,
      kind: "COUNTER_SALE",
      payload: {
        productId: "sku-amul-milk-500",
        productName: "Amul Taaza Milk 500ml",
        baseUnitLabel: "packet",
        unitPrice: 27,
        quantityBaseUnits: 4,
        paymentMode: "CASH",
        upiMarkedReceived: false,
        customerId: null,
        saleNumber: "GF-TEST-1",
      },
      idempotencyKey: "idem-sale-4",
    }).queue;

    const milkBefore = demo.products.find((p) => p.id === "sku-amul-milk-500")!;
    expect(milkBefore.quantityAvailableBaseUnits).toBe(30);

    const optProducts = selectProductsWithQueue({
      baseProducts: demo.products,
      baseSales: demo.sales,
      queueItems: saleQueue,
    });
    expect(
      optProducts.find((p) => p.id === "sku-amul-milk-500")?.quantityAvailableBaseUnits,
    ).toBe(26);

    const saleApplied = applyDemoCounterSale(demo, {
      productId: "sku-amul-milk-500",
      productName: "Amul Taaza Milk 500ml",
      baseUnitLabel: "packet",
      unitPrice: 27,
      quantityBaseUnits: 4,
      paymentMode: "CASH",
      upiMarkedReceived: false,
      customerId: null,
      saleNumber: "GF-TEST-1",
      idempotencyKey: "idem-sale-4",
    });
    const dedupedProducts = selectProductsWithQueue({
      baseProducts: saleApplied.snapshot.products,
      baseSales: saleApplied.snapshot.sales,
      queueItems: saleQueue,
    });
    expect(
      dedupedProducts.find((p) => p.id === "sku-amul-milk-500")?.quantityAvailableBaseUnits,
    ).toBe(26);
  });

  it("computes receipt previous/delta/running totals and diagnostics p95 cleanly", () => {
    const receipt = deriveReceiptBreakdown({
      previousBalance: 440,
      deltaAmount: 150,
      entryType: "PAYMENT_RECEIVED",
    });
    expect(receipt).toEqual({
      previousBalance: 440,
      deltaAmount: 150,
      runningTotal: 290,
    });

    const diag = computeDiagnosticsMetrics({
      queueItems: [],
      invoiceStatuses: ["NEEDS_REVIEW", "CONFIRMED"],
      latencySamplesMs: [4, 6, 8, 12, 18, 22, 35, 48, 60, 95],
    });
    expect(diag.needsReviewRatePct).toBe(50);
    expect(diag.p95CheckoutLatencyMs).toBe(95);
  });
});

describe("NEEDS_REVIEW OCR gating & FEFO batch commit", () => {
  it("blocks confirmation while conversion is missing and commits FEFO batches once verified", () => {
    const demo = createJudgeDemoSnapshot(new Date("2026-12-21T10:00:00Z"));
    const invId = demo.invoices[0]!.id;
    const detail = demo.invoiceDetails[invId]!;

    // Line 1 initially has units_per_purchase_unit = null -> must throw
    expect(() =>
      applyDemoInvoiceConfirm(demo, {
        invoiceId: invId,
        lines: detail.lines,
        idempotencyKey: "ocr-confirm-fail",
      }),
    ).toThrow(/conversion factors/i);

    const fixedLines = detail.lines.map((l) =>
      l.line_number === 1
        ? { ...l, units_per_purchase_unit: 24, quantity_base_units: 48 }
        : l.line_number === 2
          ? { ...l, expiry_date: "2027-03-01" }
          : l,
    );

    const committed = applyDemoInvoiceConfirm(demo, {
      invoiceId: invId,
      lines: fixedLines,
      idempotencyKey: "ocr-confirm-ok",
    });
    expect(committed.detail.invoice.status).toBe("CONFIRMED");
    const milk = committed.snapshot.products.find(
      (p) => p.id === "sku-amul-milk-500",
    );
    expect(milk?.quantityAvailableBaseUnits).toBe(30 + 48);
  });
});

describe("Bilingual Galla Saathi undoable action parser", () => {
  it("parses English and Marathi ADD_SALE, RECORD_PAYMENT, and CHECK_FEFO commands", () => {
    const demo = createJudgeDemoSnapshot(new Date("2026-12-21T10:00:00Z"));
    const ctx = { products: demo.products, customers: demo.customers };

    const saleRes = parseBilingualSaathiAction("२ अमूल ताजा दूध कॅश बिल", ctx);
    expect(saleRes.matched).toBe(true);
    expect(saleRes.action?.actionType).toBe("ADD_SALE");
    expect(saleRes.action?.addSale?.productId).toBe("sku-amul-milk-500");
    expect(saleRes.action?.addSale?.quantityBaseUnits).toBe(2);
    expect(saleRes.action?.addSale?.paymentMode).toBe("CASH");

    const payRes = parseBilingualSaathiAction("Ramesh Patil 200 UPI jama", ctx);
    expect(payRes.matched).toBe(true);
    expect(payRes.action?.actionType).toBe("RECORD_PAYMENT");
    expect(payRes.action?.recordPayment?.customerId).toBe("cust-ramesh-patil");
    expect(payRes.action?.recordPayment?.amount).toBe(200);
    expect(payRes.action?.recordPayment?.paymentMethod).toBe("UPI");

    const fefoRes = parseBilingualSaathiAction("Check FEFO Amul Taaza Milk", ctx);
    expect(fefoRes.matched).toBe(true);
    expect(fefoRes.action?.actionType).toBe("CHECK_FEFO");
    expect(fefoRes.action?.checkFefo?.batches[0]?.batchCode).toBe("MILK-EXP-2D");
  });
});
