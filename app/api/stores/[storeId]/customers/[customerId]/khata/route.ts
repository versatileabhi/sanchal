import { getCustomerKhata } from "@/features/khata/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ storeId: string; customerId: string }> },
) {
  try {
    const { storeId, customerId } = await context.params;
    if (!isValidUuid(storeId) || !isValidUuid(customerId)) {
      return errorResponse(
        "INVALID_PARAMS",
        "Invalid store or customer identifier.",
        400,
      );
    }

    const supabase = await createSupabaseServerClient();
    const khata = await getCustomerKhata(supabase, storeId, customerId);
    return okResponse(khata, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to load customer Khata.");
  }
}
