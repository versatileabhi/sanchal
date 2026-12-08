import { cookies } from "next/headers";
import {
  LANGUAGE_COOKIE_NAME,
  normalizeLanguage,
  type SupportedLanguage,
} from "./types";

/**
 * Resolves the active language from the persisted cookie (falling back to profile or 'en').
 */
export async function getRequestLanguage(
  profileLanguage?: string | null,
): Promise<SupportedLanguage> {
  const cookieStore = await cookies();
  const cookieLang = cookieStore.get(LANGUAGE_COOKIE_NAME)?.value;
  if (cookieLang) {
    return normalizeLanguage(cookieLang);
  }
  return normalizeLanguage(profileLanguage, "en");
}
