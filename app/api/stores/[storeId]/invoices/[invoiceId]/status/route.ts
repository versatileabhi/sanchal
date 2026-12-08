import { getInvoiceStatus } from "@/features/purchases/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ storeId: string; invoiceId: string }> },
) {
  try {
    const { storeId, invoiceId } = await context.params;
    if (!isValidUuid(storeId) || !isValidUuid(invoiceId)) {
      return errorResponse(
        "INVALID_PARAMS",
        "Invalid store or invoice identifier.",
        400,
      );
    }

    const supabase = await createSupabaseServerClient();
    const status = await getInvoiceStatus(supabase, storeId, invoiceId);
    return okResponse(status, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to fetch invoice status.");
  }
}
