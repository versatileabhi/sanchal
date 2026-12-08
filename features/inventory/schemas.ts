import { z } from "zod";
import {
  ADJUSTMENT_REASON_CATEGORIES,
  type AdjustmentReasonCategory,
  type StockMovementType,
} from "./types";

export const inventoryAdjustmentSchema = z
  .object({
    productId: z.string().uuid("Select a valid product."),
    batchId: z.string().uuid("Select a valid batch.").optional().nullable(),
    reasonCategory: z.enum(ADJUSTMENT_REASON_CATEGORIES),
    reasonDetail: z
      .string()
      .trim()
      .min(2, "Provide a short reason note (at least 2 characters).")
      .max(200, "Reason note must be 200 characters or fewer."),
    quantityDeltaBaseUnits: z
      .number()
      .finite("Quantity must be a valid number.")
      .refine((n) => n !== 0, "Adjustment quantity cannot be zero."),
    movementType: z
      .enum(["OPENING", "ADJUSTMENT", "DAMAGED", "EXPIRED", "RETURN"])
      .optional(),
    openingExpiryDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format.")
      .optional()
      .or(z.literal("")),
    idempotencyKey: z.string().trim().max(128).optional(),
  })
  .superRefine((value, ctx) => {
    if (
      (value.reasonCategory === "damage" ||
        value.reasonCategory === "spoilage" ||
        value.reasonCategory === "breakage") &&
      value.quantityDeltaBaseUnits > 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantityDeltaBaseUnits"],
        message: "Damage, spoilage, and breakage adjustments must deduct stock (negative delta).",
      });
    }
    if (
      value.reasonCategory === "returns" &&
      value.quantityDeltaBaseUnits < 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantityDeltaBaseUnits"],
        message: "Customer/supplier return adjustments must add stock (positive delta).",
      });
    }
  });

export type InventoryAdjustmentInput = z.input<
  typeof inventoryAdjustmentSchema
>;

export function resolveAdjustmentMovementType(
  reasonCategory: AdjustmentReasonCategory,
  explicitType?: "OPENING" | "ADJUSTMENT" | "DAMAGED" | "EXPIRED" | "RETURN",
): StockMovementType {
  if (explicitType) {
    return explicitType;
  }
  switch (reasonCategory) {
    case "damage":
    case "breakage":
      return "DAMAGED";
    case "spoilage":
      return "EXPIRED";
    case "returns":
      return "RETURN";
    case "correction":
      return "ADJUSTMENT";
  }
}
