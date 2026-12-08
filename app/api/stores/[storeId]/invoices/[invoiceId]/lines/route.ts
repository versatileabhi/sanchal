import { updateInvoiceReviewLines } from "@/features/purchases/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function PATCH(
  request: Request,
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

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return errorResponse(
        "INVALID_JSON",
        "Request body must be a JSON object.",
        400,
      );
    }

    const supabase = await createSupabaseServerClient();
    const detail = await updateInvoiceReviewLines(
      supabase,
      storeId,
      invoiceId,
      body,
    );
    return okResponse(detail, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to update invoice lines.");
  }
}
