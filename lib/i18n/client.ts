"use client";

import { LANGUAGE_COOKIE_NAME, type SupportedLanguage } from "./types";

/**
 * Writes the selected interface language to a first-party cookie for SSR hydration.
 */
export function writeLanguageCookie(language: SupportedLanguage): void {
  if (typeof document === "undefined") {
    return;
  }
  document.cookie = `${LANGUAGE_COOKIE_NAME}=${language}; path=/; max-age=31536000; samesite=lax`;
}
