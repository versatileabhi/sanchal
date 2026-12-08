export const SUPPORTED_LANGUAGES = ["mr", "hi", "en"] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const LANGUAGE_COOKIE_NAME = "sanchal_lang";

export function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return (
    typeof value === "string" &&
    (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
  );
}

export function normalizeLanguage(
  value: unknown,
  fallback: SupportedLanguage = "en",
): SupportedLanguage {
  return isSupportedLanguage(value) ? value : fallback;
}
