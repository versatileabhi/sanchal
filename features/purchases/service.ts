import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProductAliasRecord } from "@/features/catalog/types";
import {
  extractInvoiceWithProvider,
  normalizeAndValidateOcrOutput,
  OcrProviderError,
} from "@/lib/ai/adapters/invoice-ocr";
import { validateAndPrepareInvoiceUpload } from "@/lib/security/file-upload";
import {
  confirmInvoiceSchema,
  updateInvoiceLinesPayloadSchema,
  type UpdateInvoiceLinesPayload,
} from "./schemas";
import type {
  InvoiceDetailResponse,
  OcrJobRecord,
  PurchaseInvoiceLineRecord,
  PurchaseInvoiceRecord,
} from "./types";

export class PurchaseServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "PurchaseServiceError";
  }
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Pure deterministic calculation for a reviewed invoice line:
 * - `quantity_base_units = quantity_purchased × units_per_purchase_unit`
 * - `inventory_cost_per_base_unit = line_total_payable ÷ quantity_base_units`
 */
export function computeReviewedLineMetrics(input: {
  quantityPurchased: number | null;
  unitsPerPurchaseUnit: number | null;
  lineTotalPayable: number | null;
}): {
  quantityBaseUnits: number | null;
  inventoryCostPerBaseUnit: number | null;
} {
  if (
    input.quantityPurchased === null ||
    input.quantityPurchased <= 0 ||
    input.unitsPerPurchaseUnit === null ||
    input.unitsPerPurchaseUnit <= 0
  ) {
    return {
      quantityBaseUnits: null,
      inventoryCostPerBaseUnit: null,
    };
  }

  const quantityBaseUnits = roundTo(
    input.quantityPurchased * input.unitsPerPurchaseUnit,
    3,
  );
  const inventoryCostPerBaseUnit =
    input.lineTotalPayable !== null && quantityBaseUnits > 0
      ? roundTo(input.lineTotalPayable / quantityBaseUnits, 4)
      : null;

  return {
    quantityBaseUnits,
    inventoryCostPerBaseUnit,
  };
}

async function requireAuthenticatedUser(supabase: SupabaseClient) {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new PurchaseServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }
  return user;
}

function mapInvoiceRow(row: PurchaseInvoiceRecord): PurchaseInvoiceRecord {
  return {
    ...row,
    subtotal: row.subtotal === null ? null : Number(row.subtotal),
    tax_total: row.tax_total === null ? null : Number(row.tax_total),
    charges_total:
      row.charges_total === null ? null : Number(row.charges_total),
    discount_total:
      row.discount_total === null ? null : Number(row.discount_total),
    grand_total: row.grand_total === null ? null : Number(row.grand_total),
  };
}

function mapLineRow(row: PurchaseInvoiceLineRecord): PurchaseInvoiceLineRecord {
  return {
    ...row,
    proposed_selling_price:
      row.proposed_selling_price === null
        ? null
        : Number(row.proposed_selling_price),
    proposed_reorder_level:
      row.proposed_reorder_level === null
        ? null
        : Number(row.proposed_reorder_level),
    quantity_purchased:
      row.quantity_purchased === null ? null : Number(row.quantity_purchased),
    units_per_purchase_unit:
      row.units_per_purchase_unit === null
        ? null
        : Number(row.units_per_purchase_unit),
    quantity_base_units:
      row.quantity_base_units === null ? null : Number(row.quantity_base_units),
    unit_rate_ex_tax:
      row.unit_rate_ex_tax === null ? null : Number(row.unit_rate_ex_tax),
    tax_rate_percent:
      row.tax_rate_percent === null ? null : Number(row.tax_rate_percent),
    tax_amount: row.tax_amount === null ? null : Number(row.tax_amount),
    line_net_amount:
      row.line_net_amount === null ? null : Number(row.line_net_amount),
    line_total_payable:
      row.line_total_payable === null ? null : Number(row.line_total_payable),
    inventory_cost_per_base_unit:
      row.inventory_cost_per_base_unit === null
        ? null
        : Number(row.inventory_cost_per_base_unit),
    mrp: row.mrp === null ? null : Number(row.mrp),
    confidence: row.confidence === null ? null : Number(row.confidence),
    warnings: Array.isArray(row.warnings) ? row.warnings : [],
  };
}

