import type { ProductCatalogItem } from "@/features/catalog/types";
import {
  rawOcrExtractionSchema,
  type RawOcrExtraction,
} from "@/lib/ai/schemas";

export interface OcrProviderDiagnostics {
  provider?: string;
  model?: string;
  upstreamStatus?: number;
  upstreamErrorMessage?: string;
}

export class OcrProviderError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 502,
    public readonly diagnostics?: OcrProviderDiagnostics,
  ) {
    super(message);
    this.name = "OcrProviderError";
  }
}

export interface NormalizedOcrLine {
  rawDescription: string;
  matchedProductId: string | null;
  proposedProductName: string | null;
  quantityPurchased: number | null;
  purchaseUnitLabel: string | null;
  unitsPerPurchaseUnit: number | null;
  baseUnitLabel: string | null;
  quantityBaseUnits: number | null;
  unitRateExTax: number | null;
  taxRatePercent: number | null;
  taxAmount: number | null;
  lineNetAmount: number | null;
  lineTotalPayable: number | null;
  inventoryCostPerBaseUnit: number | null;
  mrp: number | null;
  batchCode: string | null;
  expiryDate: string | null;
  confidence: number | null;
  warnings: string[];
}

export interface NormalizedOcrResult {
  rawExtraction: RawOcrExtraction;
  supplierName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  subtotal: number | null;
  taxTotal: number | null;
  chargesTotal: number | null;
  discountTotal: number | null;
  grandTotal: number | null;
  totalsMismatchWarning: boolean;
  lines: NormalizedOcrLine[];
}

const TOTAL_ROUNDING_TOLERANCE_INR = 2.0;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function proposeCandidateProduct(
  description: string,
  catalog: ReadonlyArray<
    Pick<
      ProductCatalogItem,
      | "id"
      | "name"
      | "normalized_name"
      | "base_unit_label"
      | "default_purchase_unit_label"
      | "default_units_per_purchase_unit"
      | "aliases"
    >
  >,
) {
  const needle = description.trim().toLowerCase().replace(/\s+/g, " ");
  if (!needle) return null;

  for (const product of catalog) {
    if (product.normalized_name === needle) {
      return product;
    }
    if (product.aliases.some((a) => a.normalised_alias === needle)) {
      return product;
    }
  }

  const tokens = needle.split(" ").filter((t) => t.length >= 3);
  if (tokens.length === 0) return null;

  let bestMatch: (typeof catalog)[number] | null = null;
  let bestScore = 0;

  for (const product of catalog) {
    const haystack = [
      product.normalized_name,
      ...product.aliases.map((a) => a.normalised_alias),
    ].join(" ");
    const hits = tokens.filter((t) => haystack.includes(t)).length;
    const score = hits / tokens.length;
    if (score >= 0.6 && score > bestScore) {
      bestScore = score;
      bestMatch = product;
    }
  }

  return bestMatch;
}

/**
 * Validates raw OCR JSON strictly and computes deterministic base-unit conversions,
 * tax-inclusive unit cost, warnings, and candidate catalogue proposals.
 */
