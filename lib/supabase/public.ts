import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "./config";

/**
 * Stateless anonymous Supabase client for sanitised public storefront RPC reads.
 * Uses only NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (never SUPABASE_SECRET_KEY).
 */
export function createSupabasePublicAnonClient() {
  const { url, publishableKey } = getSupabasePublicConfig();
  return createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
