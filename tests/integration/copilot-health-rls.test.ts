import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { runReadOnlyCopilotQuery } from "@/features/copilot/service";
import { getStoreHealthReport } from "@/features/health/service";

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
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    );
  }
  return createClient(supabaseUrl, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

describe.skipIf(!hasLiveRlsTestEnv)(
  "Read-only Copilot & Store Health RLS integration (live Supabase)",
  () => {
    it("runs live Copilot queries, records snapshots, and denies cross-store access", async () => {
      const clientA = createUserScopedTestClient();
      const clientB = createUserScopedTestClient();

      await clientA.auth.signInWithPassword({
        email: userAEmail!,
        password: userAPassword!,
      });
      await clientB.auth.signInWithPassword({
        email: userBEmail!,
        password: userBPassword!,
      });

      const storeARes = await clientA
        .from("stores")
        .select("id")
        .limit(1)
        .single();
      const storeAId = storeARes.data!.id;

      const copilotRes = await runReadOnlyCopilotQuery(clientA, storeAId, {
        query: "Aaj kitni sale hui?",
      });
      expect(copilotRes.status).toBe("ANSWERED");
      expect(copilotRes.toolName).toBe("get_today_recorded_sales");

      const health = await getStoreHealthReport(clientA, storeAId, {
        persistSnapshot: true,
      });
      expect(health.calculatedAtIso).toBeTruthy();

      // User B must be denied cross-store Copilot access and snapshot reads
      await expect(
        runReadOnlyCopilotQuery(clientB, storeAId, {
          query: "Aaj kitni sale hui?",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const crossLogs = await clientB
        .from("copilot_query_logs")
        .select("id")
        .eq("store_id", storeAId);
      expect(crossLogs.data).toEqual([]);

      const crossSnapshots = await clientB
        .from("store_health_snapshots")
        .select("id")
        .eq("store_id", storeAId);
      expect(crossSnapshots.data).toEqual([]);
    });
  },
);