export function normalizeAndValidateOcrOutput(
  rawJson: unknown,
  existingCatalog: ReadonlyArray<
    Pick<
      ProductCatalogItem,
      | "id"
      | "name"
      | "normalized_name"
      | "base_unit_label"
      | "default_purchase_unit_label"
      | "default_units_per_purchase_unit"
      | "aliases"
    >
  > = [],
): NormalizedOcrResult {
  const parsed = rawOcrExtractionSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new OcrProviderError(
      "OCR_SCHEMA_VALIDATION_FAILED",
      "OCR provider returned an invalid extraction payload.",
      502,
    );
  }

  const data = parsed.data;
  let payableLinesSum = 0;
  let hasLinePayables = false;

  const lines: NormalizedOcrLine[] = data.lines.map((line) => {
    const warnings = new Set<string>(line.warnings);
    const candidate = proposeCandidateProduct(
      line.proposed_product_name ?? line.raw_description,
      existingCatalog,
    );

    const purchaseUnit =
      line.purchase_unit_label?.toLowerCase() ??
      candidate?.default_purchase_unit_label ??
      null;
    const baseUnit =
      candidate?.base_unit_label ?? line.base_unit_label?.toLowerCase() ?? null;

    // Suggest product default conversion factor when OCR omitted it, but always flag for merchant review
    const effectiveFactor =
      line.units_per_purchase_unit ??
      (purchaseUnit &&
      candidate?.default_purchase_unit_label === purchaseUnit &&
      candidate.default_units_per_purchase_unit
        ? candidate.default_units_per_purchase_unit
        : null);

    if (
      line.quantity_purchased === null ||
      effectiveFactor === null ||
      !baseUnit
    ) {
      warnings.add("conversion_requires_merchant_review");
    } else if (line.units_per_purchase_unit === null) {
      warnings.add("conversion_prefilled_from_product_default");
    }

    if (!line.expiry_date) {
      warnings.add("expiry_not_visible");
    }

    const quantityBaseUnits =
      line.quantity_purchased !== null && effectiveFactor !== null
        ? roundTo(line.quantity_purchased * effectiveFactor, 3)
        : null;

    const lineTotalPayable =
      line.line_total_payable ??
      (line.line_net_amount !== null && line.tax_amount !== null
        ? roundTo(line.line_net_amount + line.tax_amount, 2)
        : line.line_net_amount);

    if (lineTotalPayable !== null) {
      payableLinesSum += lineTotalPayable;
      hasLinePayables = true;
    }

    const inventoryCostPerBaseUnit =
      lineTotalPayable !== null &&
      quantityBaseUnits !== null &&
      quantityBaseUnits > 0
        ? roundTo(lineTotalPayable / quantityBaseUnits, 4)
        : null;

    return {
      rawDescription: line.raw_description,
      matchedProductId: candidate?.id ?? null,
      proposedProductName:
        line.proposed_product_name ?? line.raw_description ?? null,
      quantityPurchased: line.quantity_purchased,
      purchaseUnitLabel: purchaseUnit,
      unitsPerPurchaseUnit: effectiveFactor,
      baseUnitLabel: baseUnit,
      quantityBaseUnits,
      unitRateExTax: line.unit_rate_ex_tax,
      taxRatePercent: line.tax_rate_percent,
      taxAmount: line.tax_amount,
      lineNetAmount: line.line_net_amount,
      lineTotalPayable,
      inventoryCostPerBaseUnit,
      mrp: line.mrp,
      // Never invent batch codes or expiry dates
      batchCode: line.batch_code ?? null,
      expiryDate: line.expiry_date ?? null,
      confidence: line.confidence ?? null,
      warnings: Array.from(warnings),
    };
  });

  const expectedGrand =
    hasLinePayables
      ? roundTo(
          payableLinesSum +
            (data.totals.charges_total ?? 0) -
            (data.totals.discount_total ?? 0),
          2,
        )
      : null;

  const totalsMismatchWarning =
    data.totals.grand_total !== null &&
    expectedGrand !== null &&
    Math.abs(data.totals.grand_total - expectedGrand) >
      TOTAL_ROUNDING_TOLERANCE_INR;

  return {
    rawExtraction: data,
    supplierName: data.supplier_name.value,
    invoiceNumber: data.invoice_number.value,
    invoiceDate: data.invoice_date.value,
    subtotal: data.totals.subtotal,
    taxTotal: data.totals.tax_total,
    chargesTotal: data.totals.charges_total,
    discountTotal: data.totals.discount_total,
    grandTotal: data.totals.grand_total,
    totalsMismatchWarning,
    lines,
  };
}

