import type { SupabaseClient } from "@supabase/supabase-js";
import type { SupportedLanguage } from "@/lib/i18n/types";
import type {
  MembershipStatus,
  MerchantMeContext,
  ProfileRecord,
  StoreMembershipSummary,
  StoreRecord,
  StoreRole,
} from "./types";

interface RawMembershipRow {
  id: string;
  role: StoreRole;
  status: MembershipStatus;
  stores: StoreRecord | StoreRecord[] | null;
}

export class AuthServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "AuthServiceError";
  }
}

/**
 * Resolves the signed-in user, their profile, and active store memberships using
 * the caller's user-scoped Supabase client (subject to RLS).
 */
export async function getCurrentMerchantContext(
  supabase: SupabaseClient,
): Promise<MerchantMeContext | null> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return null;
  }

  const [profileResult, membershipsResult] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "id, display_name, phone, preferred_language, created_at, updated_at",
      )
      .eq("id", user.id)
      .maybeSingle<ProfileRecord>(),
    supabase
      .from("store_members")
      .select(
        "id, role, status, stores ( id, slug, name, owner_profile_id, phone, address_text, upi_vpa, currency, timezone, is_open, is_public, created_at, updated_at )",
      )
      .eq("profile_id", user.id)
      .eq("status", "ACTIVE")
      .returns<RawMembershipRow[]>(),
  ]);

  if (profileResult.error) {
    throw new AuthServiceError(
      "PROFILE_LOOKUP_FAILED",
      "Unable to load merchant profile.",
      500,
    );
  }

  if (membershipsResult.error) {
    throw new AuthServiceError(
      "MEMBERSHIP_LOOKUP_FAILED",
      "Unable to load store memberships.",
      500,
    );
  }

  const memberships: StoreMembershipSummary[] = [];
  for (const row of membershipsResult.data ?? []) {
    const store = Array.isArray(row.stores) ? row.stores[0] : row.stores;
    if (!store) {
      continue;
    }
    memberships.push({
      membershipId: row.id,
      role: row.role,
      status: row.status,
      store,
    });
  }

  return {
    user: {
      id: user.id,
      email: user.email ?? null,
    },
    profile: profileResult.data ?? null,
    memberships,
    activeStore: memberships[0] ?? null,
  };
}

/**
 * Persists the user's preferred interface language (`mr` | `hi` | `en`) via RLS.
 */
export async function updatePreferredLanguage(
  supabase: SupabaseClient,
  preferredLanguage: SupportedLanguage,
): Promise<ProfileRecord> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new AuthServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }

  const fallbackName =
    typeof user.user_metadata?.display_name === "string" &&
    user.user_metadata.display_name.trim().length > 0
      ? user.user_metadata.display_name.trim()
      : user.email?.split("@")[0] || "Merchant";

  const { data, error } = await supabase
    .from("profiles")
    .upsert(
      {
        id: user.id,
        display_name: fallbackName,
        preferred_language: preferredLanguage,
      },
      { onConflict: "id" },
    )
    .select("id, display_name, phone, preferred_language, created_at, updated_at")
    .single<ProfileRecord>();

  if (error || !data) {
    throw new AuthServiceError(
      "LANGUAGE_UPDATE_FAILED",
      "Could not save preferred language.",
      500,
    );
  }

  return data;
}
