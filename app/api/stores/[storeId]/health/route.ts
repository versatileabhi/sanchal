import { getStoreHealthReport } from "@/features/health/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  request: Request,
  context: { params: Promise<{ storeId: string }> },
) {
  try {
    const { storeId } = await context.params;
    if (!isValidUuid(storeId)) {
      return errorResponse("INVALID_STORE_ID", "Invalid store ID.", 400);
    }

    const url = new URL(request.url);
    const windowParam = url.searchParams.get("windowDays");
    const persist = url.searchParams.get("persist") === "true";
    const expiryWindowDays = windowParam ? Number(windowParam) : 14;

    if (!Number.isFinite(expiryWindowDays) || expiryWindowDays < 1) {
      return errorResponse("INVALID_WINDOW", "Invalid expiry window days.", 400);
    }

    const supabase = await createSupabaseServerClient();
    const report = await getStoreHealthReport(supabase, storeId, {
      expiryWindowDays,
      persistSnapshot: persist,
    });
    return okResponse({ report }, 200);
  } catch (error) {
    return handleStoreRouteError(
      error,
      "Unable to compute Store Health Score.",
    );
  }
}
