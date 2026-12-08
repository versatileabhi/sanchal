import {
  createStoreCustomer,
  listStoreCustomers,
} from "@/features/khata/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ storeId: string }> },
) {
  try {
    const { storeId } = await context.params;
    if (!isValidUuid(storeId)) {
      return errorResponse("INVALID_STORE_ID", "Invalid store ID.", 400);
    }

    const supabase = await createSupabaseServerClient();
    const customers = await listStoreCustomers(supabase, storeId);
    return okResponse({ customers }, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to load customers.");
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
    const customer = await createStoreCustomer(supabase, storeId, body);
    return okResponse({ customer }, 201);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to create customer.");
  }
}
