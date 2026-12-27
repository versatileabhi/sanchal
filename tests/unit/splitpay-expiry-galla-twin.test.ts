import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  toPaise,
  validateSplitAllocationsPaise,
} from "@/features/counter-sales/split-pay";
import {
  computeClearanceUnitPrice,
  computeExpiryRescuePlan,
  validateBatchClearanceEligibility,
} from "@/features/health/expiry-rescue";
import { computeKhataSummary } from "@/features/khata/service";
import { createJudgeDemoSnapshot, DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import {
  applyDemoCounterSale,
  selectCustomerKhataWithQueue,
  upsertDemoClearanceOffer,
} from "@/lib/offline/store-cache";
import {
  computeDiagnosticsMetrics,
  enqueueQueueItemPure,
  processQueueItemsPure,
} from "@/lib/offline/sync-queue";

describe("Feature 1: SplitPay — Integer Paise Validation, UPI Guardrails & Atomic Khata", () => {
  it("validates ₹850 = ₹300 Cash + ₹400 UPI + ₹150 Khata in integer paise", () => {
    const res = validateSplitAllocationsPaise({
      grandTotalPaise: toPaise(850),
      allocations: [
        { paymentMode: "CASH", amountPaise: 30000 },
        { paymentMode: "UPI", amountPaise: 40000, upiMarkedReceived: true },
        { paymentMode: "KHATA", amountPaise: 15000 },
      ],
      customerId: "cust-ramesh-patil",
    });

    expect(res.valid).toBe(true);
    expect(res.remainingPaise).toBe(0);
    expect(res.cashPaise).toBe(30000);
    expect(res.upiPaise).toBe(40000);
    expect(res.khataPaise).toBe(15000);
    expect(res.normalized).toEqual([
      {
        paymentMode: "CASH",
        amountPaise: 30000,
        amount: 300,
        paymentStatus: "CASH_RECEIVED",
      },
      {
        paymentMode: "UPI",
        amountPaise: 40000,
        amount: 400,
        paymentStatus: "MERCHANT_MARKED_RECEIVED",
      },
      {
        paymentMode: "KHATA",
        amountPaise: 15000,
        amount: 150,
        paymentStatus: "KHATA_RECORDED",
      },
    ]);
  });

  it("rejects negative, fractional, mismatched, duplicate-mode, missing-customer, and unconfirmed UPI allocations", () => {
    expect(
      validateSplitAllocationsPaise({
        grandTotalPaise: 85000,
        allocations: [{ paymentMode: "CASH", amountPaise: -100 }],
      }).errorCode,
    ).toBe("INVALID_ALLOCATION_AMOUNT");

    expect(
      validateSplitAllocationsPaise({
        grandTotalPaise: 85000,
        allocations: [{ paymentMode: "CASH", amountPaise: 100.5 }],
      }).errorCode,
    ).toBe("INVALID_ALLOCATION_AMOUNT");

    expect(
      validateSplitAllocationsPaise({
        grandTotalPaise: 85000,
        allocations: [
          { paymentMode: "CASH", amountPaise: 30000 },
          { paymentMode: "CASH", amountPaise: 55000 },
        ],
      }).errorCode,
    ).toBe("DUPLICATE_ALLOCATION_MODE");

    expect(
      validateSplitAllocationsPaise({
        grandTotalPaise: 85000,
        allocations: [{ paymentMode: "CASH", amountPaise: 80000 }],
      }).errorCode,
    ).toBe("ALLOCATION_MISMATCH");

    expect(
      validateSplitAllocationsPaise({
        grandTotalPaise: 85000,
        allocations: [
          { paymentMode: "CASH", amountPaise: 70000 },
          { paymentMode: "KHATA", amountPaise: 15000 },
        ],
        customerId: null,
      }).errorCode,
    ).toBe("CUSTOMER_REQUIRED_FOR_KHATA");

    // UPI allocation unconfirmed -> blocked cleanly
    expect(
      validateSplitAllocationsPaise({
        grandTotalPaise: 85000,
        allocations: [
          { paymentMode: "CASH", amountPaise: 45000 },
          { paymentMode: "UPI", amountPaise: 40000, upiMarkedReceived: false },
        ],
      }).errorCode,
    ).toBe("UPI_CONFIRMATION_REQUIRED");
  });

  it("posts ONLY the ₹150 Khata share to Ramesh Patil (₹620 -> ₹770) and suppresses duplicate replay", () => {
    const anchor = new Date("2026-12-21T10:00:00Z");
    const demo = createJudgeDemoSnapshot(anchor);
    const ramesh = demo.customers.find((c) => c.id === "cust-ramesh-patil")!;

    const initialKhata = computeKhataSummary(
      demo.khataEntries.filter((e) => e.customer_id === ramesh.id),
    );
    expect(initialKhata.derivedBalance).toBe(620);

    const splitItems = [
      {
        productId: "sku-fortune-oil-1l",
        productName: "Fortune Sunlite Refined Oil 1L",
        baseUnitLabel: "pouch",
        unitPrice: 150,
        quantityBaseUnits: 4,
      },
      {
        productId: "sku-kolam-rice-1kg",
        productName: "Wada Kolam Rice 1kg",
        baseUnitLabel: "kg",
        unitPrice: 75,
        quantityBaseUnits: 2,
      },
      {
        productId: "sku-parle-g-250",
        productName: "Parle-G Gold Biscuit 250g",
        baseUnitLabel: "packet",
        unitPrice: 25,
        quantityBaseUnits: 4,
      },
    ];

    const allocations = [
      { paymentMode: "CASH" as const, amountPaise: 30000 },
      {
        paymentMode: "UPI" as const,
        amountPaise: 40000,
        upiMarkedReceived: true,
      },
      { paymentMode: "KHATA" as const, amountPaise: 15000 },
    ];

    const { queue } = enqueueQueueItemPure([], {
      storeId: DEMO_STORE_ID,
      kind: "COUNTER_SALE",
      payload: {
        items: splitItems,
        productId: splitItems[0].productId,
        productName: splitItems[0].productName,
        baseUnitLabel: splitItems[0].baseUnitLabel,
        unitPrice: splitItems[0].unitPrice,
        quantityBaseUnits: splitItems[0].quantityBaseUnits,
        paymentMode: "SPLIT",
        upiMarkedReceived: true,
        paymentAllocations: allocations,
        grandTotalPaise: 85000,
        customerId: ramesh.id,
        saleNumber: "GF-SPLIT-850",
      },
      idempotencyKey: "split-850-key",
    });

    // Optimistic selector shows ₹620 + ₹150 = ₹770
    const optKhata = selectCustomerKhataWithQueue({
      customer: ramesh,
      baseEntries: demo.khataEntries,
      queueItems: queue,
    });
    expect(optKhata.derivedBalance).toBe(770);

    // Apply atomically to snapshot
    const applied = applyDemoCounterSale(demo, {
      items: splitItems,
      productId: splitItems[0].productId,
      productName: splitItems[0].productName,
      baseUnitLabel: splitItems[0].baseUnitLabel,
      unitPrice: splitItems[0].unitPrice,
      quantityBaseUnits: splitItems[0].quantityBaseUnits,
      paymentMode: "SPLIT",
      upiMarkedReceived: true,
      paymentAllocations: allocations,
      grandTotalPaise: 85000,
      customerId: ramesh.id,
      saleNumber: "GF-SPLIT-850",
      idempotencyKey: "split-850-key",
    });

    expect(applied.sale.grand_total).toBe(850);
    expect(applied.sale.payment_mode).toBe("SPLIT");
    expect(applied.sale.payment_allocations).toHaveLength(3);

    // Single-source selector still reports ₹770 (never ₹920!)
    const afterCommit = selectCustomerKhataWithQueue({
      customer: ramesh,
      baseEntries: applied.snapshot.khataEntries,
      queueItems: queue,
    });
    expect(afterCommit.derivedBalance).toBe(770);

    // Idempotent replay with same key produces zero additional Khata/stock writes
    const replay = applyDemoCounterSale(applied.snapshot, {
      items: splitItems,
      productId: splitItems[0].productId,
      productName: splitItems[0].productName,
      baseUnitLabel: splitItems[0].baseUnitLabel,
      unitPrice: splitItems[0].unitPrice,
      quantityBaseUnits: splitItems[0].quantityBaseUnits,
      paymentMode: "SPLIT",
      upiMarkedReceived: true,
      paymentAllocations: allocations,
      grandTotalPaise: 85000,
      customerId: ramesh.id,
      saleNumber: "GF-SPLIT-850",
      idempotencyKey: "split-850-key",
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.snapshot.khataEntries).toHaveLength(
      applied.snapshot.khataEntries.length,
    );
  });
});

describe("Feature 2: Expiry Rescue — Deterministic Pricing, Eligibility & Immutable Sale Discount", () => {
  it("computes deterministic clearance tiers (4–7d -> 5%, 1–3d -> 10–20%) and handles insufficient sales history", () => {
    const anchor = new Date("2026-12-21T10:00:00Z");
    const demo = createJudgeDemoSnapshot(anchor);

    const plan = computeExpiryRescuePlan({
      products: demo.products,
      sales: demo.sales,
      offers: demo.clearanceOffers,
      now: anchor,
      windowDays: 7,
    });

    expect(plan.affectedBatchCount).toBe(2);
    expect(plan.actualClearanceRevenueInr).toBe(0); // Strictly separated from projectedRecoveryInr!
    expect(plan.totalProjectedRecoveryInr).toBeGreaterThan(0);

    const milkRec = plan.recommendations.find(
      (r) => r.batchId === "batch-milk-near-2d",
    )!;
    expect(milkRec.daysRemaining).toBe(2);
    expect(milkRec.insufficientSalesHistory).toBe(false);
    expect(milkRec.suggestedDiscountPercent).toBeGreaterThanOrEqual(10);
    expect(milkRec.suggestedDiscountPercent).toBeLessThanOrEqual(20);
    expect(milkRec.approvedOffer?.discount_percent).toBe(15);

    const butterRec = plan.recommendations.find(
      (r) => r.batchId === "batch-butter-near-5d",
    )!;
    expect(butterRec.daysRemaining).toBe(5);
    expect(butterRec.insufficientSalesHistory).toBe(true);
    expect(butterRec.suggestedDiscountPercent).toBe(5);
    expect(butterRec.suggestedClearancePriceInr).toBe(
      computeClearanceUnitPrice(58, 5),
    );
  });

  it("revalidates batch eligibility at checkout, blocks expired batches, and preserves original/discount/final prices", () => {
    const anchor = new Date("2026-12-21T10:00:00Z");
    vi.useFakeTimers();
    vi.setSystemTime(anchor);
    try {
      const demo = createJudgeDemoSnapshot(anchor);
      const milk = demo.products.find((p) => p.id === "sku-amul-milk-500")!;
      const nearBatch = milk.batches.find((b) => b.id === "batch-milk-near-2d")!;
      const freshBatch = milk.batches.find((b) => b.id === "batch-milk-fresh")!;
      const offer = demo.clearanceOffers[0]!;

      // Unrelated batch cannot receive the clearance discount
      const wrongBatchCheck = validateBatchClearanceEligibility({
        product: milk,
        batch: freshBatch,
        offer,
        requestedQuantityBaseUnits: 2,
        referenceDateIso: "2026-12-21",
      });
      expect(wrongBatchCheck.eligible).toBe(false);

      // Expired batch is strictly rejected
      const expiredCheck = validateBatchClearanceEligibility({
        product: milk,
        batch: nearBatch,
        offer,
        requestedQuantityBaseUnits: 2,
        referenceDateIso: "2026-12-25",
      });
      expect(expiredCheck.eligible).toBe(false);

      // Eligible batch sale preserves originalUnitPrice, discount_amount, final price & tracks actual clearance revenue
      const saleRes = applyDemoCounterSale(demo, {
        items: [
          {
            productId: milk.id,
            productName: milk.name,
            baseUnitLabel: milk.base_unit_label,
            unitPrice: offer.clearance_unit_price,
            originalUnitPrice: milk.selling_price,
            discountPerUnit: Number(
              (milk.selling_price - offer.clearance_unit_price).toFixed(2),
            ),
            quantityBaseUnits: 4,
            clearanceOfferId: offer.id,
            batchId: nearBatch.id,
          },
        ],
        productId: milk.id,
        productName: milk.name,
        baseUnitLabel: milk.base_unit_label,
        unitPrice: offer.clearance_unit_price,
        quantityBaseUnits: 4,
        paymentMode: "CASH",
        upiMarkedReceived: false,
        customerId: null,
        saleNumber: "GF-CLR-1",
        idempotencyKey: "clearance-sale-1",
      });

      expect(saleRes.sale.original_subtotal).toBe(108);
      expect(saleRes.sale.grand_total).toBe(91.8);
      expect(saleRes.sale.clearance_discount_total).toBe(16.2);
      expect(saleRes.sale.items[0]?.original_unit_price_snapshot).toBe(27);
      expect(saleRes.sale.items[0]?.unit_price_snapshot).toBe(22.95);
      expect(saleRes.sale.items[0]?.discount_amount).toBe(16.2);

      const updatedPlan = computeExpiryRescuePlan({
        products: saleRes.snapshot.products,
        sales: saleRes.snapshot.sales,
        offers: saleRes.snapshot.clearanceOffers,
        now: anchor,
      });
      expect(updatedPlan.actualClearanceRevenueInr).toBe(91.8);
      expect(updatedPlan.actualClearanceUnitsSold).toBe(4);

      // Approve butter offer cleanly
      const withButterOffer = upsertDemoClearanceOffer(saleRes.snapshot, {
        productId: "sku-amul-butter-100",
        batchId: "batch-butter-near-5d",
        discountPercent: 5,
        status: "ACTIVE",
      });
      expect(withButterOffer.offer?.clearance_unit_price).toBe(55.1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Feature 3: Galla Twin — Strict 409 Conflict Guard, Synced Metrics & SQL Migration", () => {
  it("flags mismatched/unverified HTTP 409 as Conflict rather than silently marking Synced", async () => {
    const { queue } = enqueueQueueItemPure([], {
      storeId: DEMO_STORE_ID,
      kind: "KHATA_PAYMENT",
      payload: {
        customerId: "cust-ramesh-patil",
        amount: 200,
        paymentMethod: "CASH",
      },
      idempotencyKey: "khata-conflict-key",
    });

    const processed = await processQueueItemsPure(queue, async () => ({
      ok: false,
      statusCode: 409,
      existingTransaction: {
        idempotency_key: "khata-conflict-key",
        amountPaise: 99900, // Mismatched amount!
      },
    }));

    expect(processed[0]?.status).toBe("Conflict");

    const metrics = computeDiagnosticsMetrics({
      queueItems: processed,
      invoiceStatuses: ["NEEDS_REVIEW"],
      latencySamplesMs: [12],
    });
    expect(metrics.unresolvedConflictsCount).toBe(1);
    expect(metrics.syncedCount).toBe(0);
    expect(metrics.queueDepth).toBe(1);
  });

  it("includes safe SplitPay + Expiry Rescue SQL migration with RLS & SECURITY DEFINER guards", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261221000007_splitpay_expiry_rescue.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toMatch(/alter table public\.counter_sale_payments enable row level security/i);
    expect(sql).toMatch(/alter table public\.batch_clearance_offers enable row level security/i);
    expect(sql).toMatch(/function public\.create_counter_sale[\s\S]*security definer[\s\S]*set search_path = ''/i);
    expect(sql).toMatch(/ALLOCATION_MISMATCH/i);
    expect(sql).toMatch(/UPI_CONFIRMATION_REQUIRED/i);
    expect(sql).toMatch(/CLEARANCE_OFFER_INVALID/i);
    expect(sql).toMatch(/revoke all on function public\.create_counter_sale[\s\S]*from public, anon/i);
  });
});
