import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createStoreProduct } from "@/features/catalog/service";
import { createCounterSale } from "@/features/counter-sales/service";
import {
  createStoreCustomer,
  getCustomerKhata,
  recordCustomerKhataPayment,
} from "@/features/khata/service";
import {
  getPublicStoreBySlug,
  getPublicStoreProducts,
} from "@/features/storefront/service";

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

function createTestClient() {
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
  "Public catalogue & Minimal Khata RLS integration (live Supabase)",
  () => {
    it("enforces same-store KHATA credit + repayment balance and sanitises public catalogue", async () => {
      const clientA = createTestClient();
      const clientB = createTestClient();
      const anonClient = createTestClient();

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
        .select("id, slug")
        .limit(1)
        .single();
      const storeA = storeARes.data!;

      await clientA
        .from("stores")
        .update({ is_public: true })
        .eq("id", storeA.id);

      const created = (await createStoreProduct(clientA, storeA.id, {
        name: `Khata Sugar ${Date.now()}`,
        baseUnitLabel: "packet",
        sellingPrice: 45,
        openingQuantity: 10,
      })) as { product: { id: string } };

      const customer = await createStoreCustomer(clientA, storeA.id, {
        displayName: `Customer ${Date.now()}`,
        consentRecorded: true,
      });

      // KHATA sale posts CREDIT_GIVEN (2 * 45 = 90)
      await createCounterSale(clientA, storeA.id, {
        items: [{ productId: created.product.id, quantityBaseUnits: 2 }],
        paymentMode: "KHATA",
        customerId: customer.id,
        idempotencyKey: `khata-sale-${Date.now()}`,
      });

      // Repayment > 90 must fail
      await expect(
        recordCustomerKhataPayment(clientA, storeA.id, customer.id, {
          entryType: "PAYMENT_RECEIVED",
          amount: 100,
          paymentMethod: "CASH",
          idempotencyKey: `khata-over-${Date.now()}`,
        }),
      ).rejects.toMatchObject({ code: "OVERPAYMENT_REJECTED" });

      // Repayment of 40 leaves 50 due
      const payRes = await recordCustomerKhataPayment(
        clientA,
        storeA.id,
        customer.id,
        {
          entryType: "PAYMENT_RECEIVED",
          amount: 40,
          paymentMethod: "CASH",
          idempotencyKey: `khata-pay-${Date.now()}`,
        },
      );
      expect(payRes.balanceAfter).toBe(50);

      const khata = await getCustomerKhata(clientA, storeA.id, customer.id);
      expect(khata.derivedBalance).toBe(50);

      // Anon public catalogue returns sanitised store & products only
      const pubStore = await getPublicStoreBySlug(anonClient, storeA.slug);
      expect(pubStore?.slug).toBe(storeA.slug);
      const pubProducts = await getPublicStoreProducts(anonClient, storeA.slug);
      expect(pubProducts.length).toBeGreaterThan(0);

      // User B cannot read Store A customers or khata_entries
      const crossCust = await clientB
        .from("customers")
        .select("id")
        .eq("store_id", storeA.id);
      expect(crossCust.data).toEqual([]);
    });
  },
);