const INVOICE_OCR_PROMPT = `Extract structured Indian wholesale kirana supplier invoice JSON strictly matching this schema:
{
  "supplier_name": { "value": string | null, "confidence": number | null },
  "invoice_number": { "value": string | null, "confidence": number | null },
  "invoice_date": { "value": "YYYY-MM-DD" | null, "confidence": number | null },
  "currency": "INR",
  "lines": [
    {
      "raw_description": string,
      "proposed_product_name": string | null,
      "quantity_purchased": number | null,
      "purchase_unit_label": string | null,
      "units_per_purchase_unit": number | null,
      "base_unit_label": string | null,
      "unit_rate_ex_tax": number | null,
      "tax_rate_percent": number | null,
      "tax_amount": number | null,
      "line_net_amount": number | null,
      "line_total_payable": number | null,
      "mrp": number | null,
      "batch_code": string | null,
      "expiry_date": "YYYY-MM-DD" | null,
      "confidence": number | null,
      "warnings": string[]
    }
  ],
  "totals": {
    "subtotal": number | null,
    "tax_total": number | null,
    "charges_total": number | null,
    "discount_total": number | null,
    "grand_total": number | null
  },
  "needs_review": true
}
Rules:
- Return JSON only, no markdown fences.
- If a batch_code, expiry_date, units_per_purchase_unit, tax, or price is not clearly visible, return null (NEVER invent values).`;

function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function sanitizeUpstreamErrorMessage(
  rawText: string,
  apiKey?: string,
): string | undefined {
  let text = rawText.trim();
  if (!text) return undefined;
  if (apiKey) {
    text = text.split(apiKey).join("[REDACTED]");
  }
  text = text.replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED]");
  return text.slice(0, 500);
}

async function readSafeProviderErrorMessage(
  response: Response,
  apiKey?: string,
): Promise<string | undefined> {
  try {
    const rawBody = await response.text();
    if (!rawBody.trim()) return undefined;
    try {
      const parsed = JSON.parse(rawBody) as {
        error?: { message?: unknown };
        message?: unknown;
      };
      const candidate =
        typeof parsed?.error?.message === "string"
          ? parsed.error.message
          : typeof parsed?.message === "string"
            ? parsed.message
            : rawBody;
      return sanitizeUpstreamErrorMessage(candidate, apiKey);
    } catch {
      return sanitizeUpstreamErrorMessage(rawBody, apiKey);
    }
  } catch {
    return undefined;
  }
}

function parseProviderJsonText(
  rawText: string,
  diagnostics?: OcrProviderDiagnostics,
): unknown {
  const cleaned = stripMarkdownCodeFences(rawText);
  if (!cleaned) {
    throw new OcrProviderError(
      "OCR_EMPTY_RESPONSE",
      "Invoice OCR provider returned no structured output.",
      502,
      diagnostics,
    );
  }
  try {
    return JSON.parse(cleaned) as unknown;
  } catch {
    throw new OcrProviderError(
      "OCR_INVALID_JSON",
      "Invoice OCR provider returned malformed JSON.",
      502,
      diagnostics,
    );
  }
}

function extractGeminiResponseText(
  parts: Array<{ text?: string; thought?: boolean }> | undefined,
): string | null {
  if (!parts || parts.length === 0) {
    return null;
  }
  const textParts = parts
    .filter((part) => part.thought !== true && typeof part.text === "string")
    .map((part) => part.text!.trim())
    .filter((text) => text.length > 0);

  if (textParts.length === 0) {
    return null;
  }

  // Prefer a single part that already looks like a complete JSON or fenced JSON payload
  const jsonCandidate = textParts.find((part) => {
    const cleaned = stripMarkdownCodeFences(part);
    return cleaned.startsWith("{") || cleaned.startsWith("[");
  });
  return jsonCandidate ?? textParts.join("\n");
}

async function throwProviderHttpError(
  response: Response,
  context: { provider: string; model: string; apiKey?: string },
): Promise<never> {
  const upstreamErrorMessage = await readSafeProviderErrorMessage(
    response,
    context.apiKey,
  );
  const diagnostics: OcrProviderDiagnostics = {
    provider: context.provider,
    model: context.model,
    upstreamStatus: response.status,
    upstreamErrorMessage,
  };

  if (response.status === 429) {
    throw new OcrProviderError(
      "OCR_PROVIDER_RATE_LIMITED",
      "OCR rate limit reached — please wait a few seconds and retry.",
      429,
      diagnostics,
    );
  }
  throw new OcrProviderError(
    `OCR_PROVIDER_HTTP_${response.status}`,
    "Invoice OCR provider request failed.",
    502,
    diagnostics,
  );
}