export async function listStoreInvoices(
  supabase: SupabaseClient,
  storeId: string,
): Promise<PurchaseInvoiceRecord[]> {
  await requireAuthenticatedUser(supabase);

  const { data, error } = await supabase
    .from("purchase_invoices")
    .select(
      "id, store_id, supplier_id, supplier_name_extracted, invoice_number, invoice_date, storage_path, original_mime_type, file_size_bytes, subtotal, tax_total, charges_total, discount_total, grand_total, totals_mismatch_warning, status, confirmed_at, created_at, updated_at",
    )
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(30)
    .returns<PurchaseInvoiceRecord[]>();

  if (error) {
    throw new PurchaseServiceError(
      "INVOICES_READ_FAILED",
      "Unable to load store invoices.",
      500,
    );
  }

  return (data ?? []).map(mapInvoiceRow);
}

/**
 * Validates file magic bytes, size, and single-page constraints, uploads to the
 * private `invoices` bucket, and inserts an `UPLOADED` purchase_invoices row.
 */
export async function uploadStoreInvoice(
  supabase: SupabaseClient,
  storeId: string,
  file: { name: string; type?: string; bytes: Uint8Array },
): Promise<PurchaseInvoiceRecord> {
  const user = await requireAuthenticatedUser(supabase);
  const invoiceId = crypto.randomUUID();

  const prepared = validateAndPrepareInvoiceUpload({
    storeId,
    invoiceId,
    originalFileName: file.name,
    declaredMimeType: file.type,
    bytes: file.bytes,
  });

  const uploadRes = await supabase.storage
    .from("invoices")
    .upload(prepared.storagePath, file.bytes, {
      contentType: prepared.mimeType,
      upsert: false,
    });

  if (uploadRes.error) {
    throw new PurchaseServiceError(
      "STORAGE_UPLOAD_FAILED",
      "Unable to store invoice file in private storage. Check store permissions.",
      403,
    );
  }

  const { data, error } = await supabase
    .from("purchase_invoices")
    .insert({
      id: invoiceId,
      store_id: storeId,
      storage_path: prepared.storagePath,
      original_mime_type: prepared.mimeType,
      file_size_bytes: prepared.sizeBytes,
      status: "UPLOADED",
      created_by: user.id,
    })
    .select(
      "id, store_id, supplier_id, supplier_name_extracted, invoice_number, invoice_date, storage_path, original_mime_type, file_size_bytes, subtotal, tax_total, charges_total, discount_total, grand_total, totals_mismatch_warning, status, confirmed_at, created_at, updated_at",
    )
    .single<PurchaseInvoiceRecord>();

  if (error || !data) {
    await supabase.storage.from("invoices").remove([prepared.storagePath]);
    if (error?.code === "42501") {
      throw new PurchaseServiceError(
        "FORBIDDEN",
        "Only store owners or managers can upload supplier invoices.",
        403,
      );
    }
    throw new PurchaseServiceError(
      "INVOICE_CREATE_FAILED",
      "Unable to save invoice metadata.",
      500,
    );
  }

  return mapInvoiceRow(data);
}

/**
 * Enqueues a durable OCR job row (`QUEUED`) and marks the invoice `PROCESSING`.
 * Returns immediately so the extract endpoint can respond with `202 Accepted`.
 */
export async function enqueueInvoiceOcr(
  supabase: SupabaseClient,
  storeId: string,
  invoiceId: string,
): Promise<{
  job: OcrJobRecord;
  invoiceStatus: "PROCESSING";
  processUrl: string;
  statusUrl: string;
}> {
  await requireAuthenticatedUser(supabase);

  const { data, error } = await supabase.rpc("enqueue_invoice_ocr_job", {
    p_store_id: storeId,
    p_invoice_id: invoiceId,
  });

  if (error || !data) {
    const msg = error?.message ?? "";
    if (msg.includes("INVOICE_NOT_FOUND")) {
      throw new PurchaseServiceError(
        "INVOICE_NOT_FOUND",
        "Invoice not found in this store.",
        404,
      );
    }
    if (msg.includes("INVOICE_FINALIZED")) {
      throw new PurchaseServiceError(
        "INVOICE_FINALIZED",
        "This invoice has already been confirmed or rejected.",
        409,
      );
    }
    if (msg.includes("FORBIDDEN")) {
      throw new PurchaseServiceError(
        "FORBIDDEN",
        "Only store owners or managers can extract invoices.",
        403,
      );
    }
    throw new PurchaseServiceError(
      "OCR_ENQUEUE_FAILED",
      "Unable to queue invoice OCR job.",
      500,
    );
  }

  const job = data as OcrJobRecord;
  return {
    job,
    invoiceStatus: "PROCESSING",
    processUrl: `/api/stores/${storeId}/ocr-jobs/${job.id}/process`,
    statusUrl: `/api/stores/${storeId}/invoices/${invoiceId}/status`,
  };
}

