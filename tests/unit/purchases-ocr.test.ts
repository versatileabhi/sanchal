import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  confirmPurchaseInvoice,
  computeReviewedLineMetrics,
  enqueueInvoiceOcr,
  PurchaseServiceError,
} from "@/features/purchases/service";
import { normalizeAndValidateOcrOutput } from "@/lib/ai/adapters/invoice-ocr";
import {
  FileValidationError,
  validateAndPrepareInvoiceUpload,
} from "@/lib/security/file-upload";

describe("Invoice file upload validation", () => {
  const storeId = "11111111-1111-4111-8111-111111111111";
  const invoiceId = "22222222-2222-4222-8222-222222222222";

  it("accepts valid JPEG magic bytes and generates a server-controlled storage path", () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const result = validateAndPrepareInvoiceUpload({
      storeId,
      invoiceId,
      originalFileName: "../../evil-path/bill.jpg",
      bytes: jpegBytes,
    });

    expect(result.mimeType).toBe("image/jpeg");
    expect(result.extension).toBe("jpg");
    expect(result.storagePath.startsWith(`${storeId}/${invoiceId}/`)).toBe(true);
    expect(result.storagePath.endsWith(".jpg")).toBe(true);
    expect(result.storagePath).not.toContain("evil-path");
  });

  it("rejects spoofed files whose magic bytes do not match supported image/PDF signatures", () => {
    const fakeJpg = new TextEncoder().encode("not actually a jpeg file at all");
    expect(() =>
      validateAndPrepareInvoiceUpload({
        storeId,
        invoiceId,
        originalFileName: "spoof.jpg",
        bytes: fakeJpg,
      }),
    ).toThrowError(FileValidationError);
  });

  it("rejects multi-page PDFs for Round 1", () => {
    const multiPagePdf = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Type /Page >> endobj",
    );
    expect(() =>
      validateAndPrepareInvoiceUpload({
        storeId,
        invoiceId,
        originalFileName: "bill.pdf",
        bytes: multiPagePdf,
      }),
    ).toThrowError(/single-page PDFs/i);
  });
});

describe("OCR schema normalization, pack conversion & cost basis", () => {
  it("computes 2 cases x 24 = 48 packets and tax-inclusive unit cost without inventing batch or expiry", () => {
    const normalized = normalizeAndValidateOcrOutput({
      supplier_name: { value: "Mahavir Wholesale", confidence: 0.93 },
      invoice_number: { value: "INV-204", confidence: 0.91 },
      invoice_date: { value: "2026-12-08", confidence: 0.9 },
      currency: "INR",
      lines: [
        {
          raw_description: "Amul Taaza 500 ml",
          proposed_product_name: "Amul Taaza 500 ml",
          quantity_purchased: 2,
          purchase_unit_label: "case",
          units_per_purchase_unit: 24,
          base_unit_label: "packet",
          unit_rate_ex_tax: 520,
          tax_rate_percent: 5,
          tax_amount: 52,
          line_net_amount: 1040,
          line_total_payable: 1092,
          mrp: 25,
          batch_code: null,
          expiry_date: null,
          confidence: 0.88,
          warnings: [],
        },
      ],
      totals: {
        subtotal: 1040,
        tax_total: 52,
        charges_total: 0,
        discount_total: 0,
        grand_total: 1092,
      },
      needs_review: true,
    });

    expect(normalized.lines[0]?.quantityBaseUnits).toBe(48);
    expect(normalized.lines[0]?.inventoryCostPerBaseUnit).toBe(22.75);
    expect(normalized.lines[0]?.batchCode).toBeNull();
    expect(normalized.lines[0]?.expiryDate).toBeNull();
    expect(normalized.lines[0]?.warnings).toContain("expiry_not_visible");
    expect(normalized.totalsMismatchWarning).toBe(false);
  });

  it("never defaults unknown conversion to 1 and flags totals mismatch", () => {
    const normalized = normalizeAndValidateOcrOutput({
      lines: [
        {
          raw_description: "Parle-G Box",
          quantity_purchased: 3,
          purchase_unit_label: "box",
          units_per_purchase_unit: null,
          base_unit_label: "packet",
          line_total_payable: 300,
        },
      ],
      totals: {
        grand_total: 500,
      },
    });

    expect(normalized.lines[0]?.quantityBaseUnits).toBeNull();
    expect(normalized.lines[0]?.inventoryCostPerBaseUnit).toBeNull();
    expect(normalized.lines[0]?.warnings).toContain(
      "conversion_requires_merchant_review",
    );
    expect(normalized.totalsMismatchWarning).toBe(true);
  });

  it("computes deterministic reviewed line metrics", () => {
    expect(
      computeReviewedLineMetrics({
        quantityPurchased: 2,
        unitsPerPurchaseUnit: 24,
        lineTotalPayable: 1092,
      }),
    ).toEqual({
      quantityBaseUnits: 48,
      inventoryCostPerBaseUnit: 22.75,
    });
  });
});

