import { z } from "zod";

export const createCustomerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "Customer name must be at least 2 characters.")
    .max(100, "Customer name is too long."),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number is too long.")
    .optional()
    .or(z.literal("")),
  consentRecorded: z.boolean().optional().default(true),
});

export const recordKhataPaymentSchema = z.object({
  entryType: z.literal("PAYMENT_RECEIVED").default("PAYMENT_RECEIVED"),
  amount: z
    .number()
    .finite("Amount must be a valid number.")
    .positive("Repayment amount must be greater than zero.")
    .max(1_000_000, "Repayment amount is out of range."),
  paymentMethod: z.enum(["CASH", "UPI", "OTHER"]).default("CASH"),
  note: z.string().trim().max(200).optional().or(z.literal("")),
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
});

export type CreateCustomerInput = z.input<typeof createCustomerSchema>;
export type RecordKhataPaymentInput = z.input<typeof recordKhataPaymentSchema>;
