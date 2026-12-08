import { z } from "zod";
import { SUPPORTED_LANGUAGES } from "@/lib/i18n/types";

export const STORE_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

export const createStoreSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Shop name must be at least 2 characters.")
    .max(100, "Shop name must be 100 characters or fewer."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      STORE_SLUG_REGEX,
      "Slug must be 3-64 lowercase letters, numbers, or hyphens.",
    ),
  ownerDisplayName: z
    .string()
    .trim()
    .min(2, "Owner name must be at least 2 characters.")
    .max(80, "Owner name must be 80 characters or fewer.")
    .optional(),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).default("en"),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number is too long.")
    .optional()
    .or(z.literal("")),
  addressText: z
    .string()
    .trim()
    .max(240, "Address must be 240 characters or fewer.")
    .optional()
    .or(z.literal("")),
  upiVpa: z
    .string()
    .trim()
    .max(100, "UPI ID is too long.")
    .optional()
    .or(z.literal("")),
});

export type CreateStoreInput = z.infer<typeof createStoreSchema>;

export const updateStoreSettingsSchema = z
  .object({
    isPublic: z.boolean().optional(),
    isOpen: z.boolean().optional(),
    phone: z.string().trim().max(20).nullable().optional(),
    addressText: z.string().trim().max(240).nullable().optional(),
    upiVpa: z.string().trim().max(100).nullable().optional(),
  })
  .refine((val) => Object.keys(val).length > 0, {
    message: "Provide at least one store setting to update.",
  });

export type UpdateStoreSettingsInput = z.infer<typeof updateStoreSettingsSchema>;

/**
 * Generates a URL-safe default store slug from a merchant-entered shop name.
 */
export function toStoreSlug(storeName: string): string {
  const normalized = storeName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  if (normalized.length >= 3) {
    return normalized;
  }
  return normalized.length > 0 ? `${normalized}-store` : "";
}