describe("Async OCR enqueue & invoice confirmation service", () => {
  const storeId = "11111111-1111-4111-8111-111111111111";
  const invoiceId = "22222222-2222-4222-8222-222222222222";

  it("enqueues durable OCR job and returns process/status endpoints", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: {
        id: "33333333-3333-4333-8333-333333333333",
        store_id: storeId,
        invoice_id: invoiceId,
        status: "QUEUED",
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

    const queued = await enqueueInvoiceOcr(fakeClient, storeId, invoiceId);
    expect(queued.job.status).toBe("QUEUED");
    expect(queued.invoiceStatus).toBe("PROCESSING");
    expect(queued.processUrl).toBe(
      `/api/stores/${storeId}/ocr-jobs/33333333-3333-4333-8333-333333333333/process`,
    );
    expect(queued.statusUrl).toBe(
      `/api/stores/${storeId}/invoices/${invoiceId}/status`,
    );
  });

  it("blocks confirmation when pack conversion is missing and handles idempotent confirmation", async () => {
    const rpcBlocked = vi.fn().mockResolvedValue({
      data: null,
      error: {
        message:
          "MISSING_PACK_CONVERSION: Line 1 requires merchant-verified units_per_purchase_unit before confirmation",
      },
    });
    const clientBlocked = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      rpc: rpcBlocked,
    } as unknown as SupabaseClient;

    await expect(
      confirmPurchaseInvoice(clientBlocked, storeId, invoiceId, {
        idempotencyKey: "confirm-key-1",
      }),
    ).rejects.toMatchObject({
      code: "CONVERSION_OR_LINE_INCOMPLETE",
      statusCode: 400,
    });

    const rpcConfirmed = vi.fn().mockResolvedValue({
      data: {
        purchase: { id: "purch-1", grand_total: 1092, purchase_date: "2026-12-08" },
        createdProductsCount: 1,
        createdBatchesCount: 1,
        idempotentReplay: false,
      },
      error: null,
    });
    const clientConfirmed = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      rpc: rpcConfirmed,
    } as unknown as SupabaseClient;

    const result = await confirmPurchaseInvoice(
      clientConfirmed,
      storeId,
      invoiceId,
      { idempotencyKey: "confirm-key-1" },
    );
    expect(result.createdProductsCount).toBe(1);
    expect(result.createdBatchesCount).toBe(1);
    expect(result.idempotentReplay).toBe(false);
    expect(PurchaseServiceError).toBeDefined();
  });
});

describe("Slice 4 SQL migration invariants", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20261208000004_purchases_ocr_storage.sql",
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("provisions private invoices storage bucket and enables RLS on all purchase/OCR tables", () => {
    expect(sql).toMatch(/insert into storage\.buckets[\s\S]*'invoices'[\s\S]*false/i);
    for (const table of [
      "suppliers",
      "purchase_invoices",
      "ocr_jobs",
      "purchase_invoice_lines",
      "purchases",
    ]) {
      expect(sql).toMatch(
        new RegExp(`alter table public\\.${table} enable row level security`, "i"),
      );
    }
  });

  it("guards all Slice 4 SECURITY DEFINER functions and enforces pack conversion & DEFAULT_MANUAL batch", () => {
    for (const fn of [
      "can_access_invoice_object",
      "enqueue_invoice_ocr_job",
      "claim_ocr_job",
      "complete_ocr_job_success",
      "fail_ocr_job",
      "confirm_purchase_invoice",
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

    expect(sql).toMatch(/MISSING_PACK_CONVERSION/i);
    expect(sql).toMatch(/DEFAULT_MANUAL/);
  });
});