interface OcrCatalogProductRow {
  id: string;
  name: string;
  normalized_name: string;
  base_unit_label: string;
  default_purchase_unit_label: string | null;
  default_units_per_purchase_unit: number | null;
}

async function loadCatalogForOcrMatching(
  supabase: SupabaseClient,
  storeId: string,
) {
  const [productsRes, aliasesRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, name, normalized_name, base_unit_label, default_purchase_unit_label, default_units_per_purchase_unit",
      )
      .eq("store_id", storeId)
      .eq("is_active", true)
      .order("name", { ascending: true })
      .returns<OcrCatalogProductRow[]>(),
    supabase
      .from("product_aliases")
      .select(
        "id, store_id, product_id, alias_text, normalised_alias, language, source",
      )
      .eq("store_id", storeId)
      .returns<ProductAliasRecord[]>(),
  ]);

  if (productsRes.error || aliasesRes.error) {
    throw new OcrProviderError(
      "CATALOG_READ_FAILED",
      "Unable to load store catalogue for invoice matching.",
      500,
    );
  }

  const aliasesByProduct = new Map<string, ProductAliasRecord[]>();
  for (const alias of aliasesRes.data ?? []) {
    const existing = aliasesByProduct.get(alias.product_id) ?? [];
    existing.push(alias);
    aliasesByProduct.set(alias.product_id, existing);
  }

  return (productsRes.data ?? []).map((product) => ({
    ...product,
    aliases: aliasesByProduct.get(product.id) ?? [],
  }));
}

/**
 * Bounded Round 1 OCR processor invoked explicitly after `202 Accepted` dispatch.
 * Claims the job under lease, reads private storage via user-scoped client, calls
 * the AI adapter with strict timeout/schema validation, and persists `NEEDS_REVIEW` or `FAILED`.
 */
