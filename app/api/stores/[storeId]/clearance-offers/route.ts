import { z } from "zod";
import { getCurrentMerchantContext } from "@/features/auth/service";
import {
  computeClearanceUnitPrice,
  listStoreClearanceOffers,
  type BatchClearanceOfferRecord,
} from "@/features/health/expiry-rescue";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const upsertClearanceSchema = z.object({
  productId: z.string().uuid(),
  batchId: z.string().uuid(),
  discountPercent: z.number().finite().positive().max(80),
  status: z.enum(["ACTIVE", "PAUSED"]).optional().default("ACTIVE"),
});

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
    const merchant = await getCurrentMerchantContext(supabase);
    if (!merchant) {
      return errorResponse("UNAUTHENTICATED", "Sign in required.", 401);
    }
    const offers = await listStoreClearanceOffers(supabase, storeId);
    return okResponse({ offers }, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to load clearance offers.");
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
    const parsed = upsertClearanceSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid clearance offer payload.",
        400,
      );
    }

    const supabase = await createSupabaseServerClient();
    const merchant = await getCurrentMerchantContext(supabase);
    if (!merchant) {
      return errorResponse("UNAUTHENTICATED", "Sign in required.", 401);
    }
    if (
      merchant.activeStore?.store.id !== storeId ||
      !["OWNER", "MANAGER"].includes(merchant.activeStore.role)
    ) {
      return errorResponse(
        "FORBIDDEN",
        "Owner or Manager role required to approve clearance offers.",
        403,
      );
    }

    const { data: product } = await supabase
      .from("products")
      .select("id, selling_price")
      .eq("id", parsed.data.productId)
      .eq("store_id", storeId)
      .maybeSingle<{ id: string; selling_price: number }>();

    if (!product) {
      return errorResponse("PRODUCT_NOT_FOUND", "Product not found.", 404);
    }

    const { data: batch } = await supabase
      .from("inventory_batches")
      .select("id, expiry_date, status, quantity_on_hand")
      .eq("id", parsed.data.batchId)
      .eq("store_id", storeId)
      .eq("product_id", product.id)
      .maybeSingle<{
        id: string;
        expiry_date: string | null;
        status: string;
        quantity_on_hand: number;
      }>();

    if (!batch || batch.status !== "ACTIVE" || Number(batch.quantity_on_hand) <= 0) {
      return errorResponse(
        "BATCH_INELIGIBLE",
        "Batch is not active or has zero quantity on hand.",
        409,
      );
    }

    const originalPrice = Number(product.selling_price);
    const clearancePrice = computeClearanceUnitPrice(
      originalPrice,
      parsed.data.discountPercent,
    );

    // Pause any existing active offer on this batch first to preserve partial unique index
    await supabase
      .from("batch_clearance_offers")
      .update({ status: "PAUSED" })
      .eq("store_id", storeId)
      .eq("batch_id", batch.id)
      .eq("status", "ACTIVE");

    if (parsed.data.status === "PAUSED") {
      return okResponse({ offer: null, paused: true }, 200);
    }

    const { data: created, error } = await supabase
      .from("batch_clearance_offers")
      .insert({
        store_id: storeId,
        product_id: product.id,
        batch_id: batch.id,
        discount_percent: parsed.data.discountPercent,
        original_unit_price: originalPrice,
        clearance_unit_price: clearancePrice,
        max_quantity_base_units: Number(batch.quantity_on_hand),
        status: "ACTIVE",
        expires_on: batch.expiry_date,
        approved_by_profile_id: merchant.user.id,
      })
      .select("*")
      .single<BatchClearanceOfferRecord>();

    if (error || !created) {
      return errorResponse(
        "CLEARANCE_SAVE_FAILED",
        "Unable to save batch clearance offer.",
        500,
      );
    }

    return okResponse({ offer: created }, 201);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to update clearance offer.");
  }
}
