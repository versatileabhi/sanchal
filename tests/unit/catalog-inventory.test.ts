import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  CatalogServiceError,
  createStoreProduct,
} from "@/features/catalog/service";
import {
  computeDerivedAvailability,
  getStoreStockLedger,
  InventoryServiceError,
  reconcileBatchesAgainstLedger,
  recordInventoryAdjustment,
} from "@/features/inventory/service";

describe("Derived availability calculation", () => {
  it("sums only ACTIVE non-expired batches and subtracts reservations", () => {
    const available = computeDerivedAvailability(
      [
        { status: "ACTIVE", expiry_date: null, quantity_on_hand: 6 },
        { status: "ACTIVE", expiry_date: "2026-12-20", quantity_on_hand: 24 },
        { status: "ACTIVE", expiry_date: "2026-12-01", quantity_on_hand: 10 }, // past expiry
        { status: "EXPIRED", expiry_date: null, quantity_on_hand: 5 },
        { status: "RECALLED", expiry_date: "2027-01-10", quantity_on_hand: 12 },
        { status: "DEPLETED", expiry_date: null, quantity_on_hand: 0 },
      ],
      "2026-12-08",
      4,
    );

    expect(available).toBe(26); // 6 + 24 - 4
  });
});

describe("Batch vs stock_ledger reconciliation", () => {
  it("returns zero discrepancies when batch projections match ledger sums", () => {
    const discrepancies = reconcileBatchesAgainstLedger(
      [
        { id: "batch-default", product_id: "prod-1", quantity_on_hand: 3 },
        { id: "batch-purchase", product_id: "prod-1", quantity_on_hand: 48 },
      ],
      [
        { batch_id: "batch-default", quantity_delta_base_units: 5 },
        { batch_id: "batch-default", quantity_delta_base_units: -2 },
        { batch_id: "batch-purchase", quantity_delta_base_units: 48 },
      ],
    );

    expect(discrepancies).toEqual([]);
  });

  it("flags any batch whose quantity_on_hand drifts from ledger delta sum", () => {
    const discrepancies = reconcileBatchesAgainstLedger(
      [{ id: "batch-default", product_id: "prod-1", quantity_on_hand: 10 }],
      [
        { batch_id: "batch-default", quantity_delta_base_units: 5 },
        { batch_id: "batch-default", quantity_delta_base_units: -2 },
      ],
    );

    expect(discrepancies).toEqual([
      {
        batchId: "batch-default",
        productId: "prod-1",
        projectedOnHand: 10,
        ledgerSum: 3,
        discrepancy: 7,
      },
    ]);
  });
});

describe("Catalog product creation with default batch", () => {
  it("validates canonical base unit and invokes create_product_with_default_batch", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: {
        product: { id: "prod-1", name: "Amul Taaza 500 ml" },
        defaultBatch: {
          id: "batch-1",
          batch_kind: "DEFAULT_MANUAL",
          is_default_batch: true,
          quantity_on_hand: 0,
        },
        openingLedgerEntry: null,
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

    await createStoreProduct(fakeClient, "store-1", {
      name: "Amul Taaza 500 ml",
      baseUnitLabel: "packet",
      sellingPrice: 25,
      openingQuantity: 0,
      openingExpiryDate: "2026-12-15",
      aliases: ["ताज़ा दूध"],
      idempotencyKey: "prod-create-1",
    });

    expect(rpcSpy).toHaveBeenCalledWith("create_product_with_default_batch", {
      p_store_id: "store-1",
      p_name: "Amul Taaza 500 ml",
      p_base_unit_label: "packet",
      p_selling_price: 25,
      p_brand: null,
      p_category_id: null,
      p_barcode: null,
      p_default_purchase_unit_label: null,
      p_default_units_per_purchase_unit: null,
      p_mrp: null,
      p_reorder_level: null,
      p_opening_quantity: 0,
      p_opening_expiry_date: "2026-12-15",
      p_aliases: ["ताज़ा दूध"],
      p_idempotency_key: "prod-create-1",
    });
  });

  it("rejects empty base unit without touching RPC", async () => {
    const rpcSpy = vi.fn();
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
      createStoreProduct(fakeClient, "store-1", {
        name: "Sugar 1 kg",
        baseUnitLabel: "",
        sellingPrice: 45,
      }),
    ).rejects.toBeInstanceOf(CatalogServiceError);
    expect(rpcSpy).not.toHaveBeenCalled();
  });
});

