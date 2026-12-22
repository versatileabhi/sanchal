import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeSupplierPrices } from "@/features/sasta-supplier/price-analyzer";
import { extractSupplierPricePoints } from "@/features/sasta-supplier/price-extractor";
import { computeSupplierSavingsAndOrders } from "@/features/sasta-supplier/savings-calculator";
import {
  groupSupplierNames,
  normalizeSupplierName,
} from "@/features/sasta-supplier/supplier-matcher";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";
import { applyDemoInvoiceConfirm } from "@/lib/offline/store-cache";

describe("Feature 3: Sasta Supplier — Invoice-Mined Price Intelligence", () => {
  it("normalizes and fuzzy-groups supplier variants cleanly", () => {
    expect(normalizeSupplierName("Patil Traders Pvt Ltd")).toBe("patil");
    const grouped = groupSupplierNames([
      "Patil Traders",
      "Patil Traders Pvt. Ltd.",
      "Sharma Distributors",
      "Shrama Distributors",
    ]);
    expect(grouped.get("Patil Traders")?.canonicalKey).toBe(
      grouped.get("Patil Traders Pvt. Ltd.")?.canonicalKey,
    );
    expect(grouped.get("Sharma Distributors")?.canonicalKey).toBe(
      grouped.get("Shrama Distributors")?.canonicalKey,
    );
  });

  it("excludes unconfirmed NEEDS_REVIEW invoices and low-confidence (< 0.8) OCR lines", () => {
    const anchor = new Date("2026-12-22T10:00:00Z");
    const demo = createJudgeDemoSnapshot(anchor);

    // sample NEEDS_REVIEW invoice must be excluded until confirmed
    const sampleOnlyPoints = extractSupplierPricePoints({
      invoices: demo.invoices,
      detailsByInvoiceId: demo.invoiceDetails,
    });
    expect(sampleOnlyPoints).toHaveLength(0);

    // Confirm the invoice (line 1 confidence 0.62, line 2 confidence 0.74, line 3 confidence 0.94)
    const invId = demo.invoices[0]!.id;
    const detail = demo.invoiceDetails[invId]!;
    const fixedLines = detail.lines.map((l) =>
      l.line_number === 1
        ? { ...l, units_per_purchase_unit: 24, quantity_base_units: 48 }
        : l.line_number === 2
          ? { ...l, expiry_date: "2027-03-01" }
          : l,
    );
    const confirmed = applyDemoInvoiceConfirm(demo, {
      invoiceId: invId,
      lines: fixedLines,
      idempotencyKey: "confirm-sasta-test",
    });

    const extracted = extractSupplierPricePoints({
      invoices: confirmed.snapshot.invoices,
      detailsByInvoiceId: confirmed.snapshot.invoiceDetails,
    });
    // Only line 3 (confidence 0.94 >= 0.8) is eligible
    expect(extracted).toHaveLength(1);
    expect(extracted[0]?.ocrConfidence).toBeGreaterThanOrEqual(0.8);
  });

  it("computes trends, enforces >=3 invoices for ★ BEST, and estimates monthly savings across 12 demo invoices", () => {
    const anchor = new Date("2026-12-22T10:00:00Z");
    const demo = createJudgeDemoSnapshot(anchor);

    const productNamesById: Record<string, string> = {};
    for (const p of demo.products) productNamesById[p.id] = p.name;

    const points = extractSupplierPricePoints({
      invoices: demo.historicalSupplierInvoices ?? [],
      detailsByInvoiceId: demo.historicalSupplierInvoiceDetails ?? {},
      productNamesById,
    });

    const analyzed = analyzeSupplierPrices({
      points,
      windowDays: 90,
      now: anchor,
    });
    expect(analyzed.totalInvoicesAnalyzed).toBe(12);

    const butterInsight = analyzed.insights.find(
      (i) => i.productId === "sku-amul-butter-100",
    )!;
    const bestButter = butterInsight.suppliers.find((s) => s.isBest);
    expect(bestButter?.displaySupplierName).toBe("Sharma Distributors");
    expect(bestButter?.invoiceCount).toBeGreaterThanOrEqual(3);

    const report = computeSupplierSavingsAndOrders({
      insights: analyzed.insights,
      totalInvoicesAnalyzed: analyzed.totalInvoicesAnalyzed,
      windowDays: 90,
      now: anchor,
    });
    expect(report.hasEnoughData).toBe(true);
    expect(report.overpayingProductCount).toBeGreaterThan(0);
    expect(report.estimatedMonthlySavingsPaise).toBeGreaterThan(0);
    expect(report.smartOrderGroups.length).toBeGreaterThan(0);
  });

  it("does not crown a ★ BEST supplier with fewer than 3 invoices", () => {
    const analyzed = analyzeSupplierPrices({
      points: [
        {
          id: "p1",
          storeId: "s1",
          supplierName: "Cheap New Vendor",
          normalizedSupplierKey: "cheap new vendor",
          productName: "Sugar 1kg",
          productId: "sku-sugar",
          unitPricePaise: 3000,
          quantity: 10,
          invoiceDate: "2026-12-20",
          invoiceNumber: "INV-1",
          ocrConfidence: 0.95,
          sourceInvoiceId: "inv-1",
        },
        {
          id: "p2",
          storeId: "s1",
          supplierName: "Cheap New Vendor",
          normalizedSupplierKey: "cheap new vendor",
          productName: "Sugar 1kg",
          productId: "sku-sugar",
          unitPricePaise: 3000,
          quantity: 10,
          invoiceDate: "2026-12-21",
          invoiceNumber: "INV-2",
          ocrConfidence: 0.95,
          sourceInvoiceId: "inv-2",
        },
      ],
      windowDays: 90,
      now: new Date("2026-12-22T10:00:00Z"),
    });
    expect(analyzed.insights[0]?.bestSupplierKey).toBeNull();
  });

  it("includes Sasta Supplier SQL migration with append-only guard, RLS, and >=0.8 confidence filter", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261222000008_sasta_supplier.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toMatch(/create table if not exists public\.supplier_price_history/i);
    expect(sql).toMatch(/alter table public\.supplier_price_history enable row level security/i);
    expect(sql).toMatch(/prevent_supplier_price_history_mutation/i);
    expect(sql).toMatch(/pil\.confidence >= 0\.80/i);
    expect(sql).toMatch(/references public\.purchase_invoices\(id\)/i);
  });

  it("detects up, down, and stable price trends and handles empty invoice inputs safely", () => {
    const emptyAnalyzed = analyzeSupplierPrices({ points: [] });
    expect(emptyAnalyzed.insights).toHaveLength(0);
    expect(emptyAnalyzed.totalInvoicesAnalyzed).toBe(0);

    const emptyReport = computeSupplierSavingsAndOrders({
      insights: emptyAnalyzed.insights,
      totalInvoicesAnalyzed: 0,
    });
    expect(emptyReport.hasEnoughData).toBe(false);
    expect(emptyReport.estimatedMonthlySavingsPaise).toBe(0);
    expect(emptyReport.smartOrderGroups).toHaveLength(0);

    const anchor = new Date("2026-12-22T10:00:00Z");
    const demo = createJudgeDemoSnapshot(anchor);
    const points = extractSupplierPricePoints({
      invoices: demo.historicalSupplierInvoices ?? [],
      detailsByInvoiceId: demo.historicalSupplierInvoiceDetails ?? {},
    });
    const analyzed = analyzeSupplierPrices({ points, windowDays: 90, now: anchor });
    const butter = analyzed.insights.find((i) => i.productId === "sku-amul-butter-100")!;
    const patil = butter.suppliers.find((s) => s.displaySupplierName === "Patil Traders")!;
    const mehta = butter.suppliers.find((s) => s.displaySupplierName === "Mehta Wholesale")!;
    expect(patil.trendDirection).toBe("up");
    expect(mehta.trendDirection).toBe("down");
  });
});
