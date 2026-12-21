import { z } from "zod";
import { validateSplitAllocationsPaise } from "./split-pay";

export const counterSaleItemInputSchema = z.object({
  productId: z.string().uuid("Select a valid product."),
  quantityBaseUnits: z
    .number()
    .finite("Quantity must be a valid number.")
    .positive("Quantity must be greater than zero.")
    .max(100_000, "Quantity exceeds single-sale limit."),
  clearanceOfferId: z.string().uuid("Invalid clearance offer ID.").nullable().optional(),
  batchId: z.string().uuid("Invalid batch ID.").nullable().optional(),
});

export const splitPaymentAllocationSchema = z.object({
  paymentMode: z.enum(["CASH", "UPI", "KHATA"]),
  amountPaise: z
    .number()
    .int("Allocation amountPaise must be an integer.")
    .nonnegative("Allocation cannot be negative."),
  upiMarkedReceived: z.boolean().optional().default(false),
});

export const createCounterSaleSchema = z
  .object({
    items: z
      .array(counterSaleItemInputSchema)
      .min(1, "Select at least one product to sell.")
      .max(25, "Too many line items in one counter sale."),
    paymentMode: z.enum(["CASH", "UPI", "KHATA", "SPLIT"]),
    upiMarkedReceived: z.boolean().optional().default(false),
    paymentAllocations: z
      .array(splitPaymentAllocationSchema)
      .max(3)
      .optional(),
    discountTotal: z
      .number()
      .finite("Discount must be a valid number.")
      .min(0, "Discount cannot be negative.")
      .optional()
      .default(0),
    customerId: z.string().uuid("Invalid customer ID.").nullable().optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(4, "Idempotency key is required.")
      .max(128, "Idempotency key is too long."),
  })
  .superRefine((value, ctx) => {
    if (value.paymentMode === "KHATA" && !value.customerId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customerId"],
        message:
          "CUSTOMER_REQUIRED_FOR_KHATA: Select a same-store customer for Khata credit sales.",
      });
    }

    if (value.paymentMode === "SPLIT") {
      if (!value.paymentAllocations || value.paymentAllocations.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentAllocations"],
          message:
            "INVALID_SPLIT_ALLOCATIONS: Provide non-empty Cash/UPI/Khata allocations for SplitPay.",
        });
        return;
      }
      const totalPaise = value.paymentAllocations.reduce(
        (acc, a) => acc + a.amountPaise,
        0,
      );
      if (totalPaise <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentAllocations"],
          message:
            "INVALID_SPLIT_ALLOCATIONS: SplitPay total must be greater than zero.",
        });
        return;
      }
      const validation = validateSplitAllocationsPaise({
        grandTotalPaise: totalPaise,
        allocations: value.paymentAllocations,
        customerId: value.customerId,
      });
      if (!validation.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path:
            validation.errorCode === "CUSTOMER_REQUIRED_FOR_KHATA"
              ? ["customerId"]
              : ["paymentAllocations"],
          message: `${validation.errorCode}: ${validation.errorMessage}`,
        });
      }
    }
  });

export type CreateCounterSaleInput = z.input<typeof createCounterSaleSchema>;
