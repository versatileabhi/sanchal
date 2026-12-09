import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  allocateFefoBatches,
  CounterSaleServiceError,
  createCounterSale,
  getTodayRecordedSalesSummary,
} from "@/features/counter-sales/service";

describe("FEFO batch allocation rules", () => {
  const today = "2026-12-08";

  it("consumes known expiry ascending first (including DEFAULT_MANUAL with expiry), then no-expiry DEFAULT_MANUAL, then no-expiry PURCHASE by received_at", () => {
    const allocations = allocateFefoBatches(
      [
        {
          id: "purchase-no-exp-newer",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          expiry_date: null,
          received_at: "2026-12-05T10:00:00Z",
          quantity_on_hand: 10,
          status: "ACTIVE",
        },
        {
          id: "purchase-no-exp-older",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          expiry_date: null,
          received_at: "2026-12-01T10:00:00Z",
          quantity_on_hand: 4,
          status: "ACTIVE",
        },
        {
          id: "default-no-exp",
          batch_kind: "DEFAULT_MANUAL",
          is_default_batch: true,
          expiry_date: null,
          received_at: "2026-12-07T10:00:00Z",
          quantity_on_hand: 3,
          status: "ACTIVE",
        },
        {
          id: "purchase-exp-late",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          expiry_date: "2026-12-25",
          received_at: "2026-12-02T10:00:00Z",
          quantity_on_hand: 5,
          status: "ACTIVE",
        },
        {
          id: "purchase-exp-early",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          expiry_date: "2026-12-12",
          received_at: "2026-12-06T10:00:00Z",
          quantity_on_hand: 2,
          status: "ACTIVE",
        },
        // Unsellable batches that must be skipped
        {
          id: "expired-by-date",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          expiry_date: "2026-12-01",
          received_at: "2026-11-20T10:00:00Z",
          quantity_on_hand: 20,
          status: "ACTIVE",
        },
        {
          id: "recalled-batch",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          expiry_date: "2026-12-10",
          received_at: "2026-12-01T10:00:00Z",
          quantity_on_hand: 15,
          status: "RECALLED",
        },
      ],
      12,
      today,
      0,
    );

    expect(allocations).toEqual([
      {
        batchId: "purchase-exp-early",
        batchKind: "PURCHASE",
        expiryDate: "2026-12-12",
        quantityDeductedBaseUnits: 2,
      },
      {
        batchId: "purchase-exp-late",
        batchKind: "PURCHASE",
        expiryDate: "2026-12-25",
        quantityDeductedBaseUnits: 5,
      },
      {
        batchId: "default-no-exp",
        batchKind: "DEFAULT_MANUAL",
        expiryDate: null,
        quantityDeductedBaseUnits: 3,
      },
      {
        batchId: "purchase-no-exp-older",
        batchKind: "PURCHASE",
        expiryDate: null,
        quantityDeductedBaseUnits: 2,
      },
    ]);
  });

  it("prioritizes DEFAULT_MANUAL with a known early expiry date ahead of later purchase batches", () => {
    const allocations = allocateFefoBatches(
      [
        {
          id: "purchase-exp-later",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          expiry_date: "2026-12-30",
          received_at: "2026-12-01T10:00:00Z",
          quantity_on_hand: 10,
          status: "ACTIVE",
        },
        {
          id: "default-with-early-exp",
          batch_kind: "DEFAULT_MANUAL",
          is_default_batch: true,
          expiry_date: "2026-12-10",
          received_at: "2026-12-05T10:00:00Z",
          quantity_on_hand: 4,
          status: "ACTIVE",
        },
      ],
      4,
      today,
    );

    expect(allocations[0]?.batchId).toBe("default-with-early-exp");
  });

  it("rejects oversell when active product-level reservations reduce derived availability", () => {
    expect(() =>
      allocateFefoBatches(
        [
          {
            id: "batch-1",
            batch_kind: "DEFAULT_MANUAL",
            is_default_batch: true,
            expiry_date: null,
            received_at: "2026-12-01T10:00:00Z",
            quantity_on_hand: 5,
            status: "ACTIVE",
          },
        ],
        4,
        today,
        2, // 5 - 2 = 3 available < 4 requested
      ),
    ).toThrowError(CounterSaleServiceError);
  });
});

