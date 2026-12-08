import { z } from "zod";

export const SUGGESTED_BASE_UNITS = [
  "packet",
  "piece",
  "gram",
  "kg",
  "ml",
  "litre",
  "dozen",
  "bottle",
] as const;

const isoDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format.")
  .optional()
  .or(z.literal(""));

export const createProductSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Product name must be at least 2 characters.")
    .max(120, "Product name must be 120 characters or fewer."),
  brand: z
    .string()
    .trim()
    .max(80, "Brand name is too long.")
    .optional()
    .or(z.literal("")),
  categoryId: z.string().uuid("Invalid category ID.").optional().or(z.literal("")),
  categoryName: z
    .string()
    .trim()
    .max(60, "Category name must be 60 characters or fewer.")
    .optional()
    .or(z.literal("")),
  barcode: z
    .string()
    .trim()
    .max(64, "Barcode is too long.")
    .optional()
    .or(z.literal("")),
  baseUnitLabel: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Canonical base unit is required (e.g. packet, piece, gram, ml).")
    .max(30, "Base unit label is too long."),
  defaultPurchaseUnitLabel: z
    .string()
    .trim()
    .toLowerCase()
    .max(30, "Purchase unit label is too long.")
    .optional()
    .or(z.literal("")),
  defaultUnitsPerPurchaseUnit: z
    .number()
    .positive("Pack conversion must be greater than zero.")
    .nullable()
    .optional(),
  sellingPrice: z
    .number()
    .min(0, "Selling price cannot be negative.")
    .max(1_000_000, "Selling price is out of range."),
  mrp: z
    .number()
    .min(0, "MRP cannot be negative.")
    .max(1_000_000, "MRP is out of range.")
    .nullable()
    .optional(),
  reorderLevel: z
    .number()
    .min(0, "Reorder level cannot be negative.")
    .max(1_000_000, "Reorder level is out of range.")
    .nullable()
    .optional(),
  openingQuantity: z
    .number()
    .min(0, "Opening stock cannot be negative.")
    .max(1_000_000, "Opening stock is out of range.")
    .default(0),
  openingExpiryDate: isoDateString,
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  idempotencyKey: z.string().trim().max(128).optional(),
});

export const updateProductSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Product name must be at least 2 characters.")
      .max(120, "Product name must be 120 characters or fewer.")
      .optional(),
    brand: z.string().trim().max(80).nullable().optional(),
    categoryId: z.string().uuid("Invalid category ID.").nullable().optional(),
    barcode: z.string().trim().max(64).nullable().optional(),
    baseUnitLabel: z.string().trim().toLowerCase().min(1).max(30).optional(),
    defaultPurchaseUnitLabel: z
      .string()
      .trim()
      .toLowerCase()
      .max(30)
      .nullable()
      .optional(),
    defaultUnitsPerPurchaseUnit: z
      .number()
      .positive("Pack conversion must be greater than zero.")
      .nullable()
      .optional(),
    sellingPrice: z.number().min(0).max(1_000_000).optional(),
    mrp: z.number().min(0).max(1_000_000).nullable().optional(),
    reorderLevel: z.number().min(0).max(1_000_000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

export type CreateProductInput = z.input<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
