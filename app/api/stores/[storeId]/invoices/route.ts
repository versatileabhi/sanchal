import {
  listStoreInvoices,
  uploadStoreInvoice,
} from "@/features/purchases/service";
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
    const invoices = await listStoreInvoices(supabase, storeId);
    return okResponse({ invoices }, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to load store invoices.");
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

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return errorResponse(
        "INVALID_FORM_DATA",
        "Expected multipart/form-data upload.",
        400,
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return errorResponse("FILE_REQUIRED", "Select an invoice image or single-page PDF.", 400);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const supabase = await createSupabaseServerClient();
    const invoice = await uploadStoreInvoice(supabase, storeId, {
      name: file.name,
      type: file.type,
      bytes,
    });

    return okResponse({ invoice }, 201);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to upload supplier invoice.");
  }
}
