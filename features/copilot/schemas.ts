import { z } from "zod";
import { SUPPORTED_LANGUAGES } from "@/lib/i18n/types";

export const copilotQuerySchema = z.object({
  query: z
    .string()
    .trim()
    .min(1, "Enter a question for Sanchal Saathi.")
    .max(300, "Question must be 300 characters or fewer."),
  languageHint: z.enum(SUPPORTED_LANGUAGES).optional(),
  selectedProductId: z.string().uuid("Invalid product selection.").optional(),
  expiryWindowDays: z.number().int().min(1).max(90).optional().default(14),
});

export type CopilotQueryInput = z.input<typeof copilotQuerySchema>;
