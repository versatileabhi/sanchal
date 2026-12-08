import {
  createStoreOnboarding,
  StoreServiceError,
} from "@/features/stores/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { LANGUAGE_COOKIE_NAME } from "@/lib/i18n/types";
import { SupabaseConfigError } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return errorResponse(
        "INVALID_JSON",
        "Request body must be a JSON object.",
        400,
      );
    }

    const supabase = await createSupabaseServerClient();
    const store = await createStoreOnboarding(supabase, body);
    const lang =
      typeof (body as { preferredLanguage?: unknown }).preferredLanguage ===
      "string"
        ? (body as { preferredLanguage: string }).preferredLanguage
        : "en";

    const response = okResponse({ store }, 201);
    if (lang === "mr" || lang === "hi" || lang === "en") {
      response.cookies.set(LANGUAGE_COOKIE_NAME, lang, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
      });
    }
    return response;
  } catch (error) {
    if (error instanceof SupabaseConfigError) {
      return errorResponse(
        "SUPABASE_NOT_CONFIGURED",
        "Supabase environment variables are not configured.",
        503,
      );
    }
    if (error instanceof StoreServiceError) {
      return errorResponse(
        error.code,
        error.message,
        error.statusCode,
        error.fieldErrors,
      );
    }
    return errorResponse("INTERNAL_ERROR", "Unable to create store.", 500);
  }
}
