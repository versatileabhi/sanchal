import {
  AuthServiceError,
  getCurrentMerchantContext,
  updatePreferredLanguage,
} from "@/features/auth/service";
import { languagePreferenceSchema } from "@/features/auth/schemas";
import { errorResponse, okResponse } from "@/lib/api/response";
import { LANGUAGE_COOKIE_NAME } from "@/lib/i18n/types";
import { SupabaseConfigError } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const context = await getCurrentMerchantContext(supabase);

    if (!context) {
      return errorResponse("UNAUTHENTICATED", "Sign in required.", 401);
    }

    return okResponse(context, 200);
  } catch (error) {
    if (error instanceof SupabaseConfigError) {
      return errorResponse(
        "SUPABASE_NOT_CONFIGURED",
        "Supabase environment variables are not configured.",
        503,
      );
    }
    if (error instanceof AuthServiceError) {
      return errorResponse(error.code, error.message, error.statusCode);
    }
    return errorResponse("INTERNAL_ERROR", "Unable to load profile.", 500);
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = languagePreferenceSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        "VALIDATION_ERROR",
        "Preferred language must be mr, hi, or en.",
        400,
        { preferredLanguage: "Choose Marathi, Hindi, or English." },
      );
    }

    const supabase = await createSupabaseServerClient();
    const profile = await updatePreferredLanguage(
      supabase,
      parsed.data.preferredLanguage,
    );

    const response = okResponse({ profile }, 200);
    response.cookies.set(LANGUAGE_COOKIE_NAME, profile.preferred_language, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
    return response;
  } catch (error) {
    if (error instanceof SupabaseConfigError) {
      return errorResponse(
        "SUPABASE_NOT_CONFIGURED",
        "Supabase environment variables are not configured.",
        503,
      );
    }
    if (error instanceof AuthServiceError) {
      return errorResponse(error.code, error.message, error.statusCode);
    }
    return errorResponse(
      "INTERNAL_ERROR",
      "Unable to update language preference.",
      500,
    );
  }
}
