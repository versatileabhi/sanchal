import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  confirmPurchaseInvoice,
  enqueueInvoiceOcr,
  getInvoiceStatus,
  uploadStoreInvoice,
} from "@/features/purchases/service";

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
  "Purchases, async OCR jobs & private invoice storage RLS integration (live Supabase)",
  () => {
    it("uploads to private bucket, queues 202 OCR job, and isolates invoices per store", async () => {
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

      const sampleJpeg = new Uint8Array([
        0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1,
      ]);
      const invoice = await uploadStoreInvoice(clientA, storeAId, {
        name: "bill.jpg",
        type: "image/jpeg",
        bytes: sampleJpeg,
      });
      expect(invoice.status).toBe("UPLOADED");

      const queued = await enqueueInvoiceOcr(clientA, storeAId, invoice.id);
      expect(queued.job.status).toBe("QUEUED");

      const status = await getInvoiceStatus(clientA, storeAId, invoice.id);
      expect(status.invoiceStatus).toBe("PROCESSING");

      // Cross-store user B cannot read or confirm Store A's invoice
      const crossRead = await clientB
        .from("purchase_invoices")
        .select("id")
        .eq("id", invoice.id);
      expect(crossRead.data).toEqual([]);

      await expect(
        confirmPurchaseInvoice(clientB, storeAId, invoice.id, {
          idempotencyKey: `cross-confirm-${Date.now()}`,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  },
);
