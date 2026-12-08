import { z } from "zod";

const nullableConfidence = z.number().min(0).max(1).nullable().optional();

const nullableExtractedField = z.object({
  value: z.string().trim().min(1).nullable(),
  confidence: nullableConfidence,
});

const nullableIsoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();

const nullablePositiveNumber = z.number().finite().positive().nullable();
const nullableNonNegativeNumber = z.number().finite().min(0).nullable();

export const rawOcrLineSchema = z.object({
  raw_description: z.string().trim().min(1),
  proposed_product_name: z.string().trim().min(1).nullable().optional(),
  quantity_purchased: nullablePositiveNumber,
  purchase_unit_label: z.string().trim().min(1).nullable(),
  units_per_purchase_unit: nullablePositiveNumber,
  base_unit_label: z.string().trim().min(1).nullable(),
  quantity_base_units: nullablePositiveNumber.optional(),
  unit_rate_ex_tax: nullableNonNegativeNumber.optional().default(null),
  tax_rate_percent: nullableNonNegativeNumber.optional().default(null),
  tax_amount: nullableNonNegativeNumber.optional().default(null),
  line_net_amount: nullableNonNegativeNumber.optional().default(null),
  line_total_payable: nullableNonNegativeNumber.optional().default(null),
  mrp: nullableNonNegativeNumber.optional().default(null),
  batch_code: z.string().trim().min(1).nullable().optional().default(null),
  expiry_date: nullableIsoDate.optional().default(null),
  confidence: nullableConfidence,
  warnings: z.array(z.string().trim().min(1)).optional().default([]),
});

export const rawOcrExtractionSchema = z.object({
  supplier_name: nullableExtractedField.optional().default({
    value: null,
    confidence: null,
  }),
  invoice_number: nullableExtractedField.optional().default({
    value: null,
    confidence: null,
  }),
  invoice_date: z
    .object({
      value: nullableIsoDate,
      confidence: nullableConfidence,
    })
    .optional()
    .default({ value: null, confidence: null }),
  currency: z.literal("INR").optional().default("INR"),
  lines: z.array(rawOcrLineSchema).min(1),
  totals: z
    .object({
      subtotal: nullableNonNegativeNumber.optional().default(null),
      tax_total: nullableNonNegativeNumber.optional().default(null),
      charges_total: nullableNonNegativeNumber.optional().default(null),
      discount_total: nullableNonNegativeNumber.optional().default(null),
      grand_total: nullableNonNegativeNumber.optional().default(null),
    })
    .optional()
    .default({
      subtotal: null,
      tax_total: null,
      charges_total: null,
      discount_total: null,
      grand_total: null,
    }),
  needs_review: z.boolean().optional().default(true),
});

export type RawOcrExtraction = z.infer<typeof rawOcrExtractionSchema>;
export type RawOcrLine = z.infer<typeof rawOcrLineSchema>;
