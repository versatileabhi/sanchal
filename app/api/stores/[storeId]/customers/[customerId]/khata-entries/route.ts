import { recordCustomerKhataPayment } from "@/features/khata/service";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(
  request: Request,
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

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return errorResponse(
        "INVALID_JSON",
        "Request body must be a JSON object.",
        400,
      );
    }

    // Direct Khata entries endpoint only permits PAYMENT_RECEIVED repayments;
    // CREDIT_GIVEN is posted atomically via Quick Sale / orders.
    const entryType = (body as { entryType?: unknown }).entryType;
    if (entryType !== undefined && entryType !== "PAYMENT_RECEIVED") {
      return errorResponse(
        "CREDIT_VIA_SALE_ONLY",
        "CREDIT_GIVEN entries are posted atomically through Quick Sale. Use PAYMENT_RECEIVED here.",
        400,
      );
    }

    const supabase = await createSupabaseServerClient();
    const result = await recordCustomerKhataPayment(
      supabase,
      storeId,
      customerId,
      body,
    );
    return okResponse(result, result.idempotentReplay ? 200 : 201);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to record Khata repayment.");
  }
}
