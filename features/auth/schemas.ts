import { z } from "zod";
import { SUPPORTED_LANGUAGES } from "@/lib/i18n/types";

export const languagePreferenceSchema = z.object({
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES),
});

export const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password is too long."),
});

export const signUpSchema = signInSchema.extend({
  displayName: z
    .string()
    .trim()
    .min(2, "Enter your name (at least 2 characters).")
    .max(80, "Name must be 80 characters or fewer."),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).default("en"),
});

export type LanguagePreferenceInput = z.infer<typeof languagePreferenceSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
