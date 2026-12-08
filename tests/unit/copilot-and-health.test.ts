import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { ProductCatalogItem } from "@/features/catalog/types";
import {
  ALLOWED_COPILOT_TOOLS,
  classifyCopilotIntent,
  runReadOnlyCopilotQuery,
} from "@/features/copilot/service";
import {
  rankProductCandidates,
  redactQueryForLog,
  toPhoneticKey,
  transliterateDevanagariToLatin,
} from "@/features/copilot/transliteration";
import { calculateStoreHealthScore } from "@/features/health/service";

function makeMockProduct(
  overrides: Partial<ProductCatalogItem> & { id: string; name: string },
): ProductCatalogItem {
  return {
    store_id: "store-1",
    normalized_name: overrides.name.toLowerCase(),
    brand: null,
    category_id: null,
    barcode: null,
    base_unit_label: "packet",
    default_purchase_unit_label: null,
    default_units_per_purchase_unit: null,
    selling_price: 25,
    mrp: 25,
    reorder_level: null,
    is_active: true,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    categoryName: null,
    aliases: [],
    batches: [],
    quantityAvailableBaseUnits: 0,
    ...overrides,
  };
}

describe("Copilot transliteration, redaction & intent classification", () => {
  it("aligns Devanagari and Latin transliterations (Ramesh / रमेश, Taaza / ताज़ा)", () => {
    expect(transliterateDevanagariToLatin("रमेश")).toBe("ramesh");
    expect(toPhoneticKey("रमेश")).toBe(toPhoneticKey("Ramesh"));
    expect(toPhoneticKey("ताज़ा")).toBe(toPhoneticKey("Taaza"));
  });

  it("redacts phone numbers and emails before logging", () => {
    const redacted = redactQueryForLog(
      "Check stock for 9876543210 or owner@kirana.in",
    );
    expect(redacted).not.toContain("9876543210");
    expect(redacted).not.toContain("owner@kirana.in");
    expect(redacted).toContain("[PHONE]");
    expect(redacted).toContain("[EMAIL]");
  });

  it("classifies Marathi, Hindi, English, and code-mixed queries into allowlisted read tools only", () => {
    expect(ALLOWED_COPILOT_TOOLS).toEqual([
      "get_today_recorded_sales",
      "get_low_stock_products",
      "get_near_expiry_batches",
      "get_store_health_summary",
    ]);

    expect(classifyCopilotIntent("Aaj kitni sale hui?")).toBe(
      "get_today_recorded_sales",
    );
    expect(classifyCopilotIntent("आजची विक्री किती झाली?")).toBe(
      "get_today_recorded_sales",
    );
    expect(classifyCopilotIntent("Kontya items cha stock kami aahe?")).toBe(
      "get_low_stock_products",
    );
    expect(classifyCopilotIntent("कोणत्या वस्तूंचा स्टॉक कमी आहे?")).toBe(
      "get_low_stock_products",
    );
    expect(classifyCopilotIntent("Kaunse items expiry ke paas hain?")).toBe(
      "get_near_expiry_batches",
    );
    expect(classifyCopilotIntent("कौनसे आइटम एक्सपायरी के पास हैं?")).toBe(
      "get_near_expiry_batches",
    );
    expect(classifyCopilotIntent("Show store health summary")).toBe(
      "get_store_health_summary",
    );
  });

  it("rejects write attempts and unknown queries as unsupported", () => {
    expect(classifyCopilotIntent("Add 20 packets of Amul Taaza")).toBe(
      "unsupported",
    );
    expect(classifyCopilotIntent("Delete expired batch")).toBe("unsupported");
    expect(classifyCopilotIntent("Update sugar price to 50")).toBe(
      "unsupported",
    );
    expect(classifyCopilotIntent("What is tomorrow's weather?")).toBe(
      "unsupported",
    );
  });
});

