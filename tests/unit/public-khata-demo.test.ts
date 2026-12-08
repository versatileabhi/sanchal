import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  computeKhataSummary,
  KhataServiceError,
  recordCustomerKhataPayment,
} from "@/features/khata/service";
import { toPublicProductView } from "@/features/storefront/service";
import {
  assertSafeDemoEnvironment,
  DemoSafetyError,
} from "@/lib/demo/safety";

describe("Sanitised public catalogue projection", () => {
  it("strips purchase cost, batches, expiry dates, reorder thresholds, and Khata fields", () => {
    const projected = toPublicProductView({
      product_id: "p1",
      product_name: "Amul Taaza 500 ml",
      brand: "Amul",
      category_id: "c1",
      category_name: "Dairy",
      base_unit_label: "packet",
      selling_price: 25,
      mrp: 25,
      availability_status: "IN_STOCK",
      // Sensitive fields that must never survive projection
      purchase_cost_per_base_unit: 22.75,
      inventory_batches: [{ id: "b1" }],
      expiry_date: "2026-12-12",
      reorder_level: 10,
      khata_balance: 500,
    });

    expect(projected).toEqual({
      productId: "p1",
      productName: "Amul Taaza 500 ml",
      brand: "Amul",
      categoryId: "c1",
      categoryName: "Dairy",
      baseUnitLabel: "packet",
      sellingPrice: 25,
      mrp: 25,
      availabilityStatus: "IN_STOCK",
    });
    expect("purchase_cost_per_base_unit" in projected).toBe(false);
    expect("inventory_batches" in projected).toBe(false);
    expect("expiry_date" in projected).toBe(false);
    expect("reorder_level" in projected).toBe(false);
    expect("khata_balance" in projected).toBe(false);
  });
});

describe("Minimal Khata derived balance & repayment rules", () => {
  it("derives balance as SUM(CREDIT_GIVEN) - SUM(PAYMENT_RECEIVED)", () => {
    const summary = computeKhataSummary([
      { entry_type: "CREDIT_GIVEN", amount: 150 },
      { entry_type: "CREDIT_GIVEN", amount: 50 },
      { entry_type: "PAYMENT_RECEIVED", amount: 80 },
    ]);

    expect(summary).toEqual({
      totalCredits: 200,
      totalRepayments: 80,
      derivedBalance: 120,
    });
  });

  it("maps OVERPAYMENT_REJECTED to 409 when repayment exceeds balance due", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: null,
      error: {
        message:
          "OVERPAYMENT_REJECTED: Repayment (200) exceeds current outstanding balance (120)",
      },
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
      await recordCustomerKhataPayment(
        fakeClient,
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
        {
          entryType: "PAYMENT_RECEIVED",
          amount: 200,
          paymentMethod: "CASH",
          idempotencyKey: "pay-over-1",
        },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(KhataServiceError);
    expect((caught as KhataServiceError).code).toBe("OVERPAYMENT_REJECTED");
    expect((caught as KhataServiceError).statusCode).toBe(409);
  });
});

describe("Demo seed/reset safety guards", () => {
  it("blocks NODE_ENV=production and unconfirmed remote Supabase URLs", () => {
    expect(() =>
      assertSafeDemoEnvironment({
        nodeEnv: "production",
        appUrl: "http://localhost:3000",
        supabaseUrl: "http://127.0.0.1:54321",
      }),
    ).toThrow(DemoSafetyError);

    expect(() =>
      assertSafeDemoEnvironment({
        nodeEnv: "development",
        appUrl: "https://sanchal.app",
        supabaseUrl: "http://127.0.0.1:54321",
      }),
    ).toThrow(DemoSafetyError);

    expect(() =>
      assertSafeDemoEnvironment({
        nodeEnv: "development",
        appUrl: "http://localhost:3000",
        supabaseUrl: "https://project.supabase.co",
        confirmNonProd: "false",
      }),
    ).toThrow(DemoSafetyError);
  });

  it("allows local development/test environment", () => {
    expect(() =>
      assertSafeDemoEnvironment({
        nodeEnv: "development",
        appUrl: "http://localhost:3000",
        supabaseUrl: "http://127.0.0.1:54321",
      }),
    ).not.toThrow();
  });
});

describe("Slice 6 SQL migration invariants", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20261208000006_public_catalogue_and_khata.sql",
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("enables RLS on customers and khata_entries, enforces immutability, and restricts public RPCs", () => {
    expect(sql).toMatch(/alter table public\.customers enable row level security/i);
    expect(sql).toMatch(/alter table public\.khata_entries enable row level security/i);
    expect(sql).toMatch(/prevent_khata_entry_mutation/i);
    expect(sql).toMatch(/CUSTOMER_REQUIRED_FOR_KHATA/i);
    expect(sql).toMatch(/OVERPAYMENT_REJECTED/i);
    expect(sql).toMatch(
      /function public\.get_public_store_products[\s\S]*security definer[\s\S]*set search_path = ''/i,
    );
    expect(sql).toMatch(
      /function public\.record_khata_payment[\s\S]*security definer[\s\S]*set search_path = ''/i,
    );
    expect(sql).toMatch(
      /revoke all on function public\.record_khata_payment[\s\S]*from public, anon/i,
    );
  });
});
