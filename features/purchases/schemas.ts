import { z } from "zod";

const optionalPositive = z.number().finite().positive().nullable().optional();
const optionalNonNegative = z.number().finite().min(0).nullable().optional();

export const updateInvoiceLineSchema = z.object({
  id: z.string().uuid("Invalid invoice line ID."),
  matchedProductId: z.string().uuid().nullable().optional(),
  proposedProductName: z.string().trim().max(120).nullable().optional(),
  proposedSellingPrice: optionalNonNegative,
  proposedReorderLevel: optionalNonNegative,
  quantityPurchased: optionalPositive,
  purchaseUnitLabel: z.string().trim().toLowerCase().max(30).nullable().optional(),
  unitsPerPurchaseUnit: optionalPositive,
  baseUnitLabel: z.string().trim().toLowerCase().max(30).nullable().optional(),
  lineNetAmount: optionalNonNegative,
  taxAmount: optionalNonNegative,
  lineTotalPayable: optionalNonNegative,
  mrp: optionalNonNegative,
  batchCode: z.string().trim().max(80).nullable().optional(),
  expiryDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD expiry date format.")
    .nullable()
    .optional(),
  reviewStatus: z
    .enum(["ACCEPTED", "EDITED", "REJECTED", "NEEDS_REVIEW"])
    .default("EDITED"),
});

export const updateInvoiceLinesPayloadSchema = z.object({
  supplierName: z.string().trim().max(120).nullable().optional(),
  invoiceNumber: z.string().trim().max(64).nullable().optional(),
  invoiceDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  lines: z.array(updateInvoiceLineSchema).min(1),
});

export const confirmInvoiceSchema = z.object({
  idempotencyKey: z
    .string()
    .trim()
    .min(4, "Idempotency key is required.")
    .max(128),
});

export type UpdateInvoiceLinesPayload = z.input<
  typeof updateInvoiceLinesPayloadSchema
>;
