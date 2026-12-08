import { confirmPurchaseInvoice } from "@/features/purchases/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(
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

    const body = await request.json().catch(() => ({}));
    const supabase = await createSupabaseServerClient();
    const result = await confirmPurchaseInvoice(
      supabase,
      storeId,
      invoiceId,
      body as { idempotencyKey?: string },
    );
    return okResponse(result, result.idempotentReplay ? 200 : 201);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to confirm purchase invoice.");
  }
}
