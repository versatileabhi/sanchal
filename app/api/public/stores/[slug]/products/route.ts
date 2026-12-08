import {
  getPublicStoreBySlug,
  getPublicStoreProducts,
} from "@/features/storefront/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabasePublicAnonClient } from "@/lib/supabase/public";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const url = new URL(request.url);
    const query = url.searchParams.get("query") ?? undefined;
    const categoryId = url.searchParams.get("category") ?? undefined;

    if (categoryId && !isValidUuid(categoryId)) {
      return errorResponse(
        "INVALID_CATEGORY_ID",
        "Invalid category filter.",
        400,
      );
    }

    const supabase = createSupabasePublicAnonClient();
    const store = await getPublicStoreBySlug(supabase, slug);
    if (!store) {
      return errorResponse("STORE_NOT_FOUND", "Store catalogue not found.", 404);
    }

    const products = await getPublicStoreProducts(supabase, slug, {
      query,
      categoryId,
    });

    return okResponse({ store, products }, 200);
  } catch (error) {
    return handleStoreRouteError(
      error,
      "Unable to load public store catalogue.",
    );
  }
}