/**
 * Calls the configured multimodal AI provider within a strict bounded timeout.
 * Keeps provider SDK details isolated behind this adapter.
 */
export async function extractInvoiceWithProvider(params: {
  bytes: Uint8Array;
  mimeType: string;
  timeoutMs?: number;
}): Promise<unknown> {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase();
  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.AI_MODEL_INVOICE?.trim();
  const timeoutMs = params.timeoutMs ?? 45_000;

  if (!provider || !apiKey) {
    throw new OcrProviderError(
      "OCR_PROVIDER_NOT_CONFIGURED",
      "Configure AI_PROVIDER and AI_API_KEY on the server to process invoices.",
      503,
    );
  }

  let activeModel = model;
  const base64Data = Buffer.from(params.bytes).toString("base64");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (provider === "gemini") {
      const targetModel = model || "gemini-3.5-flash-lite";
      activeModel = targetModel;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        targetModel,
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: INVOICE_OCR_PROMPT },
                {
                  inline_data: {
                    mime_type: params.mimeType,
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0,
          },
        }),
      });

      if (!response.ok) {
        await throwProviderHttpError(response, {
          provider,
          model: targetModel,
          apiKey,
        });
      }

      const json = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
      };
      const text = extractGeminiResponseText(
        json.candidates?.[0]?.content?.parts,
      );
      if (!text) {
        throw new OcrProviderError(
          "OCR_EMPTY_RESPONSE",
          "Invoice OCR provider returned no structured output.",
          502,
          { provider, model: targetModel, upstreamStatus: response.status },
        );
      }
      return parseProviderJsonText(text, {
        provider,
        model: targetModel,
        upstreamStatus: response.status,
      });
    }

    if (provider === "openai") {
      const targetModel = model || "gpt-4o-mini";
      activeModel = targetModel;
      const response = await fetch(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: targetModel,
            temperature: 0,
            response_format: { type: "json_object" },
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: INVOICE_OCR_PROMPT },
                  {
                    type: "image_url",
                    image_url: {
                      url: `data:${params.mimeType};base64,${base64Data}`,
                    },
                  },
                ],
              },
            ],
          }),
        },
      );

      if (!response.ok) {
        await throwProviderHttpError(response, {
          provider,
          model: targetModel,
          apiKey,
        });
      }

      const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json.choices?.[0]?.message?.content;
      if (!text) {
        throw new OcrProviderError(
          "OCR_EMPTY_RESPONSE",
          "Invoice OCR provider returned no structured output.",
          502,
          { provider, model: targetModel, upstreamStatus: response.status },
        );
      }
      return parseProviderJsonText(text, {
        provider,
        model: targetModel,
        upstreamStatus: response.status,
      });
    }

    throw new OcrProviderError(
      "UNSUPPORTED_AI_PROVIDER",
      `Unsupported AI_PROVIDER '${provider}'. Use 'gemini' or 'openai'.`,
      400,
      { provider, model: activeModel },
    );
  } catch (error) {
    if (error instanceof OcrProviderError) {
      throw error;
    }
    if (
      controller.signal.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      throw new OcrProviderError(
        "OCR_TIMEOUT",
        "Invoice OCR exceeded the bounded processing timeout.",
        504,
        { provider, model: activeModel },
      );
    }
    const rawErrMessage =
      error instanceof Error ? error.message : "Unknown provider error";
    throw new OcrProviderError(
      "OCR_PROVIDER_FAILURE",
      "Failed to extract invoice lines.",
      502,
      {
        provider,
        model: activeModel,
        upstreamErrorMessage: sanitizeUpstreamErrorMessage(
          rawErrMessage,
          apiKey,
        ),
      },
    );
  } finally {
    clearTimeout(timer);
  }
}
