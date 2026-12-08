import { rejectPurchaseInvoice } from "@/features/purchases/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(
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
    const invoice = await rejectPurchaseInvoice(supabase, storeId, invoiceId);
    return okResponse({ invoice }, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to reject invoice.");
  }
}
