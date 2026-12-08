import { z } from "zod";

export const counterSaleItemInputSchema = z.object({
  productId: z.string().uuid("Select a valid product."),
  quantityBaseUnits: z
    .number()
    .finite("Quantity must be a valid number.")
    .positive("Quantity must be greater than zero.")
    .max(100_000, "Quantity exceeds single-sale limit."),
});

export const createCounterSaleSchema = z
  .object({
    items: z
      .array(counterSaleItemInputSchema)
      .min(1, "Select at least one product to sell.")
      .max(25, "Too many line items in one counter sale."),
    paymentMode: z.enum(["CASH", "UPI", "KHATA"]),
    upiMarkedReceived: z.boolean().optional().default(false),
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
  });

export type CreateCounterSaleInput = z.input<typeof createCounterSaleSchema>;
