import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  confirmPurchaseInvoice,
  computeReviewedLineMetrics,
  enqueueInvoiceOcr,
  processBoundedOcrJob,
  PurchaseServiceError,
} from "@/features/purchases/service";
import {
  extractInvoiceWithProvider,
  normalizeAndValidateOcrOutput,
  OcrProviderError,
} from "@/lib/ai/adapters/invoice-ocr";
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

describe("Gemini OCR adapter response parsing & rate-limit handling", () => {
  const originalEnv = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_MODEL_INVOICE: process.env.AI_MODEL_INVOICE,
  };
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("defaults to gemini-3.5-flash-lite and skips thought parts to parse multi-part JSON", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_API_KEY = "test-key";
    delete process.env.AI_MODEL_INVOICE;

    const payload = {
      supplier_name: { value: "Mahavir Wholesale", confidence: 0.9 },
      lines: [
        {
          raw_description: "Amul Taaza 500 ml",
          quantity_purchased: 1,
          purchase_unit_label: "case",
          units_per_purchase_unit: 24,
          base_unit_label: "packet",
        },
      ],
    };

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: "Inspecting invoice header..." },
                  { text: JSON.stringify(payload) },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const result = await extractInvoiceWithProvider({
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      mimeType: "image/jpeg",
    });

    expect(result).toEqual(payload);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchSpy.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("/models/gemini-3.5-flash-lite:generateContent");
  });

  it("strips accidental markdown code fences around JSON output", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_API_KEY = "test-key";
    process.env.AI_MODEL_INVOICE = "gemini-3.8-flash";

    const payload = {
      lines: [
        {
          raw_description: "Parle-G 100g",
          quantity_purchased: 2,
          purchase_unit_label: "box",
          units_per_purchase_unit: 12,
          base_unit_label: "packet",
        },
      ],
    };

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: `\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``,
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const result = await extractInvoiceWithProvider({
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      mimeType: "image/png",
    });

    expect(result).toEqual(payload);
    const calledUrl = String(fetchSpy.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("/models/gemini-3.8-flash:generateContent");
  });

  it("maps HTTP 429 to OCR_PROVIDER_RATE_LIMITED and propagates it cleanly through fail_ocr_job", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_API_KEY = "test-key";

    const fetchSpy = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { message: "Quota exceeded" } }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await expect(
      extractInvoiceWithProvider({
        bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
        mimeType: "image/jpeg",
      }),
    ).rejects.toMatchObject({
      name: "OcrProviderError",
      code: "OCR_PROVIDER_RATE_LIMITED",
      statusCode: 429,
      message: "OCR rate limit reached — please wait a few seconds and retry.",
    });

    const storeId = "11111111-1111-4111-8111-111111111111";
    const jobId = "33333333-3333-4333-8333-333333333333";
    const invoiceId = "22222222-2222-4222-8222-222222222222";

    const rpcSpy = vi.fn(async (fnName: string) => {
      if (fnName === "claim_ocr_job") {
        return {
          data: {
            claimed: true,
            alreadyCompleted: false,
            job: { id: jobId, store_id: storeId, invoice_id: invoiceId, status: "PROCESSING" },
            invoice: {
              id: invoiceId,
              store_id: storeId,
              storage_path: `${storeId}/${invoiceId}/bill.jpg`,
              original_mime_type: "image/jpeg",
            },
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      storage: {
        from: vi.fn().mockReturnValue({
          download: vi.fn().mockResolvedValue({
            data: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]),
            error: null,
          }),
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        returns: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    await expect(
      processBoundedOcrJob(fakeClient, storeId, jobId, "req-429"),
    ).rejects.toMatchObject({
      code: "OCR_PROVIDER_RATE_LIMITED",
      statusCode: 429,
      message: "OCR rate limit reached — please wait a few seconds and retry.",
    });

    expect(rpcSpy).toHaveBeenCalledWith("fail_ocr_job", {
      p_store_id: storeId,
      p_job_id: jobId,
      p_processor_request_id: "req-429",
      p_error_code: "OCR_PROVIDER_RATE_LIMITED",
    });
    expect(OcrProviderError).toBeDefined();
  });

  it("classifies aborted fetch calls as OCR_TIMEOUT (504)", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_API_KEY = "test-key";

    const fetchSpy = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const abortErr = new Error("The operation was aborted");
          abortErr.name = "AbortError";
          reject(abortErr);
        });
      });
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await expect(
      extractInvoiceWithProvider({
        bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
        mimeType: "image/jpeg",
        timeoutMs: 15,
      }),
    ).rejects.toMatchObject({
      name: "OcrProviderError",
      code: "OCR_TIMEOUT",
      statusCode: 504,
      message: "Invoice OCR exceeded the bounded processing timeout.",
    });
  });

  it("loads scoped catalog tables concurrently with storage download and passes bounded timeout", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_API_KEY = "test-key";

    const storeId = "11111111-1111-4111-8111-111111111111";
    const jobId = "33333333-3333-4333-8333-333333333333";
    const invoiceId = "22222222-2222-4222-8222-222222222222";

    const payload = {
      lines: [
        {
          raw_description: "Amul Taaza 500 ml",
          quantity_purchased: 1,
          purchase_unit_label: "case",
          units_per_purchase_unit: 24,
          base_unit_label: "packet",
        },
      ],
    };

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    const queriedTables: string[] = [];
    const rpcSpy = vi.fn(async (fnName: string) => {
      if (fnName === "claim_ocr_job") {
        return {
          data: {
            claimed: true,
            alreadyCompleted: false,
            job: { id: jobId, store_id: storeId, invoice_id: invoiceId, status: "PROCESSING" },
            invoice: {
              id: invoiceId,
              store_id: storeId,
              storage_path: `${storeId}/${invoiceId}/bill.jpg`,
              original_mime_type: "image/jpeg",
            },
          },
          error: null,
        };
      }
      return { data: { invoiceStatus: "NEEDS_REVIEW" }, error: null };
    });

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      storage: {
        from: vi.fn().mockReturnValue({
          download: vi.fn().mockResolvedValue({
            data: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]),
            error: null,
          }),
        }),
      },
      from: vi.fn((table: string) => {
        queriedTables.push(table);
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          returns: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      }),
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    await processBoundedOcrJob(fakeClient, storeId, jobId, "req-ok");

    expect(queriedTables.sort()).toEqual(["product_aliases", "products"]);
    expect(queriedTables).not.toContain("inventory_batches");
    expect(queriedTables).not.toContain("categories");
    expect(rpcSpy).toHaveBeenCalledWith(
      "complete_ocr_job_success",
      expect.objectContaining({
        p_store_id: storeId,
        p_job_id: jobId,
        p_processor_request_id: "req-ok",
      }),
    );
  });

  it("logs safe server-side diagnostics on provider HTTP failure without leaking AI_API_KEY or invoice bytes", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.AI_API_KEY = "super-secret-api-key-123";
    process.env.AI_MODEL_INVOICE = "gemini-3.5-flash-lite";

    const storeId = "11111111-1111-4111-8111-111111111111";
    const jobId = "33333333-3333-4333-8333-333333333333";
    const invoiceId = "22222222-2222-4222-8222-222222222222";

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 404,
            message:
              "Model models/gemini-3.5-flash-lite is not found for API version v1beta (key=super-secret-api-key-123)",
          },
        }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const rpcSpy = vi.fn(async (fnName: string) => {
      if (fnName === "claim_ocr_job") {
        return {
          data: {
            claimed: true,
            alreadyCompleted: false,
            job: { id: jobId, store_id: storeId, invoice_id: invoiceId, status: "PROCESSING" },
            invoice: {
              id: invoiceId,
              store_id: storeId,
              storage_path: `${storeId}/${invoiceId}/bill.jpg`,
              original_mime_type: "image/jpeg",
            },
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      storage: {
        from: vi.fn().mockReturnValue({
          download: vi.fn().mockResolvedValue({
            data: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]),
            error: null,
          }),
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        returns: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    await expect(
      processBoundedOcrJob(fakeClient, storeId, jobId, "req-404"),
    ).rejects.toMatchObject({
      code: "OCR_PROVIDER_HTTP_404",
      statusCode: 502,
      message: "Invoice OCR provider request failed.",
    });

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[OCR_JOB_FAILED]",
      expect.objectContaining({
        storeId,
        jobId,
        invoiceId,
        errorCode: "OCR_PROVIDER_HTTP_404",
        httpStatus: 404,
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
      }),
    );
    const loggedPayload = JSON.stringify(consoleErrorSpy.mock.calls[0]?.[1]);
    expect(loggedPayload).toContain("Model models/gemini-3.5-flash-lite is not found");
    expect(loggedPayload).not.toContain("super-secret-api-key-123");
    expect(loggedPayload).not.toContain("/9j/");
  });
});