describe("Quick Sale domain service", () => {
  const validProductId = "11111111-1111-4111-8111-111111111111";

  it("rejects KHATA payment mode without customerId without calling RPC, and forwards customerId when provided", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: {
        sale: {
          id: "sale-khata-1",
          sale_number: "QS-20261208-KH1",
          grand_total: 50,
          payment_mode: "KHATA",
          payment_status: "KHATA_RECORDED",
        },
        items: [],
        allocations: [],
        idempotentReplay: false,
      },
      error: null,
    });
    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    await expect(
      createCounterSale(fakeClient, "store-1", {
        items: [{ productId: validProductId, quantityBaseUnits: 1 }],
        paymentMode: "KHATA",
        idempotencyKey: "sale-key-1",
      }),
    ).rejects.toMatchObject({
      code: "CUSTOMER_REQUIRED_FOR_KHATA",
      statusCode: 400,
    });
    expect(rpcSpy).not.toHaveBeenCalled();

    const validCustomerId = "22222222-2222-4222-8222-222222222222";
    const res = await createCounterSale(fakeClient, "store-1", {
      items: [{ productId: validProductId, quantityBaseUnits: 1 }],
      paymentMode: "KHATA",
      customerId: validCustomerId,
      idempotencyKey: "sale-key-2",
    });
    expect(res.sale.payment_status).toBe("KHATA_RECORDED");
    expect(rpcSpy).toHaveBeenCalledWith(
      "create_counter_sale",
      expect.objectContaining({
        p_payment_mode: "KHATA",
        p_customer_id: validCustomerId,
      }),
    );
  });

  it("forwards idempotencyKey and UPI marked-received flag to create_counter_sale RPC", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: {
        sale: {
          id: "sale-1",
          sale_number: "QS-20261208-ABC123",
          grand_total: 50,
          payment_mode: "UPI",
          payment_status: "INITIATED",
        },
        items: [],
        allocations: [],
        idempotentReplay: false,
      },
      error: null,
    });

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    const res = await createCounterSale(fakeClient, "store-1", {
      items: [{ productId: validProductId, quantityBaseUnits: 2 }],
      paymentMode: "UPI",
      upiMarkedReceived: false,
      idempotencyKey: "idem-upi-1",
    });

    expect(rpcSpy).toHaveBeenCalledWith("create_counter_sale", {
      p_store_id: "store-1",
      p_items: [{ productId: validProductId, quantityBaseUnits: 2 }],
      p_payment_mode: "UPI",
      p_upi_marked_received: false,
      p_discount_total: 0,
      p_customer_id: null,
      p_idempotency_key: "idem-upi-1",
    });
    expect(res.sale.payment_status).toBe("INITIATED");
  });

  it("computes IST GallaFlow-recorded sales summary excluding voided sales", async () => {
    const mockQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      lte: vi.fn().mockReturnThis(),
      returns: vi.fn().mockResolvedValue({
        data: [
          {
            id: "s1",
            status: "COMPLETED",
            grand_total: 120.5,
            payment_mode: "CASH",
            payment_status: "CASH_RECEIVED",
            counter_sale_items: [],
          },
          {
            id: "s2",
            status: "COMPLETED",
            grand_total: 79.5,
            payment_mode: "UPI",
            payment_status: "MERCHANT_MARKED_RECEIVED",
            counter_sale_items: [],
          },
          {
            id: "s3",
            status: "VOIDED",
            grand_total: 999,
            payment_mode: "CASH",
            payment_status: "CASH_RECEIVED",
            counter_sale_items: [],
          },
        ],
        error: null,
      }),
    };

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue(mockQuery),
    } as unknown as SupabaseClient;

    const summary = await getTodayRecordedSalesSummary(
      fakeClient,
      "store-1",
      new Date("2026-12-08T17:00:00Z"), // 22:30 IST on 2026-12-08
    );

    expect(summary.istDate).toBe("2026-12-08");
    expect(summary.totalAmount).toBe(200);
    expect(summary.saleCount).toBe(2);
    expect(summary.upiAwaitingVerificationCount).toBe(1);
  });
});

describe("Slice 3 SQL migration invariants", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20261208000003_counter_sales_fefo.sql",
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("enforces RLS, advisory lock idempotency, and FEFO ordering", () => {
    expect(sql).toMatch(/alter table public\.counter_sales enable row level security/i);
    expect(sql).toMatch(/alter table public\.counter_sale_items enable row level security/i);
    expect(sql).toMatch(/function public\.create_counter_sale[\s\S]*security definer[\s\S]*set search_path = ''/i);
    expect(sql).toMatch(/pg_advisory_xact_lock/i);
    expect(sql).toMatch(/\(b\.expiry_date is null\) asc/i);
    expect(sql).toMatch(/b\.is_default_batch desc/i);
    expect(sql).toMatch(/revoke all on function public\.create_counter_sale[\s\S]*from public, anon/i);
  });
});