export async function processBoundedOcrJob(
  supabase: SupabaseClient,
  storeId: string,
  jobId: string,
  processorRequestId: string = crypto.randomUUID(),
) {
  await requireAuthenticatedUser(supabase);

  const { data: claimData, error: claimError } = await supabase.rpc(
    "claim_ocr_job",
    {
      p_store_id: storeId,
      p_job_id: jobId,
      p_processor_request_id: processorRequestId,
      p_lease_seconds: 55,
    },
  );
  const startedAt = Date.now();

  if (claimError || !claimData) {
    const msg = claimError?.message ?? "";
    if (msg.includes("OCR_JOB_NOT_FOUND")) {
      throw new PurchaseServiceError("OCR_JOB_NOT_FOUND", "OCR job not found.", 404);
    }
    if (msg.includes("OCR_JOB_LEASE_ACTIVE")) {
      throw new PurchaseServiceError(
        "OCR_JOB_LEASE_ACTIVE",
        "OCR job is currently being processed.",
        409,
      );
    }
    if (msg.includes("OCR_JOB_MAX_ATTEMPTS")) {
      throw new PurchaseServiceError(
        "OCR_JOB_MAX_ATTEMPTS",
        "OCR job reached maximum retry attempts.",
        409,
      );
    }
    if (msg.includes("FORBIDDEN")) {
      throw new PurchaseServiceError(
        "FORBIDDEN",
        "Only store owners or managers can process OCR jobs.",
        403,
      );
    }
    throw new PurchaseServiceError(
      "OCR_CLAIM_FAILED",
      "Unable to claim OCR job.",
      500,
    );
  }

  const claim = claimData as {
    claimed: boolean;
    alreadyCompleted: boolean;
    job: OcrJobRecord;
    invoice?: PurchaseInvoiceRecord;
  };

  if (claim.alreadyCompleted || !claim.claimed || !claim.invoice) {
    return {
      job: claim.job,
      invoiceStatus: claim.alreadyCompleted ? "NEEDS_REVIEW" : claim.job.status,
      alreadyCompleted: claim.alreadyCompleted,
    };
  }

  try {
    const [downloadRes, catalogProducts] = await Promise.all([
      supabase.storage
        .from("invoices")
        .download(claim.invoice.storage_path),
      loadCatalogForOcrMatching(supabase, storeId),
    ]);

    if (downloadRes.error || !downloadRes.data) {
      throw new OcrProviderError(
        "STORAGE_DOWNLOAD_FAILED",
        "Unable to download invoice image from private storage.",
        500,
      );
    }

    const bytes = new Uint8Array(await downloadRes.data.arrayBuffer());
    const timeoutMs = Math.max(
      10_000,
      Math.min(38_000, 48_000 - (Date.now() - startedAt)),
    );

    const rawJson = await extractInvoiceWithProvider({
      bytes,
      mimeType: claim.invoice.original_mime_type,
      timeoutMs,
    });

    const normalized = normalizeAndValidateOcrOutput(rawJson, catalogProducts);

    const { data: completeData, error: completeError } = await supabase.rpc(
      "complete_ocr_job_success",
      {
        p_store_id: storeId,
        p_job_id: jobId,
        p_processor_request_id: processorRequestId,
        p_raw_extraction: normalized.rawExtraction,
        p_supplier_name: normalized.supplierName,
        p_invoice_number: normalized.invoiceNumber,
        p_invoice_date: normalized.invoiceDate,
        p_subtotal: normalized.subtotal,
        p_tax_total: normalized.taxTotal,
        p_charges_total: normalized.chargesTotal,
        p_discount_total: normalized.discountTotal,
        p_grand_total: normalized.grandTotal,
        p_totals_mismatch: normalized.totalsMismatchWarning,
        p_lines: normalized.lines,
      },
    );

    if (completeError) {
      throw new OcrProviderError(
        "OCR_PERSIST_FAILED",
        "Extracted invoice lines could not be saved.",
        500,
      );
    }

    return completeData;
  } catch (error) {
    const errorCode =
      error instanceof OcrProviderError ? error.code : "OCR_PROCESSING_ERROR";
    const errorMessage =
      error instanceof OcrProviderError
        ? error.message
        : "Invoice OCR processing failed.";
    const statusCode = error instanceof OcrProviderError ? error.statusCode : 500;
    const diagnostics =
      error instanceof OcrProviderError ? error.diagnostics : undefined;

    // Safe server-side diagnostics only: never log AI_API_KEY or raw invoice bytes.
    console.error("[OCR_JOB_FAILED]", {
      storeId,
      jobId,
      invoiceId: claim.invoice.id,
      errorCode,
      httpStatus: diagnostics?.upstreamStatus ?? statusCode,
      provider: diagnostics?.provider ?? null,
      model: diagnostics?.model ?? null,
      responseErrorMessage:
        diagnostics?.upstreamErrorMessage ??
        (error instanceof Error ? error.message : "Unknown OCR error"),
    });

    await supabase.rpc("fail_ocr_job", {
      p_store_id: storeId,
      p_job_id: jobId,
      p_processor_request_id: processorRequestId,
      p_error_code: errorCode,
    });

    throw new PurchaseServiceError(errorCode, errorMessage, statusCode);
  }
}

export async function getInvoiceStatus(
  supabase: SupabaseClient,
  storeId: string,
  invoiceId: string,
) {
  await requireAuthenticatedUser(supabase);

  const [invoiceRes, jobRes] = await Promise.all([
    supabase
      .from("purchase_invoices")
      .select("id, status, totals_mismatch_warning, updated_at")
      .eq("id", invoiceId)
      .eq("store_id", storeId)
      .maybeSingle<{
        id: string;
        status: string;
        totals_mismatch_warning: boolean;
        updated_at: string;
      }>(),
    supabase
      .from("ocr_jobs")
      .select(
        "id, store_id, invoice_id, status, attempt_count, max_attempts, locked_until, processor_request_id, last_error_code, created_at, updated_at",
      )
      .eq("invoice_id", invoiceId)
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<OcrJobRecord>(),
  ]);

  if (invoiceRes.error || jobRes.error) {
    throw new PurchaseServiceError(
      "STATUS_READ_FAILED",
      "Unable to check invoice processing status.",
      500,
    );
  }

  if (!invoiceRes.data) {
    throw new PurchaseServiceError(
      "INVOICE_NOT_FOUND",
      "Invoice not found in this store.",
      404,
    );
  }

  return {
    invoiceId: invoiceRes.data.id,
    invoiceStatus: invoiceRes.data.status,
    totalsMismatchWarning: invoiceRes.data.totals_mismatch_warning,
    updatedAt: invoiceRes.data.updated_at,
    latestJob: jobRes.data ?? null,
  };
}