describe("Copilot ambiguous candidate disambiguation & read-only execution", () => {
  const prodTaaza = makeMockProduct({
    id: "11111111-1111-4111-8111-111111111111",
    name: "Amul Taaza 500 ml",
    brand: "Amul",
    reorder_level: 10,
    quantityAvailableBaseUnits: 4,
    aliases: [
      {
        id: "a1",
        store_id: "store-1",
        product_id: "11111111-1111-4111-8111-111111111111",
        alias_text: "ताज़ा दूध",
        normalised_alias: "ताज़ा दूध",
        language: "hi",
        source: "MERCHANT",
      },
    ],
  });
  const prodGold = makeMockProduct({
    id: "22222222-2222-4222-8222-222222222222",
    name: "Amul Gold 1 L",
    brand: "Amul",
    reorder_level: 6,
    quantityAvailableBaseUnits: 12,
  });

  function createMockCopilotSupabase() {
    return {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "store_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: "mem-1" },
              error: null,
            }),
          };
        }
        if (table === "categories") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockReturnThis(),
            returns: vi.fn().mockResolvedValue({ data: [], error: null }),
          };
        }
        if (table === "products") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockReturnThis(),
            returns: vi.fn().mockResolvedValue({
              data: [prodTaaza, prodGold],
              error: null,
            }),
          };
        }
        if (table === "product_aliases") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            returns: vi.fn().mockResolvedValue({
              data: prodTaaza.aliases,
              error: null,
            }),
          };
        }
        if (table === "inventory_batches") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockReturnThis(),
            returns: vi.fn().mockResolvedValue({
              data: [
                {
                  id: "b1",
                  store_id: "store-1",
                  product_id: prodTaaza.id,
                  batch_kind: "DEFAULT_MANUAL",
                  is_default_batch: true,
                  batch_code: null,
                  manufactured_at: null,
                  expiry_date: null,
                  source_purchase_id: null,
                  quantity_received_base_units: 4,
                  quantity_on_hand: 4,
                  purchase_cost_per_base_unit: null,
                  mrp: 25,
                  received_at: "2026-12-01T00:00:00Z",
                  status: "ACTIVE",
                  created_at: "2026-12-01T00:00:00Z",
                  updated_at: "2026-12-01T00:00:00Z",
                },
                {
                  id: "b2",
                  store_id: "store-1",
                  product_id: prodGold.id,
                  batch_kind: "PURCHASE",
                  is_default_batch: false,
                  batch_code: "LOT-G",
                  manufactured_at: null,
                  expiry_date: "2026-12-12",
                  source_purchase_id: null,
                  quantity_received_base_units: 12,
                  quantity_on_hand: 12,
                  purchase_cost_per_base_unit: 58,
                  mrp: 66,
                  received_at: "2026-12-02T00:00:00Z",
                  status: "ACTIVE",
                  created_at: "2026-12-02T00:00:00Z",
                  updated_at: "2026-12-02T00:00:00Z",
                },
              ],
              error: null,
            }),
          };
        }
        return {
          insert: vi.fn().mockResolvedValue({ error: null }),
        };
      }),
    } as unknown as SupabaseClient;
  }

  it("asks merchant to clarify when multiple products match a query (never guesses silently)", async () => {
    const candidates = rankProductCandidates("अमूल stock", [
      prodTaaza,
      prodGold,
    ]);
    expect(candidates.length).toBe(2);

    const supabase = createMockCopilotSupabase();
    const res = await runReadOnlyCopilotQuery(
      supabase,
      "store-1",
      { query: "अमूल stock" },
      { now: new Date("2026-12-08T10:00:00Z") },
    );

    expect(res.status).toBe("AMBIGUOUS");
    expect(res.candidates.length).toBe(2);
    expect(res.toolName).toBeNull();
  });

  it("answers cleanly when selectedProductId disambiguates and excludes no-expiry batches from expiry claims", async () => {
    const supabase = createMockCopilotSupabase();

    const disambiguated = await runReadOnlyCopilotQuery(
      supabase,
      "store-1",
      {
        query: "अमूल stock",
        selectedProductId: prodTaaza.id,
      },
      { now: new Date("2026-12-08T10:00:00Z") },
    );
    expect(disambiguated.status).toBe("ANSWERED");
    expect(disambiguated.answer).toContain("Amul Taaza 500 ml");

    const expiryRes = await runReadOnlyCopilotQuery(
      supabase,
      "store-1",
      { query: "Kaunse items expiry ke paas hain?" },
      { now: new Date("2026-12-08T10:00:00Z") },
    );
    expect(expiryRes.status).toBe("ANSWERED");
    expect(expiryRes.toolName).toBe("get_near_expiry_batches");
    expect(expiryRes.answer).toContain("Amul Gold 1 L");
    expect(expiryRes.answer).not.toContain("Amul Taaza 500 ml");
  });

  it("returns UNSUPPORTED for write attempts", async () => {
    const supabase = createMockCopilotSupabase();
    const res = await runReadOnlyCopilotQuery(
      supabase,
      "store-1",
      { query: "Add 10 packets of Amul Taaza" },
      { now: new Date("2026-12-08T10:00:00Z") },
    );
    expect(res.status).toBe("UNSUPPORTED");
    expect(res.toolName).toBeNull();
  });
});

