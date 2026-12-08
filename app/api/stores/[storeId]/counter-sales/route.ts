import {
  createCounterSale,
  listCounterSales,
} from "@/features/counter-sales/service";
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
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;

    const supabase = await createSupabaseServerClient();
    const sales = await listCounterSales(supabase, storeId, { from, to });
    return okResponse({ sales }, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to load counter sales.");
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
    const result = await createCounterSale(supabase, storeId, body);
    return okResponse(result, result.idempotentReplay ? 200 : 201);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to complete Quick Sale.");
  }
}
