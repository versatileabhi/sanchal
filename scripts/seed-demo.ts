import { createClient } from "@supabase/supabase-js";
import { assertSafeDemoEnvironment } from "../lib/demo/safety.ts";

export const DEMO_STORE_SLUG = "demo-laxmi-kirana";
export const DEMO_MERCHANT_EMAIL =
  process.env.DEMO_MERCHANT_EMAIL?.trim() || "demo-merchant@sanchal.local";
export const DEMO_MERCHANT_PASSWORD =
  process.env.DEMO_MERCHANT_PASSWORD?.trim() || "DemoKirana#2026";

function addDaysIso(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function runSeedDemo(): Promise<void> {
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
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are required in local/test env to run scripts/seed-demo.ts.",
    );
  }

  // Isolated CLI admin client strictly for local/test demo fixture seeding
  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const existingUsers = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  let demoUser = existingUsers.data?.users.find(
    (u) => u.email?.toLowerCase() === DEMO_MERCHANT_EMAIL.toLowerCase(),
  );

  if (!demoUser) {
    const created = await admin.auth.admin.createUser({
      email: DEMO_MERCHANT_EMAIL,
      password: DEMO_MERCHANT_PASSWORD,
      email_confirm: true,
      user_metadata: {
        display_name: "[DEMO] Rajesh Kulkarni",
        preferred_language: "mr",
      },
    });
    if (created.error || !created.data.user) {
      throw new Error(`Failed to create demo user: ${created.error?.message}`);
    }
    demoUser = created.data.user;
  }

  const { data: existingStore } = await admin
    .from("stores")
    .select("id")
    .eq("slug", DEMO_STORE_SLUG)
    .maybeSingle<{ id: string }>();

  if (existingStore) {
    console.log(
      `Demo store '${DEMO_STORE_SLUG}' already exists (${existingStore.id}). Run 'npm run db:reset' to rebuild it cleanly.`,
    );
    return;
  }

  await admin.from("profiles").upsert(
    {
      id: demoUser.id,
      display_name: "[DEMO] Rajesh Kulkarni",
      preferred_language: "mr",
    },
    { onConflict: "id" },
  );

  const { data: store, error: storeErr } = await admin
    .from("stores")
    .insert({
      slug: DEMO_STORE_SLUG,
      name: "[DEMO] Laxmi Kirana & General Stores",
      owner_profile_id: demoUser.id,
      phone: "+91 98000 12345",
      address_text: "[DEMO] Shop 4, Mahatma Phule Market, Pune",
      is_open: true,
      is_public: true,
    })
    .select("id")
    .single<{ id: string }>();

  if (storeErr || !store) {
    throw new Error(`Failed to insert demo store: ${storeErr?.message}`);
  }

  await admin.from("store_members").insert({
    store_id: store.id,
    profile_id: demoUser.id,
    role: "OWNER",
    status: "ACTIVE",
  });

  const demoProducts = [
    {
      name: "Amul Taaza 500 ml",
      brand: "Amul",
      base_unit_label: "packet",
      default_purchase_unit_label: "case",
      default_units_per_purchase_unit: 24,
      selling_price: 25,
      mrp: 25,
      reorder_level: 12,
      batches: [
        {
          kind: "PURCHASE" as const,
          code: "DEMO-AMUL-NEAR",
          qty: 6,
          expiry: addDaysIso(5),
          cost: 22.75,
        },
        {
          kind: "PURCHASE" as const,
          code: "DEMO-AMUL-FRESH",
          qty: 18,
          expiry: addDaysIso(25),
          cost: 22.75,
        },
      ],
      aliases: ["ताज़ा दूध", "Amul milk"],
    },
    {
      name: "Parle-G Gold 100g",
      brand: "Parle",
      base_unit_label: "packet",
      default_purchase_unit_label: "box",
      default_units_per_purchase_unit: 24,
      selling_price: 10,
      mrp: 10,
      reorder_level: 20, // Intentionally higher than 12 to demonstrate Low Stock
      batches: [
        {
          kind: "PURCHASE" as const,
          code: "DEMO-PARLE-01",
          qty: 12,
          expiry: addDaysIso(45),
          cost: 8.5,
        },
      ],
      aliases: ["बिस्कीट", "Parle biscuit"],
    },
    {
      name: "Tata Salt 1 kg",
      brand: "Tata",
      base_unit_label: "packet",
      default_purchase_unit_label: "sack",
      default_units_per_purchase_unit: 25,
      selling_price: 28,
      mrp: 28,
      reorder_level: 8,
      batches: [
        {
          kind: "DEFAULT_MANUAL" as const,
          code: null,
          qty: 15,
          expiry: null,
          cost: null,
        },
      ],
      aliases: ["मीठ", "नमक"],
    },
    {
      name: "Fortune Sunlite Oil 1 L",
      brand: "Fortune",
      base_unit_label: "pouch",
      default_purchase_unit_label: "box",
      default_units_per_purchase_unit: 12,
      selling_price: 145,
      mrp: 155,
      reorder_level: 5,
      batches: [
        {
          kind: "PURCHASE" as const,
          code: "DEMO-OIL-09",
          qty: 10,
          expiry: addDaysIso(6),
          cost: 132,
        },
      ],
      aliases: ["तेल", "tel"],
    },
  ];

  // Authenticate as the demo merchant so RPCs and RLS execute through user-scoped path
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!publishableKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required.");
  }

  const merchantClient = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signInRes = await merchantClient.auth.signInWithPassword({
    email: DEMO_MERCHANT_EMAIL,
    password: DEMO_MERCHANT_PASSWORD,
  });
  if (signInRes.error) {
    throw new Error(`Demo merchant sign-in failed: ${signInRes.error.message}`);
  }

  const createdProductIds: Record<string, string> = {};

  for (const item of demoProducts) {
    const manualBatch = item.batches.find((b) => b.kind === "DEFAULT_MANUAL");
    const createdRes = await merchantClient.rpc(
      "create_product_with_default_batch",
      {
        p_store_id: store.id,
        p_name: item.name,
        p_base_unit_label: item.base_unit_label,
        p_selling_price: item.selling_price,
        p_brand: item.brand,
        p_default_purchase_unit_label: item.default_purchase_unit_label,
        p_default_units_per_purchase_unit: item.default_units_per_purchase_unit,
        p_mrp: item.mrp,
        p_reorder_level: item.reorder_level,
        p_opening_quantity: manualBatch?.qty ?? 0,
        p_opening_expiry_date: manualBatch?.expiry ?? null,
        p_aliases: item.aliases,
        p_idempotency_key: `demo-open:${item.name}`,
      },
    );

    if (createdRes.error) {
      throw new Error(
        `Failed to create demo product ${item.name}: ${createdRes.error.message}`,
      );
    }

    const productId = (createdRes.data as { product: { id: string } }).product.id;
    createdProductIds[item.name] = productId;

    const purchaseBatches = item.batches.filter((b) => b.kind === "PURCHASE");
    for (const pb of purchaseBatches) {
      const { data: batchRow, error: batchErr } = await admin
        .from("inventory_batches")
        .insert({
          store_id: store.id,
          product_id: productId,
          batch_kind: "PURCHASE",
          is_default_batch: false,
          batch_code: pb.code,
          expiry_date: pb.expiry,
          quantity_received_base_units: pb.qty,
          quantity_on_hand: 0,
          purchase_cost_per_base_unit: pb.cost,
          mrp: item.mrp,
          status: "ACTIVE",
        })
        .select("id")
        .single<{ id: string }>();

      if (batchErr || !batchRow) {
        throw new Error(`Failed to insert demo batch: ${batchErr?.message}`);
      }

      const adjRes = await merchantClient.rpc("record_inventory_adjustment", {
        p_store_id: store.id,
        p_product_id: productId,
        p_movement_type: "ADJUSTMENT",
        p_quantity_delta_base_units: pb.qty,
        p_reason: "[DEMO] Seeded purchase batch for Health Score & FEFO demo",
        p_batch_id: batchRow.id,
        p_idempotency_key: `demo-seed-batch:${pb.code}`,
      });
      if (adjRes.error) {
        throw new Error(`Failed to seed batch ledger: ${adjRes.error.message}`);
      }
    }
  }

  // Create sample customer for Khata
  const { data: customer, error: custErr } = await merchantClient
    .from("customers")
    .insert({
      store_id: store.id,
      display_name: "[DEMO] Ramesh Patil",
      phone: "+91 98000 54321",
      consent_recorded: true,
      consent_recorded_at: new Date().toISOString(),
    })
    .select("id")
    .single<{ id: string }>();

  if (custErr || !customer) {
    throw new Error(`Failed to create demo customer: ${custErr?.message}`);
  }

  // Record 1 CASH Quick Sale and 1 KHATA Quick Sale + 1 partial repayment
  const saltId = createdProductIds["Tata Salt 1 kg"]!;
  const milkId = createdProductIds["Amul Taaza 500 ml"]!;

  await merchantClient.rpc("create_counter_sale", {
    p_store_id: store.id,
    p_items: [{ productId: milkId, quantityBaseUnits: 2 }],
    p_payment_mode: "CASH",
    p_upi_marked_received: false,
    p_discount_total: 0,
    p_customer_id: null,
    p_idempotency_key: "demo-sale-cash-1",
  });

  await merchantClient.rpc("create_counter_sale", {
    p_store_id: store.id,
    p_items: [{ productId: saltId, quantityBaseUnits: 3 }],
    p_payment_mode: "KHATA",
    p_upi_marked_received: false,
    p_discount_total: 0,
    p_customer_id: customer.id,
    p_idempotency_key: "demo-sale-khata-1",
  });

  await merchantClient.rpc("record_khata_payment", {
    p_store_id: store.id,
    p_customer_id: customer.id,
    p_amount: 40,
    p_payment_method: "CASH",
    p_note: "[DEMO] Partial cash repayment",
    p_idempotency_key: "demo-khata-pay-1",
  });

  console.log(
    `[DEMO] Seeded store '${DEMO_STORE_SLUG}' (${store.id}) for merchant ${DEMO_MERCHANT_EMAIL}.`,
  );
}

const isMain = process.argv[1]?.endsWith("seed-demo.ts");
if (isMain) {
  runSeedDemo().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