describe("Two-component Store Health Score", () => {
  const now = new Date("2026-12-08T10:00:00Z");

  it("computes a 50/50 COMPLETE score when both priority thresholds and tracked expiry batches exist", () => {
    const p1 = makeMockProduct({
      id: "p1",
      name: "Item Ready",
      reorder_level: 5,
      selling_price: 20,
      quantityAvailableBaseUnits: 10,
      batches: [
        {
          id: "b1",
          store_id: "s1",
          product_id: "p1",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          batch_code: "L1",
          manufactured_at: null,
          expiry_date: "2027-02-01",
          source_purchase_id: null,
          quantity_received_base_units: 10,
          quantity_on_hand: 10,
          purchase_cost_per_base_unit: 10,
          mrp: 20,
          received_at: "2026-12-01T00:00:00Z",
          status: "ACTIVE",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
    });
    const p2 = makeMockProduct({
      id: "p2",
      name: "Item Low & Near Expiry",
      reorder_level: 10,
      selling_price: 20,
      quantityAvailableBaseUnits: 10,
      batches: [
        {
          id: "b2",
          store_id: "s1",
          product_id: "p2",
          batch_kind: "PURCHASE",
          is_default_batch: false,
          batch_code: "L2",
          manufactured_at: null,
          expiry_date: "2026-12-12", // inside 14d window
          source_purchase_id: null,
          quantity_received_base_units: 10,
          quantity_on_hand: 10,
          purchase_cost_per_base_unit: 10,
          mrp: 20,
          received_at: "2026-12-01T00:00:00Z",
          status: "ACTIVE",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
    });

    // Ready: 2/2 (100). Expiry exposure: 100 INR near expiry out of 200 INR = 50% safe (50).
    // 50/50 = 75
    const report = calculateStoreHealthScore([p1, p2], {
      expiryWindowDays: 14,
      now,
    });

    expect(report.status).toBe("COMPLETE");
    expect(report.isComplete).toBe(true);
    expect(report.stockReadiness.score).toBe(100);
    expect(report.expiryExposure.score).toBe(50);
    expect(report.overallScore).toBe(75);
  });

  it("marks score PROVISIONAL when expiry data is missing and INSUFFICIENT_DATA when neither exists", () => {
    const noExpiryOnly = makeMockProduct({
      id: "p1",
      name: "Sugar 1 kg",
      reorder_level: 5,
      quantityAvailableBaseUnits: 10,
      batches: [
        {
          id: "b1",
          store_id: "s1",
          product_id: "p1",
          batch_kind: "DEFAULT_MANUAL",
          is_default_batch: true,
          batch_code: null,
          manufactured_at: null,
          expiry_date: null,
          source_purchase_id: null,
          quantity_received_base_units: 10,
          quantity_on_hand: 10,
          purchase_cost_per_base_unit: null,
          mrp: 45,
          received_at: "2026-12-01T00:00:00Z",
          status: "ACTIVE",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
    });

    const provisional = calculateStoreHealthScore([noExpiryOnly], { now });
    expect(provisional.status).toBe("PROVISIONAL");
    expect(provisional.isComplete).toBe(false);
    expect(provisional.overallScore).toBe(100);
    expect(provisional.expiryExposure.hasData).toBe(false);
    expect(provisional.expiryExposure.untrackedNoExpiryBatchCount).toBe(1);

    const empty = calculateStoreHealthScore([], { now });
    expect(empty.status).toBe("INSUFFICIENT_DATA");
    expect(empty.isComplete).toBe(false);
    expect(empty.overallScore).toBeNull();
  });
});

describe("Slice 5 SQL migration invariants", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20261208000005_copilot_and_health.sql",
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("enables RLS on copilot_query_logs and store_health_snapshots", () => {
    expect(sql).toMatch(
      /alter table public\.copilot_query_logs enable row level security/i,
    );
    expect(sql).toMatch(
      /alter table public\.store_health_snapshots enable row level security/i,
    );
    expect(sql).toMatch(/redacted_query/i);
  });
});
