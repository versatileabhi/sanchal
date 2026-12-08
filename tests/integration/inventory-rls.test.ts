import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createStoreProduct } from "@/features/catalog/service";
import {
  getStoreAvailability,
  getStoreStockLedger,
  reconcileBatchesAgainstLedger,
  recordInventoryAdjustment,
} from "@/features/inventory/service";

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
  "User-scoped catalog, batch & stock ledger integration (live Supabase)",
  () => {
    it("creates default batch + ledger entries, reconciles projections, and denies cross-store access", async () => {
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

      const storeARes = await clientA
        .from("stores")
        .select("id")
        .limit(1)
        .single();
      expect(storeARes.error).toBeNull();
      const storeAId = storeARes.data!.id;

      const created = (await createStoreProduct(clientA, storeAId, {
        name: `Test Rice ${Date.now()}`,
        baseUnitLabel: "packet",
        sellingPrice: 60,
        openingQuantity: 5,
      })) as {
        product: { id: string };
        defaultBatch: { id: string; batch_kind: string; is_default_batch: boolean };
        openingLedgerEntry: { id: string; batch_id: string };
      };

      expect(created.defaultBatch.batch_kind).toBe("DEFAULT_MANUAL");
      expect(created.defaultBatch.is_default_batch).toBe(true);
      expect(created.openingLedgerEntry.batch_id).toBe(created.defaultBatch.id);

      await recordInventoryAdjustment(clientA, storeAId, {
        productId: created.product.id,
        batchId: created.defaultBatch.id,
        reasonCategory: "damage",
        reasonDetail: "1 torn packet",
        quantityDeltaBaseUnits: -1,
      });

      const availability = await getStoreAvailability(
        clientA,
        storeAId,
        created.product.id,
      );
      expect(availability[0]?.quantityAvailableBaseUnits).toBe(4);

      const batchesRes = await clientA
        .from("inventory_batches")
        .select("id, product_id, quantity_on_hand")
        .eq("product_id", created.product.id);
      expect(batchesRes.error).toBeNull();

      const ledger = await getStoreStockLedger(clientA, storeAId, {
        productId: created.product.id,
      });
      expect(ledger.every((row) => Boolean(row.batch_id))).toBe(true);
      expect(
        reconcileBatchesAgainstLedger(batchesRes.data ?? [], ledger),
      ).toEqual([]);

      // User B must be denied access to Store A's product, batches, and ledger
      const crossProducts = await clientB
        .from("products")
        .select("id")
        .eq("store_id", storeAId);
      expect(crossProducts.data).toEqual([]);

      await expect(
        recordInventoryAdjustment(clientB, storeAId, {
          productId: created.product.id,
          reasonCategory: "correction",
          reasonDetail: "Cross-store attempt",
          quantityDeltaBaseUnits: 1,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  },
);
