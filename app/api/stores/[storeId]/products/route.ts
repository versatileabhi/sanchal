import {
  createStoreProduct,
  listStoreCatalog,
} from "@/features/catalog/service";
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
    const query = url.searchParams.get("query") ?? undefined;
    const categoryId = url.searchParams.get("category") ?? undefined;

    if (categoryId && !isValidUuid(categoryId)) {
      return errorResponse("INVALID_CATEGORY_ID", "Invalid category filter.", 400);
    }

    const supabase = await createSupabaseServerClient();
    const result = await listStoreCatalog(supabase, storeId, {
      query,
      categoryId,
    });

    return okResponse(result, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to load store products.");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ storeId: string }> },
) {
  try {
    const { storeId } = await context.params;
    if (!isValidUuid(storeId)) {
      return errorResponse("INVALID_STORE_ID", "Invalid store ID.", 400);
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
    const created = await createStoreProduct(supabase, storeId, body);
    return okResponse(created, 201);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to create product.");
  }
}
