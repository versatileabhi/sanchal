import { getStoreAvailability } from "@/features/inventory/service";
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
    const productId = url.searchParams.get("productId") ?? undefined;
    if (productId && !isValidUuid(productId)) {
      return errorResponse("INVALID_PRODUCT_ID", "Invalid product ID.", 400);
    }

    const supabase = await createSupabaseServerClient();
    const availability = await getStoreAvailability(supabase, storeId, productId);
    return okResponse({ availability }, 200);
  } catch (error) {
    return handleStoreRouteError(
      error,
      "Unable to load derived stock availability.",
    );
  }
}
