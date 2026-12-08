import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createStoreProduct } from "@/features/catalog/service";
import { createCounterSale } from "@/features/counter-sales/service";
import {
  getStoreAvailability,
  getStoreStockLedger,
  reconcileBatchesAgainstLedger,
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
  "Quick Sale FEFO, idempotency, concurrency & RLS integration (live Supabase)",
  () => {
    it("deducts stock atomically, replays idempotency keys safely, and blocks concurrent oversells", async () => {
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

      const created = (await createStoreProduct(clientA, storeAId, {
        name: `QuickSale Item ${Date.now()}`,
        baseUnitLabel: "packet",
        sellingPrice: 20,
        openingQuantity: 3,
      })) as { product: { id: string } };

      const idemKey = `qs-live-${Date.now()}`;
      const firstSale = await createCounterSale(clientA, storeAId, {
        items: [{ productId: created.product.id, quantityBaseUnits: 1 }],
        paymentMode: "CASH",
        idempotencyKey: idemKey,
      });
      expect(firstSale.idempotentReplay).toBe(false);

      // Replay with same idempotency key must not deduct stock again
      const replaySale = await createCounterSale(clientA, storeAId, {
        items: [{ productId: created.product.id, quantityBaseUnits: 1 }],
        paymentMode: "CASH",
        idempotencyKey: idemKey,
      });
      expect(replaySale.idempotentReplay).toBe(true);

      // 2 units remain: race two concurrent Quick Sales each requesting 2 units -> only 1 can succeed
      const [r1, r2] = await Promise.allSettled([
        createCounterSale(clientA, storeAId, {
          items: [{ productId: created.product.id, quantityBaseUnits: 2 }],
          paymentMode: "CASH",
          idempotencyKey: `race-1-${Date.now()}`,
        }),
        createCounterSale(clientA, storeAId, {
          items: [{ productId: created.product.id, quantityBaseUnits: 2 }],
          paymentMode: "CASH",
          idempotencyKey: `race-2-${Date.now()}`,
        }),
      ]);

      const fulfilledCount = [r1, r2].filter(
        (r) => r.status === "fulfilled",
      ).length;
      const rejectedCount = [r1, r2].filter(
        (r) => r.status === "rejected",
      ).length;
      expect(fulfilledCount).toBe(1);
      expect(rejectedCount).toBe(1);

      const availability = await getStoreAvailability(
        clientA,
        storeAId,
        created.product.id,
      );
      expect(availability[0]?.quantityAvailableBaseUnits).toBe(0);

      const batchesRes = await clientA
        .from("inventory_batches")
        .select("id, product_id, quantity_on_hand")
        .eq("product_id", created.product.id);
      const ledger = await getStoreStockLedger(clientA, storeAId, {
        productId: created.product.id,
      });
      expect(
        reconcileBatchesAgainstLedger(batchesRes.data ?? [], ledger),
      ).toEqual([]);

      // User B cannot record a counter sale or read counter_sales for Store A
      const crossRead = await clientB
        .from("counter_sales")
        .select("id")
        .eq("store_id", storeAId);
      expect(crossRead.data).toEqual([]);

      await expect(
        createCounterSale(clientB, storeAId, {
          items: [{ productId: created.product.id, quantityBaseUnits: 1 }],
          paymentMode: "CASH",
          idempotencyKey: `cross-${Date.now()}`,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  },
);
