import { createClient } from "@supabase/supabase-js";
import { assertSafeDemoEnvironment } from "../lib/demo/safety.ts";
import { DEMO_STORE_SLUG, runSeedDemo } from "./seed-demo.ts";

export async function runResetDemo(): Promise<void> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();

  assertSafeDemoEnvironment({
    nodeEnv: process.env.NODE_ENV,
    appUrl: process.env.NEXT_PUBLIC_APP_URL,
    supabaseUrl,
    confirmNonProd: process.env.SANCHAL_DEMO_CONFIRM_NONPROD,
  });

  if (!supabaseUrl || !secretKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are required in local/test env to run scripts/reset-demo.ts.",
    );
  }

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: deleted, error: rpcErr } = await admin.rpc(
    "reset_demo_store",
    { p_slug: DEMO_STORE_SLUG },
  );

  if (rpcErr) {
    throw new Error(`Failed to reset demo store: ${rpcErr.message}`);
  }

  if (deleted) {
    console.log(`[DEMO] Deleted previous demo store '${DEMO_STORE_SLUG}'.`);
  }

  await runSeedDemo();
}

const isMain = process.argv[1]?.endsWith("reset-demo.ts");
if (isMain) {
  runResetDemo().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
