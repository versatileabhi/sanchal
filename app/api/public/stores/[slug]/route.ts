import { getPublicStoreBySlug } from "@/features/storefront/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError } from "@/lib/api/store-route";
import { createSupabasePublicAnonClient } from "@/lib/supabase/public";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const supabase = createSupabasePublicAnonClient();
    const store = await getPublicStoreBySlug(supabase, slug);

    if (!store) {
      return errorResponse("STORE_NOT_FOUND", "Store catalogue not found.", 404);
    }

    return okResponse({ store }, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to load public store.");
  }
}
