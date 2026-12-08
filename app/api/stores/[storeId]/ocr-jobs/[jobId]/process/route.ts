import { processBoundedOcrJob } from "@/features/purchases/service";
import { errorResponse, generateRequestId, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const maxDuration = 60;

export async function POST(
  _request: Request,
  context: { params: Promise<{ storeId: string; jobId: string }> },
) {
  try {
    const { storeId, jobId } = await context.params;
    if (!isValidUuid(storeId) || !isValidUuid(jobId)) {
      return errorResponse(
        "INVALID_PARAMS",
        "Invalid store or OCR job identifier.",
        400,
      );
    }

    const requestId = generateRequestId();
    const supabase = await createSupabaseServerClient();
    const result = await processBoundedOcrJob(
      supabase,
      storeId,
      jobId,
      requestId,
    );
    return okResponse(result, 200, requestId);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to process invoice OCR job.");
  }
}