export async function getInvoiceDetail(
  supabase: SupabaseClient,
  storeId: string,
  invoiceId: string,
): Promise<InvoiceDetailResponse> {
  await requireAuthenticatedUser(supabase);

  const [invoiceRes, jobRes, linesRes] = await Promise.all([
    supabase
      .from("purchase_invoices")
      .select(
        "id, store_id, supplier_id, supplier_name_extracted, invoice_number, invoice_date, storage_path, original_mime_type, file_size_bytes, subtotal, tax_total, charges_total, discount_total, grand_total, totals_mismatch_warning, status, confirmed_at, created_at, updated_at",
      )
      .eq("id", invoiceId)
      .eq("store_id", storeId)
      .maybeSingle<PurchaseInvoiceRecord>(),
    supabase
      .from("ocr_jobs")
      .select(
        "id, store_id, invoice_id, status, attempt_count, max_attempts, locked_until, processor_request_id, last_error_code, created_at, updated_at",
      )
      .eq("invoice_id", invoiceId)
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<OcrJobRecord>(),
    supabase
      .from("purchase_invoice_lines")
      .select(
        "id, store_id, invoice_id, line_number, raw_description, matched_product_id, proposed_product_name, proposed_selling_price, proposed_reorder_level, quantity_purchased, purchase_unit_label, units_per_purchase_unit, base_unit_label, quantity_base_units, unit_rate_ex_tax, tax_rate_percent, tax_amount, line_net_amount, line_total_payable, inventory_cost_per_base_unit, mrp, batch_code, expiry_date, confidence, review_status, warnings",
      )
      .eq("invoice_id", invoiceId)
      .eq("store_id", storeId)
      .order("line_number", { ascending: true })
      .returns<PurchaseInvoiceLineRecord[]>(),
  ]);

  if (invoiceRes.error || jobRes.error || linesRes.error) {
    throw new PurchaseServiceError(
      "INVOICE_READ_FAILED",
      "Unable to load invoice details.",
      500,
    );
  }

  if (!invoiceRes.data) {
    throw new PurchaseServiceError(
      "INVOICE_NOT_FOUND",
      "Invoice not found in this store.",
      404,
    );
  }

  return {
    invoice: mapInvoiceRow(invoiceRes.data),
    latestJob: jobRes.data ?? null,
    lines: (linesRes.data ?? []).map(mapLineRow),
  };
}

export async function updateInvoiceReviewLines(
  supabase: SupabaseClient,
  storeId: string,
  invoiceId: string,
  rawPayload: UpdateInvoiceLinesPayload,
): Promise<InvoiceDetailResponse> {
  await requireAuthenticatedUser(supabase);

  const parsed = updateInvoiceLinesPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new PurchaseServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid invoice review update.",
      400,
    );
  }

  const detail = await getInvoiceDetail(supabase, storeId, invoiceId);
  if (
    detail.invoice.status === "CONFIRMED" ||
    detail.invoice.status === "REJECTED"
  ) {
    throw new PurchaseServiceError(
      "INVOICE_FINALIZED",
      "Confirmed or rejected invoices cannot be edited.",
      409,
    );
  }

  const input = parsed.data;
  if (
    input.supplierName !== undefined ||
    input.invoiceNumber !== undefined ||
    input.invoiceDate !== undefined
  ) {
    const { error: headerErr } = await supabase
      .from("purchase_invoices")
      .update({
        supplier_name_extracted: input.supplierName ?? null,
        invoice_number: input.invoiceNumber ?? null,
        invoice_date: input.invoiceDate ?? null,
      })
      .eq("id", invoiceId)
      .eq("store_id", storeId);

    if (headerErr) {
      throw new PurchaseServiceError(
        "INVOICE_UPDATE_FAILED",
        "Unable to update invoice header.",
        500,
      );
    }
  }

  for (const line of input.lines) {
    const metrics = computeReviewedLineMetrics({
      quantityPurchased: line.quantityPurchased ?? null,
      unitsPerPurchaseUnit: line.unitsPerPurchaseUnit ?? null,
      lineTotalPayable: line.lineTotalPayable ?? null,
    });

    const { error: lineErr } = await supabase
      .from("purchase_invoice_lines")
      .update({
        matched_product_id: line.matchedProductId ?? null,
        proposed_product_name: line.proposedProductName ?? null,
        proposed_selling_price: line.proposedSellingPrice ?? null,
        proposed_reorder_level: line.proposedReorderLevel ?? null,
        quantity_purchased: line.quantityPurchased ?? null,
        purchase_unit_label: line.purchaseUnitLabel ?? null,
        units_per_purchase_unit: line.unitsPerPurchaseUnit ?? null,
        base_unit_label: line.baseUnitLabel ?? null,
        quantity_base_units: metrics.quantityBaseUnits,
        line_net_amount: line.lineNetAmount ?? null,
        tax_amount: line.taxAmount ?? null,
        line_total_payable: line.lineTotalPayable ?? null,
        inventory_cost_per_base_unit: metrics.inventoryCostPerBaseUnit,
        mrp: line.mrp ?? null,
        batch_code: line.batchCode ?? null,
        expiry_date: line.expiryDate ?? null,
        review_status: line.reviewStatus,
      })
      .eq("id", line.id)
      .eq("invoice_id", invoiceId)
      .eq("store_id", storeId);

    if (lineErr) {
      throw new PurchaseServiceError(
        "LINE_UPDATE_FAILED",
        "Unable to save reviewed invoice line.",
        500,
      );
    }
  }

  return getInvoiceDetail(supabase, storeId, invoiceId);
}

