import { updateStoreProduct } from "@/features/catalog/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ storeId: string; productId: string }> },
) {
  try {
    const { storeId, productId } = await context.params;
    if (!isValidUuid(storeId) || !isValidUuid(productId)) {
      return errorResponse(
        "INVALID_PARAMS",
        "Invalid store or product identifier.",
        400,
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return errorResponse(
        "INVALID_JSON",
        "Request body must be a JSON object.",
        400,
      );
    }

    const supabase = await createSupabaseServerClient();
    const product = await updateStoreProduct(supabase, storeId, productId, body);
    return okResponse({ product }, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to update product.");
  }
}
