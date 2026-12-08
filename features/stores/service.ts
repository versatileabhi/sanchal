import type { SupabaseClient } from "@supabase/supabase-js";
import type { StoreRecord } from "@/features/auth/types";
import {
  createStoreSchema,
  updateStoreSettingsSchema,
  type CreateStoreInput,
  type UpdateStoreSettingsInput,
} from "./schemas";

export class StoreServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "StoreServiceError";
  }
}

/**
 * Creates one store and its ACTIVE OWNER membership atomically via the guarded
 * `create_store_with_owner` RPC using the caller's user-scoped Supabase client.
 */
export async function createStoreOnboarding(
  supabase: SupabaseClient,
  rawInput: CreateStoreInput,
): Promise<StoreRecord> {
  const parsed = createStoreSchema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    throw new StoreServiceError(
      "VALIDATION_ERROR",
      "Please check the store details and try again.",
      400,
      fieldErrors,
    );
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new StoreServiceError(
      "UNAUTHENTICATED",
      "You must sign in before creating a store.",
      401,
    );
  }

  const input = parsed.data;
  const { data, error } = await supabase.rpc("create_store_with_owner", {
    p_name: input.name,
    p_slug: input.slug,
    p_owner_display_name: input.ownerDisplayName ?? null,
    p_preferred_language: input.preferredLanguage,
    p_phone: input.phone || null,
    p_address_text: input.addressText || null,
    p_upi_vpa: input.upiVpa || null,
  });

  if (error) {
    const message = error.message ?? "";
    if (message.includes("STORE_LIMIT_REACHED")) {
      throw new StoreServiceError(
        "STORE_LIMIT_REACHED",
        "Your account already belongs to an active store.",
        409,
      );
    }
    if (error.code === "23505" || message.includes("stores_slug_key")) {
      throw new StoreServiceError(
        "SLUG_TAKEN",
        "That store link slug is already in use. Choose a different one.",
        409,
        { slug: "This store slug is already taken." },
      );
    }
    if (message.includes("UNAUTHENTICATED")) {
      throw new StoreServiceError(
        "UNAUTHENTICATED",
        "Authentication is required.",
        401,
      );
    }
    throw new StoreServiceError(
      "STORE_CREATION_FAILED",
      "Unable to create the store right now.",
      500,
    );
  }

  if (!data) {
    throw new StoreServiceError(
      "STORE_CREATION_FAILED",
      "Store creation did not return a store record.",
      500,
    );
  }

  return data as StoreRecord;
}

/**
 * Updates owner/manager-controlled store settings via user-scoped RLS.
 */
export async function updateStoreSettings(
  supabase: SupabaseClient,
  storeId: string,
  rawInput: UpdateStoreSettingsInput,
): Promise<StoreRecord> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    throw new StoreServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }

  const parsed = updateStoreSettingsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new StoreServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid store settings.",
      400,
    );
  }

  const input = parsed.data;
  const patch: Record<string, unknown> = {};
  if (input.isPublic !== undefined) patch.is_public = input.isPublic;
  if (input.isOpen !== undefined) patch.is_open = input.isOpen;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.addressText !== undefined) patch.address_text = input.addressText;
  if (input.upiVpa !== undefined) patch.upi_vpa = input.upiVpa;

  const { data, error } = await supabase
    .from("stores")
    .update(patch)
    .eq("id", storeId)
    .select(
      "id, slug, name, owner_profile_id, phone, address_text, upi_vpa, currency, timezone, is_open, is_public, created_at, updated_at",
    )
    .maybeSingle<StoreRecord>();

  if (error) {
    if (error.code === "42501") {
      throw new StoreServiceError(
        "FORBIDDEN",
        "Only store owners or managers can update store settings.",
        403,
      );
    }
    throw new StoreServiceError(
      "STORE_UPDATE_FAILED",
      "Unable to update store settings.",
      500,
    );
  }

  if (!data) {
    throw new StoreServiceError(
      "STORE_NOT_FOUND",
      "Store not found or access denied.",
      404,
    );
  }

  return data;
}