export async function confirmPurchaseInvoice(
  supabase: SupabaseClient,
  storeId: string,
  invoiceId: string,
  rawBody: { idempotencyKey?: string },
) {
  await requireAuthenticatedUser(supabase);

  const parsed = confirmInvoiceSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new PurchaseServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Idempotency key is required.",
      400,
    );
  }

  const { data, error } = await supabase.rpc("confirm_purchase_invoice", {
    p_store_id: storeId,
    p_invoice_id: invoiceId,
    p_idempotency_key: parsed.data.idempotencyKey,
  });

  if (error) {
    const msg = error.message ?? "";
    if (
      msg.includes("MISSING_PACK_CONVERSION") ||
      msg.includes("MISSING_PURCHASE_QUANTITY") ||
      msg.includes("MISSING_BASE_UNIT") ||
      msg.includes("MISSING_PRODUCT_MATCH") ||
      msg.includes("NO_CONFIRMED_LINES")
    ) {
      throw new PurchaseServiceError("CONVERSION_OR_LINE_INCOMPLETE", msg, 400);
    }
    if (msg.includes("INVOICE_NOT_REVIEWABLE")) {
      throw new PurchaseServiceError(
        "INVOICE_NOT_REVIEWABLE",
        "Invoice must be in NEEDS_REVIEW state before confirmation.",
        409,
      );
    }
    if (msg.includes("INVOICE_NOT_FOUND")) {
      throw new PurchaseServiceError(
        "INVOICE_NOT_FOUND",
        "Invoice not found in this store.",
        404,
      );
    }
    if (msg.includes("FORBIDDEN")) {
      throw new PurchaseServiceError(
        "FORBIDDEN",
        "Only store owners or managers can confirm purchases.",
        403,
      );
    }
    throw new PurchaseServiceError(
      "INVOICE_CONFIRM_FAILED",
      "Unable to confirm purchase invoice.",
      500,
    );
  }

  return data as {
    purchase: { id: string; grand_total: number; purchase_date: string };
    createdProductsCount: number;
    createdBatchesCount: number;
    idempotentReplay: boolean;
  };
}

export async function rejectPurchaseInvoice(
  supabase: SupabaseClient,
  storeId: string,
  invoiceId: string,
): Promise<PurchaseInvoiceRecord> {
  await requireAuthenticatedUser(supabase);

  const { data, error } = await supabase
    .from("purchase_invoices")
    .update({ status: "REJECTED" })
    .eq("id", invoiceId)
    .eq("store_id", storeId)
    .neq("status", "CONFIRMED")
    .select(
      "id, store_id, supplier_id, supplier_name_extracted, invoice_number, invoice_date, storage_path, original_mime_type, file_size_bytes, subtotal, tax_total, charges_total, discount_total, grand_total, totals_mismatch_warning, status, confirmed_at, created_at, updated_at",
    )
    .maybeSingle<PurchaseInvoiceRecord>();

  if (error) {
    throw new PurchaseServiceError(
      "INVOICE_REJECT_FAILED",
      "Unable to reject invoice.",
      500,
    );
  }

  if (!data) {
    throw new PurchaseServiceError(
      "INVOICE_NOT_REJECTABLE",
      "Invoice was not found or is already confirmed.",
      409,
    );
  }

  return mapInvoiceRow(data);
}
