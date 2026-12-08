import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
const userAEmail = process.env.SUPABASE_TEST_USER_A_EMAIL?.trim();
const userAPassword = process.env.SUPABASE_TEST_USER_A_PASSWORD?.trim();
const userBEmail = process.env.SUPABASE_TEST_USER_B_EMAIL?.trim();
const userBPassword = process.env.SUPABASE_TEST_USER_B_PASSWORD?.trim();

const hasLiveRlsTestEnv = Boolean(
  supabaseUrl &&
    publishableKey &&
    userAEmail &&
    userAPassword &&
    userBEmail &&
    userBPassword,
);

function createUserScopedTestClient() {
  if (!supabaseUrl || !publishableKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  }
  // Always use the publishable key, never SUPABASE_SECRET_KEY, so real RLS is tested.
  return createClient(supabaseUrl, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

describe.skipIf(!hasLiveRlsTestEnv)(
  "User-scoped RLS cross-store isolation (live Supabase)",
  () => {
    it("denies User A from reading or updating User B's store and memberships", async () => {
      const clientA = createUserScopedTestClient();
      const clientB = createUserScopedTestClient();

      const authA = await clientA.auth.signInWithPassword({
        email: userAEmail!,
        password: userAPassword!,
      });
      expect(authA.error).toBeNull();

      const authB = await clientB.auth.signInWithPassword({
        email: userBEmail!,
        password: userBPassword!,
      });
      expect(authB.error).toBeNull();

      const storeBResult = await clientB
        .from("stores")
        .select("id, name")
        .limit(1)
        .single();
      expect(storeBResult.error).toBeNull();
      const storeBId = storeBResult.data!.id;

      // User A must NOT see Store B via RLS
      const crossSelect = await clientA
        .from("stores")
        .select("id, name")
        .eq("id", storeBId);
      expect(crossSelect.error).toBeNull();
      expect(crossSelect.data).toEqual([]);

      // User A must NOT update Store B via RLS
      const crossUpdate = await clientA
        .from("stores")
        .update({ name: "Unauthorized Edit" })
        .eq("id", storeBId)
        .select("id");
      expect(crossUpdate.data ?? []).toEqual([]);

      // User A must NOT read or insert into Store B's store_members
      const crossMemberRead = await clientA
        .from("store_members")
        .select("id")
        .eq("store_id", storeBId);
      expect(crossMemberRead.error).toBeNull();
      expect(crossMemberRead.data).toEqual([]);

      const crossMemberInsert = await clientA.from("store_members").insert({
        store_id: storeBId,
        profile_id: authA.data.user!.id,
        role: "STAFF",
        status: "ACTIVE",
      });
      expect(crossMemberInsert.error).not.toBeNull();
    });
  },
);