describe("Manual inventory adjustments", () => {
  it("requires mandatory reason detail and negative delta for damage/spoilage/breakage", async () => {
    const rpcSpy = vi.fn();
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
      recordInventoryAdjustment(fakeClient, "store-1", {
        productId: "11111111-1111-4111-8111-111111111111",
        reasonCategory: "damage",
        reasonDetail: "",
        quantityDeltaBaseUnits: -2,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", statusCode: 400 });

    await expect(
      recordInventoryAdjustment(fakeClient, "store-1", {
        productId: "11111111-1111-4111-8111-111111111111",
        reasonCategory: "spoilage",
        reasonDetail: "Expired milk packets",
        quantityDeltaBaseUnits: 3, // invalid positive for spoilage
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", statusCode: 400 });

    expect(rpcSpy).not.toHaveBeenCalled();
  });

  it("maps damage reason to DAMAGED movement type and handles INSUFFICIENT_BATCH_STOCK", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "INSUFFICIENT_BATCH_STOCK: cannot go negative" },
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

    let caught: unknown;
    try {
      await recordInventoryAdjustment(fakeClient, "store-1", {
        productId: "11111111-1111-4111-8111-111111111111",
        reasonCategory: "damage",
        reasonDetail: "2 packets torn",
        quantityDeltaBaseUnits: -2,
        idempotencyKey: "adj-1",
      });
    } catch (error) {
      caught = error;
    }

    expect(rpcSpy).toHaveBeenCalledWith("record_inventory_adjustment", {
      p_store_id: "store-1",
      p_product_id: "11111111-1111-4111-8111-111111111111",
      p_movement_type: "DAMAGED",
      p_quantity_delta_base_units: -2,
      p_reason: "damage: 2 packets torn",
      p_batch_id: null,
      p_opening_expiry_date: null,
      p_idempotency_key: "adj-1",
    });
    expect(caught).toBeInstanceOf(InventoryServiceError);
    expect((caught as InventoryServiceError).code).toBe("INSUFFICIENT_STOCK");
    expect((caught as InventoryServiceError).statusCode).toBe(409);
  });
});

describe("Slice 2 SQL migration invariants", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20261208000002_catalog_batches_ledger.sql",
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("enforces non-null batch_id, append-only stock_ledger, and no stored quantity_available", () => {
    expect(sql).toMatch(/batch_id uuid not null/i);
    expect(sql).toMatch(/prevent_stock_ledger_mutation/i);
    expect(sql).toMatch(/before update or delete on public\.stock_ledger/i);
    expect(sql).toMatch(/guard_batch_quantity_projection/i);
    expect(sql).not.toMatch(/quantity_available\s+numeric/i);
    expect(sql).toMatch(/create or replace view public\.product_availability_v/i);
  });

  it("enables RLS on all Slice 2 tables and guards every SECURITY DEFINER RPC", () => {
    for (const table of [
      "categories",
      "products",
      "product_aliases",
      "inventory_batches",
      "stock_ledger",
    ]) {
      expect(sql).toMatch(
        new RegExp(`alter table public\\.${table} enable row level security`, "i"),
      );
    }

    for (const fn of [
      "create_product_with_default_batch",
      "record_inventory_adjustment",
      "get_store_inventory_availability",
      "reconcile_store_batches",
    ]) {
      expect(sql).toMatch(
        new RegExp(
          `function public\\.${fn}[\\s\\S]*security definer[\\s\\S]*set search_path = ''`,
          "i",
        ),
      );
      expect(sql).toMatch(
        new RegExp(`revoke all on function public\\.${fn}[\\s\\S]*from public, anon`, "i"),
      );
    }
  });
});

describe("getStoreStockLedger", () => {
  function createQueryChain<T>(result: { data: T | null; error: unknown }) {
    const chain = {
      select: vi.fn(),
      eq: vi.fn(),
      in: vi.fn(),
      order: vi.fn(),
      limit: vi.fn(),
      gte: vi.fn(),
      lte: vi.fn(),
      returns: vi.fn().mockResolvedValue(result),
    };
    chain.select.mockReturnValue(chain);
    chain.eq.mockReturnValue(chain);
    chain.in.mockReturnValue(chain);
    chain.order.mockReturnValue(chain);
    chain.limit.mockReturnValue(chain);
    chain.gte.mockReturnValue(chain);
    chain.lte.mockReturnValue(chain);
    return chain;
  }

  it("queries flat stock_ledger columns and resolves product and batch metadata separately", async () => {
    const ledgerChain = createQueryChain({
      data: [
        {
          id: "led-1",
          store_id: "store-1",
          product_id: "prod-1",
          batch_id: "batch-1",
          movement_type: "OPENING_STOCK",
          quantity_delta_base_units: 12,
          unit_cost: null,
          reference_type: "MANUAL_ADJUSTMENT",
          reference_id: null,
          reason: "Opening balance",
          actor_profile_id: "user-1",
          idempotency_key: "key-1",
          created_at: "2026-12-08T10:00:00.000Z",
        },
      ],
      error: null,
    });
    const productsChain = createQueryChain({
      data: [{ id: "prod-1", name: "Amul Taaza 500 ml", base_unit_label: "packet" }],
      error: null,
    });
    const batchesChain = createQueryChain({
      data: [{ id: "batch-1", batch_kind: "DEFAULT_MANUAL", batch_code: null }],
      error: null,
    });

    const fromSpy = vi.fn((table: string) => {
      if (table === "stock_ledger") return ledgerChain;
      if (table === "products") return productsChain;
      if (table === "inventory_batches") return batchesChain;
      throw new Error(`Unexpected table ${table}`);
    });

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      from: fromSpy,
    } as unknown as SupabaseClient;

    const entries = await getStoreStockLedger(fakeClient, "store-1");

    expect(ledgerChain.select).toHaveBeenCalledWith(
      "id, store_id, product_id, batch_id, movement_type, quantity_delta_base_units, unit_cost, reference_type, reference_id, reason, actor_profile_id, idempotency_key, created_at",
    );
    expect(ledgerChain.select.mock.calls[0]?.[0]).not.toContain("products (");
    expect(productsChain.eq).toHaveBeenCalledWith("store_id", "store-1");
    expect(productsChain.in).toHaveBeenCalledWith("id", ["prod-1"]);
    expect(batchesChain.eq).toHaveBeenCalledWith("store_id", "store-1");
    expect(batchesChain.in).toHaveBeenCalledWith("id", ["batch-1"]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: "led-1",
      productName: "Amul Taaza 500 ml",
      baseUnitLabel: "packet",
      batchKind: "DEFAULT_MANUAL",
      batchCode: null,
    });
  });

  it("returns an empty array without extra lookup queries when stock_ledger is empty", async () => {
    const ledgerChain = createQueryChain({ data: [], error: null });
    const fromSpy = vi.fn(() => ledgerChain);

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      from: fromSpy,
    } as unknown as SupabaseClient;

    const entries = await getStoreStockLedger(fakeClient, "store-1");

    expect(entries).toEqual([]);
    expect(fromSpy).toHaveBeenCalledTimes(1);
    expect(fromSpy).toHaveBeenCalledWith("stock_ledger");
  });

  it("throws LEDGER_READ_FAILED when stock_ledger query returns an error", async () => {
    const ledgerChain = createQueryChain({
      data: null,
      error: { message: "rls or relation failure" },
    });

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      from: vi.fn(() => ledgerChain),
    } as unknown as SupabaseClient;

    await expect(getStoreStockLedger(fakeClient, "store-1")).rejects.toMatchObject({
      code: "LEDGER_READ_FAILED",
      statusCode: 500,
    });
  });
});
