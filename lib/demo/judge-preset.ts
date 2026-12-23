import { resolveProductImageUrl } from "@/features/catalog/product-images";
import type { CategoryRecord, ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import {
  computeClearanceUnitPrice,
  type BatchClearanceOfferRecord,
} from "@/features/health/expiry-rescue";
import type { InventoryBatchRecord, StockLedgerWithDetails } from "@/features/inventory/types";
import type { CustomerRecord, KhataEntryRecord } from "@/features/khata/types";
import type {
  InvoiceDetailResponse,
  PurchaseInvoiceLineRecord,
  PurchaseInvoiceRecord,
} from "@/features/purchases/types";
import type { WeatherSignalType } from "@/features/weather-demand/types";

export const DEMO_STORE_ID = "demo-store-shree-ganesh";
export const DEMO_STORE_NAME = "Shree Ganesh Kirana & General";
export const DEMO_STORE_SLUG = "shree-ganesh-kirana";
export const DEMO_UPI_VPA = "shreeganesh.kirana@okaxis";
export const DEMO_ACTOR_ID = "demo-owner-profile";

export interface StoreWorkspaceSnapshot {
  storeId: string;
  storeName: string;
  storeSlug: string;
  upiVpa: string;
  products: ProductCatalogItem[];
  categories: CategoryRecord[];
  customers: CustomerRecord[];
  khataEntries: KhataEntryRecord[];
  sales: CounterSaleWithItems[];
  ledger: StockLedgerWithDetails[];
  invoices: PurchaseInvoiceRecord[];
  invoiceDetails: Record<string, InvoiceDetailResponse>;
  historicalSupplierInvoices?: PurchaseInvoiceRecord[];
  historicalSupplierInvoiceDetails?: Record<string, InvoiceDetailResponse>;
  historicalWeatherSignals?: Record<string, WeatherSignalType>;
  clearanceOffers: BatchClearanceOfferRecord[];
  updatedAtIso: string;
  demoMode: boolean;
  demoResetCount: number;
}

function addDaysIsoDate(anchor: Date, offsetDays: number): string {
  const dt = new Date(anchor.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dt);
}

function addHoursIso(anchor: Date, offsetHours: number): string {
  return new Date(anchor.getTime() + offsetHours * 3_600_000).toISOString();
}

function makeBatch(params: {
  id: string;
  productId: string;
  kind: "DEFAULT_MANUAL" | "PURCHASE";
  qty: number;
  expiryDate: string | null;
  receivedAt: string;
  cost: number | null;
  mrp: number | null;
  batchCode: string | null;
}): InventoryBatchRecord {
  return {
    id: params.id,
    store_id: DEMO_STORE_ID,
    product_id: params.productId,
    batch_kind: params.kind,
    is_default_batch: params.kind === "DEFAULT_MANUAL",
    batch_code: params.batchCode,
    manufactured_at: null,
    expiry_date: params.expiryDate,
    source_purchase_id: null,
    quantity_received_base_units: params.qty,
    quantity_on_hand: params.qty,
    purchase_cost_per_base_unit: params.cost,
    mrp: params.mrp,
    received_at: params.receivedAt,
    status: params.qty > 0 ? "ACTIVE" : "DEPLETED",
    created_at: params.receivedAt,
    updated_at: params.receivedAt,
  };
}

interface SkuSeed {
  id: string;
  name: string;
  brand: string;
  categoryId: string;
  categoryName: string;
  baseUnit: string;
  purchaseUnit: string;
  factor: number;
  price: number;
  mrp: number;
  reorder: number;
  aliases: Array<{ text: string; lang: "mr" | "hi" | "en" | "mixed" }>;
  batches: InventoryBatchRecord[];
}

/**
 * Deterministic Judge Demo snapshot:
 * - 15 SKUs (including Sugar 1kg & Bread 400g for Bol Ke Bill & Mausam Margin)
 * - 2 actionable near-expiry batches anchored to relative offsets (+2 days, +5 days)
 * - 3 Udhaar customers: Ramesh Patil = ₹620 previous balance (SplitPay ₹150 Khata -> ₹770)
 * - 1 sample NEEDS_REVIEW supplier invoice + 12 historical CONFIRMED invoices across 3 suppliers
 * - 12 historical rain-day sales for Maggi, Bread, and Tea for Mausam Margin
 */
export function createJudgeDemoSnapshot(
  anchorNow = new Date(),
  demoResetCount = 0,
): StoreWorkspaceSnapshot {
  const createdIso = anchorNow.toISOString();

  const categories: CategoryRecord[] = [
    {
      id: "cat-dairy",
      store_id: DEMO_STORE_ID,
      name: "Dairy & Bakery",
      sort_order: 1,
      is_active: true,
      created_at: createdIso,
      updated_at: createdIso,
    },
    {
      id: "cat-staples",
      store_id: DEMO_STORE_ID,
      name: "Staples & Oils",
      sort_order: 2,
      is_active: true,
      created_at: createdIso,
      updated_at: createdIso,
    },
    {
      id: "cat-snacks",
      store_id: DEMO_STORE_ID,
      name: "Snacks & Beverages",
      sort_order: 3,
      is_active: true,
      created_at: createdIso,
      updated_at: createdIso,
    },
    {
      id: "cat-home",
      store_id: DEMO_STORE_ID,
      name: "Home & Personal Care",
      sort_order: 4,
      is_active: true,
      created_at: createdIso,
      updated_at: createdIso,
    },
  ];

  const expPlus2 = addDaysIsoDate(anchorNow, 2);
  const expPlus5 = addDaysIsoDate(anchorNow, 5);
  const expPlus24 = addDaysIsoDate(anchorNow, 24);
  const expPlus60 = addDaysIsoDate(anchorNow, 60);
  const expPlus120 = addDaysIsoDate(anchorNow, 120);
  const expPlus180 = addDaysIsoDate(anchorNow, 180);

  const skuSeeds: SkuSeed[] = [
    {
      id: "sku-amul-milk-500",
      name: "Amul Taaza Milk 500ml",
      brand: "Amul",
      categoryId: "cat-dairy",
      categoryName: "Dairy & Bakery",
      baseUnit: "packet",
      purchaseUnit: "crate",
      factor: 24,
      price: 27,
      mrp: 28,
      reorder: 10,
      aliases: [
        { text: "अमूल ताजा दूध", lang: "mr" },
        { text: "दूध", lang: "mr" },
        { text: "doodh", lang: "mixed" },
        { text: "milk", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-milk-near-2d",
          productId: "sku-amul-milk-500",
          kind: "PURCHASE",
          qty: 14,
          expiryDate: expPlus2,
          receivedAt: addHoursIso(anchorNow, -48),
          cost: 24.5,
          mrp: 28,
          batchCode: "MILK-EXP-2D",
        }),
        makeBatch({
          id: "batch-milk-fresh",
          productId: "sku-amul-milk-500",
          kind: "PURCHASE",
          qty: 18,
          expiryDate: expPlus24,
          receivedAt: addHoursIso(anchorNow, -6),
          cost: 24.5,
          mrp: 28,
          batchCode: "MILK-FRESH",
        }),
      ],
    },
    {
      id: "sku-amul-butter-100",
      name: "Amul Pasteurised Butter 100g",
      brand: "Amul",
      categoryId: "cat-dairy",
      categoryName: "Dairy & Bakery",
      baseUnit: "pack",
      purchaseUnit: "box",
      factor: 20,
      price: 58,
      mrp: 60,
      reorder: 6,
      aliases: [
        { text: "अमूल बटर", lang: "mr" },
        { text: "makkhan", lang: "hi" },
      ],
      batches: [
        makeBatch({
          id: "batch-butter-near-5d",
          productId: "sku-amul-butter-100",
          kind: "PURCHASE",
          qty: 8,
          expiryDate: expPlus5,
          receivedAt: addHoursIso(anchorNow, -72),
          cost: 52,
          mrp: 60,
          batchCode: "BUTTER-EXP-5D",
        }),
        makeBatch({
          id: "batch-butter-later",
          productId: "sku-amul-butter-100",
          kind: "PURCHASE",
          qty: 12,
          expiryDate: expPlus60,
          receivedAt: addHoursIso(anchorNow, -12),
          cost: 52,
          mrp: 60,
          batchCode: "BUTTER-STD",
        }),
      ],
    },
    {
      id: "sku-parle-g-250",
      name: "Parle-G Gold Biscuit 250g",
      brand: "Parle",
      categoryId: "cat-snacks",
      categoryName: "Snacks & Beverages",
      baseUnit: "packet",
      purchaseUnit: "carton",
      factor: 24,
      price: 25,
      mrp: 25,
      reorder: 12,
      aliases: [
        { text: "पार्ले-जी", lang: "mr" },
        { text: "पार्ले जी", lang: "mr" },
        { text: "parle biscuit", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-parleg-1",
          productId: "sku-parle-g-250",
          kind: "PURCHASE",
          qty: 36,
          expiryDate: expPlus120,
          receivedAt: addHoursIso(anchorNow, -96),
          cost: 21.5,
          mrp: 25,
          batchCode: "PG-120",
        }),
      ],
    },
    {
      id: "sku-fortune-oil-1l",
      name: "Fortune Sunlite Refined Oil 1L",
      brand: "Fortune",
      categoryId: "cat-staples",
      categoryName: "Staples & Oils",
      baseUnit: "pouch",
      purchaseUnit: "tin",
      factor: 16,
      price: 150,
      mrp: 160,
      reorder: 8,
      aliases: [
        { text: "फॉर्च्युन तेल", lang: "mr" },
        { text: "tel", lang: "mixed" },
      ],
      batches: [
        makeBatch({
          id: "batch-oil-1",
          productId: "sku-fortune-oil-1l",
          kind: "PURCHASE",
          qty: 22,
          expiryDate: expPlus180,
          receivedAt: addHoursIso(anchorNow, -120),
          cost: 136,
          mrp: 160,
          batchCode: "OIL-26A",
        }),
      ],
    },
    {
      id: "sku-tata-salt-1kg",
      name: "Tata Salt Iodised 1kg",
      brand: "Tata",
      categoryId: "cat-staples",
      categoryName: "Staples & Oils",
      baseUnit: "packet",
      purchaseUnit: "sack",
      factor: 25,
      price: 25,
      mrp: 28,
      reorder: 10,
      aliases: [
        { text: "टाटा मीठ", lang: "mr" },
        { text: "namak", lang: "hi" },
      ],
      batches: [
        makeBatch({
          id: "batch-salt-default",
          productId: "sku-tata-salt-1kg",
          kind: "DEFAULT_MANUAL",
          qty: 28,
          expiryDate: null,
          receivedAt: addHoursIso(anchorNow, -200),
          cost: 22,
          mrp: 28,
          batchCode: null,
        }),
      ],
    },
    {
      id: "sku-toor-dal-1kg",
      name: "Unpolished Toor Dal 1kg",
      brand: "Desi Harvest",
      categoryId: "cat-staples",
      categoryName: "Staples & Oils",
      baseUnit: "kg",
      purchaseUnit: "bag",
      factor: 30,
      price: 160,
      mrp: 175,
      reorder: 8,
      aliases: [
        { text: "तूर डाळ", lang: "mr" },
        { text: "tur dal", lang: "mixed" },
      ],
      batches: [
        makeBatch({
          id: "batch-dal-1",
          productId: "sku-toor-dal-1kg",
          kind: "DEFAULT_MANUAL",
          qty: 19,
          expiryDate: null,
          receivedAt: addHoursIso(anchorNow, -140),
          cost: 145,
          mrp: 175,
          batchCode: null,
        }),
      ],
    },
    {
      id: "sku-maggi-70g",
      name: "Maggi 2-Min Masala Noodles 70g",
      brand: "Nestle",
      categoryId: "cat-snacks",
      categoryName: "Snacks & Beverages",
      baseUnit: "packet",
      purchaseUnit: "box",
      factor: 24,
      price: 15,
      mrp: 15,
      reorder: 15,
      aliases: [
        { text: "मॅगी", lang: "mr" },
        { text: "noodles", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-maggi-1",
          productId: "sku-maggi-70g",
          kind: "PURCHASE",
          qty: 8,
          expiryDate: expPlus120,
          receivedAt: addHoursIso(anchorNow, -40),
          cost: 12,
          mrp: 15,
          batchCode: "MG-26",
        }),
      ],
    },
    {
      id: "sku-surf-excel-1kg",
      name: "Surf Excel Easy Wash 1kg",
      brand: "HUL",
      categoryId: "cat-home",
      categoryName: "Home & Personal Care",
      baseUnit: "packet",
      purchaseUnit: "case",
      factor: 12,
      price: 132,
      mrp: 140,
      reorder: 5,
      aliases: [
        { text: "सर्फ एक्सेल", lang: "mr" },
        { text: "detergent", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-surf-1",
          productId: "sku-surf-excel-1kg",
          kind: "PURCHASE",
          qty: 4,
          expiryDate: expPlus180,
          receivedAt: addHoursIso(anchorNow, -180),
          cost: 118,
          mrp: 140,
          batchCode: "SURF-09",
        }),
      ],
    },
    {
      id: "sku-bru-coffee-50g",
      name: "Bru Instant Coffee 50g",
      brand: "HUL",
      categoryId: "cat-snacks",
      categoryName: "Snacks & Beverages",
      baseUnit: "pack",
      purchaseUnit: "dozen",
      factor: 12,
      price: 110,
      mrp: 115,
      reorder: 6,
      aliases: [{ text: "ब्रू कॉफी", lang: "mr" }],
      batches: [
        makeBatch({
          id: "batch-bru-1",
          productId: "sku-bru-coffee-50g",
          kind: "PURCHASE",
          qty: 14,
          expiryDate: expPlus120,
          receivedAt: addHoursIso(anchorNow, -90),
          cost: 96,
          mrp: 115,
          batchCode: "BRU-50",
        }),
      ],
    },
    {
      id: "sku-sugar-1kg",
      name: "Madhur Pure Sugar 1kg",
      brand: "Madhur",
      categoryId: "cat-staples",
      categoryName: "Staples & Oils",
      baseUnit: "kg",
      purchaseUnit: "sack",
      factor: 25,
      price: 45,
      mrp: 50,
      reorder: 10,
      aliases: [
        { text: "साखर", lang: "mr" },
        { text: "चीनी", lang: "hi" },
        { text: "sugar", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-sugar-1",
          productId: "sku-sugar-1kg",
          kind: "DEFAULT_MANUAL",
          qty: 25,
          expiryDate: null,
          receivedAt: addHoursIso(anchorNow, -60),
          cost: 39,
          mrp: 50,
          batchCode: null,
        }),
      ],
    },
    {
      id: "sku-colgate-200g",
      name: "Colgate Strong Teeth 200g",
      brand: "Colgate",
      categoryId: "cat-home",
      categoryName: "Home & Personal Care",
      baseUnit: "piece",
      purchaseUnit: "dozen",
      factor: 12,
      price: 118,
      mrp: 125,
      reorder: 6,
      aliases: [
        { text: "कोलगेट", lang: "mr" },
        { text: "toothpaste", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-colgate-1",
          productId: "sku-colgate-200g",
          kind: "PURCHASE",
          qty: 16,
          expiryDate: expPlus180,
          receivedAt: addHoursIso(anchorNow, -75),
          cost: 102,
          mrp: 125,
          batchCode: "COL-200",
        }),
      ],
    },
    {
      id: "sku-bread-400g",
      name: "Britannia Fresh Bread 400g",
      brand: "Britannia",
      categoryId: "cat-dairy",
      categoryName: "Dairy & Bakery",
      baseUnit: "loaf",
      purchaseUnit: "crate",
      factor: 12,
      price: 45,
      mrp: 48,
      reorder: 10,
      aliases: [
        { text: "ब्रेड", lang: "mr" },
        { text: "bread", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-bread-1",
          productId: "sku-bread-400g",
          kind: "PURCHASE",
          qty: 12,
          expiryDate: expPlus24,
          receivedAt: addHoursIso(anchorNow, -18),
          cost: 37,
          mrp: 48,
          batchCode: "BRD-26",
        }),
      ],
    },
    {
      id: "sku-kolam-rice-1kg",
      name: "Wada Kolam Rice 1kg",
      brand: "Sahyadri",
      categoryId: "cat-staples",
      categoryName: "Staples & Oils",
      baseUnit: "kg",
      purchaseUnit: "sack",
      factor: 25,
      price: 75,
      mrp: 85,
      reorder: 10,
      aliases: [
        { text: "कोलम तांदूळ", lang: "mr" },
        { text: "rice", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-rice-1",
          productId: "sku-kolam-rice-1kg",
          kind: "DEFAULT_MANUAL",
          qty: 34,
          expiryDate: null,
          receivedAt: addHoursIso(anchorNow, -160),
          cost: 68,
          mrp: 85,
          batchCode: null,
        }),
      ],
    },
    {
      id: "sku-red-label-250g",
      name: "Brooke Bond Red Label Tea 250g",
      brand: "HUL",
      categoryId: "cat-snacks",
      categoryName: "Snacks & Beverages",
      baseUnit: "packet",
      purchaseUnit: "box",
      factor: 16,
      price: 142,
      mrp: 150,
      reorder: 6,
      aliases: [
        { text: "चहा पावडर", lang: "mr" },
        { text: "chai patti", lang: "hi" },
        { text: "tea", lang: "en" },
      ],
      batches: [
        makeBatch({
          id: "batch-tea-1",
          productId: "sku-red-label-250g",
          kind: "PURCHASE",
          qty: 3,
          expiryDate: expPlus120,
          receivedAt: addHoursIso(anchorNow, -110),
          cost: 126,
          mrp: 150,
          batchCode: "RL-250",
        }),
      ],
    },
    {
      id: "sku-bisleri-1l",
      name: "Bisleri Mineral Water 1L",
      brand: "Bisleri",
      categoryId: "cat-snacks",
      categoryName: "Snacks & Beverages",
      baseUnit: "bottle",
      purchaseUnit: "case",
      factor: 12,
      price: 20,
      mrp: 20,
      reorder: 12,
      aliases: [{ text: "बिसलेरी पाणी", lang: "mr" }],
      batches: [
        makeBatch({
          id: "batch-bisleri-1",
          productId: "sku-bisleri-1l",
          kind: "PURCHASE",
          qty: 24,
          expiryDate: expPlus180,
          receivedAt: addHoursIso(anchorNow, -36),
          cost: 14.5,
          mrp: 20,
          batchCode: "BIS-1L",
        }),
      ],
    },
  ];

  const products: ProductCatalogItem[] = skuSeeds.map((seed) => {
    const qty = Number(
      seed.batches
        .filter((b) => b.status === "ACTIVE")
        .reduce((acc, b) => acc + b.quantity_on_hand, 0)
        .toFixed(3),
    );

    return {
      id: seed.id,
      store_id: DEMO_STORE_ID,
      name: seed.name,
      normalized_name: seed.name.toLowerCase(),
      brand: seed.brand,
      category_id: seed.categoryId,
      barcode: null,
      base_unit_label: seed.baseUnit,
      default_purchase_unit_label: seed.purchaseUnit,
      default_units_per_purchase_unit: seed.factor,
      selling_price: seed.price,
      mrp: seed.mrp,
      reorder_level: seed.reorder,
      image_url: resolveProductImageUrl({ id: seed.id, name: seed.name }),
      is_active: true,
      created_at: createdIso,
      updated_at: createdIso,
      categoryName: seed.categoryName,
      aliases: seed.aliases.map((alias, idx) => ({
        id: `${seed.id}-alias-${idx}`,
        store_id: DEMO_STORE_ID,
        product_id: seed.id,
        alias_text: alias.text,
        normalised_alias: alias.text.toLowerCase(),
        language: alias.lang,
        source: "MERCHANT",
      })),
      batches: seed.batches,
      quantityAvailableBaseUnits: qty,
    };
  });

  const customers: CustomerRecord[] = [
    {
      id: "cust-ramesh-patil",
      store_id: DEMO_STORE_ID,
      display_name: "Ramesh Patil",
      phone: "+91 9822011223",
      consent_recorded: true,
      consent_recorded_at: addHoursIso(anchorNow, -240),
      created_at: addHoursIso(anchorNow, -240),
      updated_at: addHoursIso(anchorNow, -12),
    },
    {
      id: "cust-sunita-deshmukh",
      store_id: DEMO_STORE_ID,
      display_name: "Sunita Deshmukh",
      phone: "+91 9765409812",
      consent_recorded: true,
      consent_recorded_at: addHoursIso(anchorNow, -200),
      created_at: addHoursIso(anchorNow, -200),
      updated_at: addHoursIso(anchorNow, -8),
    },
    {
      id: "cust-kiran-kulkarni",
      store_id: DEMO_STORE_ID,
      display_name: "Kiran Kulkarni",
      phone: "+91 9423055667",
      consent_recorded: true,
      consent_recorded_at: addHoursIso(anchorNow, -150),
      created_at: addHoursIso(anchorNow, -150),
      updated_at: addHoursIso(anchorNow, -4),
    },
  ];

  // Ramesh Patil: 820 credit - 200 repayment = ₹620 previous Khata balance
  const khataEntries: KhataEntryRecord[] = [
    {
      id: "khata-demo-1",
      store_id: DEMO_STORE_ID,
      customer_id: "cust-ramesh-patil",
      entry_type: "CREDIT_GIVEN",
      amount: 820,
      reference_order_id: null,
      reference_counter_sale_id: "sale-demo-3",
      payment_method: null,
      note: "Monthly ration + Fortune Oil 1L + Rice",
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-khata-seed-1",
      created_at: addHoursIso(anchorNow, -46),
    },
    {
      id: "khata-demo-2",
      store_id: DEMO_STORE_ID,
      customer_id: "cust-ramesh-patil",
      entry_type: "PAYMENT_RECEIVED",
      amount: 200,
      reference_order_id: null,
      reference_counter_sale_id: null,
      payment_method: "UPI",
      note: "Partial UPI repayment",
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-khata-seed-2",
      created_at: addHoursIso(anchorNow, -18),
    },
    {
      id: "khata-demo-3",
      store_id: DEMO_STORE_ID,
      customer_id: "cust-sunita-deshmukh",
      entry_type: "CREDIT_GIVEN",
      amount: 315,
      reference_order_id: null,
      reference_counter_sale_id: null,
      payment_method: null,
      note: "Dairy + Tea + Sugar counter bill",
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-khata-seed-3",
      created_at: addHoursIso(anchorNow, -28),
    },
    {
      id: "khata-demo-4",
      store_id: DEMO_STORE_ID,
      customer_id: "cust-kiran-kulkarni",
      entry_type: "CREDIT_GIVEN",
      amount: 490,
      reference_order_id: null,
      reference_counter_sale_id: null,
      payment_method: null,
      note: "Toor Dal + Rice + Sugar",
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-khata-seed-4",
      created_at: addHoursIso(anchorNow, -24),
    },
    {
      id: "khata-demo-5",
      store_id: DEMO_STORE_ID,
      customer_id: "cust-kiran-kulkarni",
      entry_type: "PAYMENT_RECEIVED",
      amount: 250,
      reference_order_id: null,
      reference_counter_sale_id: null,
      payment_method: "CASH",
      note: "Evening cash jama",
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-khata-seed-5",
      created_at: addHoursIso(anchorNow, -5),
    },
  ];

  // Historical rain-day sales (12 distinct rain days in last 30d) for Maggi, Bread, Red Label Tea
  // Note: Never include Amul Butter here so Expiry Rescue's butter insufficient-history test remains valid.
  const historicalWeatherSignals: Record<string, WeatherSignalType> = {};
  const rainDaySales: CounterSaleWithItems[] = [];

  for (let d = 1; d <= 12; d += 1) {
    const dayIso = addDaysIsoDate(anchorNow, -(d * 2));
    historicalWeatherSignals[dayIso] = "RAIN";
    const createdAt = `${dayIso}T11:30:00.000Z`;
    const saleId = `sale-demo-rain-${d}`;
    rainDaySales.push({
      id: saleId,
      store_id: DEMO_STORE_ID,
      sale_number: `GF-RAIN-${100 + d}`,
      status: "COMPLETED",
      subtotal: 1942,
      discount_total: 0,
      grand_total: 1942,
      payment_mode: "CASH",
      payment_status: "CASH_RECEIVED",
      customer_id: null,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: `demo-rain-sale-${d}`,
      created_at: createdAt,
      items: [
        {
          id: `${saleId}-maggi`,
          store_id: DEMO_STORE_ID,
          counter_sale_id: saleId,
          product_id: "sku-maggi-70g",
          product_name_snapshot: "Maggi 2-Min Masala Noodles 70g",
          base_unit_label_snapshot: "packet",
          quantity_base_units: 24,
          unit_price_snapshot: 15,
          line_total: 360,
          created_at: createdAt,
        },
        {
          id: `${saleId}-bread`,
          store_id: DEMO_STORE_ID,
          counter_sale_id: saleId,
          product_id: "sku-bread-400g",
          product_name_snapshot: "Britannia Fresh Bread 400g",
          base_unit_label_snapshot: "loaf",
          quantity_base_units: 18,
          unit_price_snapshot: 45,
          line_total: 810,
          created_at: createdAt,
        },
        {
          id: `${saleId}-tea`,
          store_id: DEMO_STORE_ID,
          counter_sale_id: saleId,
          product_id: "sku-red-label-250g",
          product_name_snapshot: "Brooke Bond Red Label Tea 250g",
          base_unit_label_snapshot: "packet",
          quantity_base_units: 6,
          unit_price_snapshot: 142,
          line_total: 852,
          created_at: createdAt,
        },
      ],
    });
  }

  // Normal-day baseline sales so correlation multipliers compute cleanly (>1x spike)
  const normalDaySales: CounterSaleWithItems[] = [];
  for (let n = 1; n <= 10; n += 1) {
    const dayIso = addDaysIsoDate(anchorNow, -(n * 2 + 1));
    historicalWeatherSignals[dayIso] = "NORMAL";
    const createdAt = `${dayIso}T12:00:00.000Z`;
    const saleId = `sale-demo-norm-${n}`;
    normalDaySales.push({
      id: saleId,
      store_id: DEMO_STORE_ID,
      sale_number: `GF-NORM-${100 + n}`,
      status: "COMPLETED",
      subtotal: 532,
      discount_total: 0,
      grand_total: 532,
      payment_mode: "CASH",
      payment_status: "CASH_RECEIVED",
      customer_id: null,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: `demo-norm-sale-${n}`,
      created_at: createdAt,
      items: [
        {
          id: `${saleId}-maggi`,
          store_id: DEMO_STORE_ID,
          counter_sale_id: saleId,
          product_id: "sku-maggi-70g",
          product_name_snapshot: "Maggi 2-Min Masala Noodles 70g",
          base_unit_label_snapshot: "packet",
          quantity_base_units: 8,
          unit_price_snapshot: 15,
          line_total: 120,
          created_at: createdAt,
        },
        {
          id: `${saleId}-bread`,
          store_id: DEMO_STORE_ID,
          counter_sale_id: saleId,
          product_id: "sku-bread-400g",
          product_name_snapshot: "Britannia Fresh Bread 400g",
          base_unit_label_snapshot: "loaf",
          quantity_base_units: 6,
          unit_price_snapshot: 45,
          line_total: 270,
          created_at: createdAt,
        },
        {
          id: `${saleId}-tea`,
          store_id: DEMO_STORE_ID,
          counter_sale_id: saleId,
          product_id: "sku-red-label-250g",
          product_name_snapshot: "Brooke Bond Red Label Tea 250g",
          base_unit_label_snapshot: "packet",
          quantity_base_units: 1,
          unit_price_snapshot: 142,
          line_total: 142,
          created_at: createdAt,
        },
      ],
    });
  }

  const sales: CounterSaleWithItems[] = [
    {
      id: "sale-demo-1",
      store_id: DEMO_STORE_ID,
      sale_number: "GF-DEMO-101",
      status: "COMPLETED",
      subtotal: 135,
      discount_total: 0,
      grand_total: 135,
      payment_mode: "CASH",
      payment_status: "CASH_RECEIVED",
      customer_id: null,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-sale-seed-1",
      created_at: addHoursIso(anchorNow, -48),
      items: [
        {
          id: "sale-item-demo-1",
          store_id: DEMO_STORE_ID,
          counter_sale_id: "sale-demo-1",
          product_id: "sku-amul-milk-500",
          product_name_snapshot: "Amul Taaza Milk 500ml",
          base_unit_label_snapshot: "packet",
          quantity_base_units: 5,
          unit_price_snapshot: 27,
          line_total: 135,
          created_at: addHoursIso(anchorNow, -48),
        },
      ],
    },
    {
      id: "sale-demo-2",
      store_id: DEMO_STORE_ID,
      sale_number: "GF-DEMO-102",
      status: "COMPLETED",
      subtotal: 175,
      discount_total: 0,
      grand_total: 175,
      payment_mode: "UPI",
      payment_status: "MERCHANT_MARKED_RECEIVED",
      customer_id: null,
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-sale-seed-2",
      created_at: addHoursIso(anchorNow, -4),
      items: [
        {
          id: "sale-item-demo-2",
          store_id: DEMO_STORE_ID,
          counter_sale_id: "sale-demo-2",
          product_id: "sku-fortune-oil-1l",
          product_name_snapshot: "Fortune Sunlite Refined Oil 1L",
          base_unit_label_snapshot: "pouch",
          quantity_base_units: 1,
          unit_price_snapshot: 150,
          line_total: 150,
          created_at: addHoursIso(anchorNow, -4),
        },
        {
          id: "sale-item-demo-2b",
          store_id: DEMO_STORE_ID,
          counter_sale_id: "sale-demo-2",
          product_id: "sku-tata-salt-1kg",
          product_name_snapshot: "Tata Salt Iodised 1kg",
          base_unit_label_snapshot: "packet",
          quantity_base_units: 1,
          unit_price_snapshot: 25,
          line_total: 25,
          created_at: addHoursIso(anchorNow, -4),
        },
      ],
    },
    {
      id: "sale-demo-3",
      store_id: DEMO_STORE_ID,
      sale_number: "GF-DEMO-103",
      status: "COMPLETED",
      subtotal: 820,
      discount_total: 0,
      grand_total: 820,
      payment_mode: "KHATA",
      payment_status: "KHATA_RECORDED",
      customer_id: "cust-ramesh-patil",
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-sale-seed-3",
      created_at: addHoursIso(anchorNow, -46),
      items: [
        {
          id: "sale-item-demo-3",
          store_id: DEMO_STORE_ID,
          counter_sale_id: "sale-demo-3",
          product_id: "sku-fortune-oil-1l",
          product_name_snapshot: "Fortune Sunlite Refined Oil 1L",
          base_unit_label_snapshot: "pouch",
          quantity_base_units: 4,
          unit_price_snapshot: 150,
          line_total: 600,
          created_at: addHoursIso(anchorNow, -46),
        },
      ],
    },
    ...rainDaySales,
    ...normalDaySales,
  ];

  const ledger: StockLedgerWithDetails[] = [
    {
      id: "ledger-demo-1",
      store_id: DEMO_STORE_ID,
      product_id: "sku-amul-milk-500",
      batch_id: "batch-milk-near-2d",
      movement_type: "PURCHASE",
      quantity_delta_base_units: 19,
      unit_cost: 24.5,
      reference_type: "purchase_invoice",
      reference_id: null,
      reason: "Opening dairy crate batch",
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-ledger-1",
      created_at: addHoursIso(anchorNow, -50),
      productName: "Amul Taaza Milk 500ml",
      baseUnitLabel: "packet",
      batchKind: "PURCHASE",
      batchCode: "MILK-EXP-2D",
    },
    {
      id: "ledger-demo-2",
      store_id: DEMO_STORE_ID,
      product_id: "sku-amul-milk-500",
      batch_id: "batch-milk-near-2d",
      movement_type: "COUNTER_SALE",
      quantity_delta_base_units: -5,
      unit_cost: 24.5,
      reference_type: "counter_sale",
      reference_id: "sale-demo-1",
      reason: "Counter sale GF-DEMO-101 (FEFO)",
      actor_profile_id: DEMO_ACTOR_ID,
      idempotency_key: "demo-ledger-2",
      created_at: addHoursIso(anchorNow, -48),
      productName: "Amul Taaza Milk 500ml",
      baseUnitLabel: "packet",
      batchKind: "PURCHASE",
      batchCode: "MILK-EXP-2D",
    },
  ];

  // Pre-approved clearance offer for +2d Amul Milk (15% off -> ₹22.95)
  const clearanceOffers: BatchClearanceOfferRecord[] = [
    {
      id: "clearance-demo-milk-2d",
      store_id: DEMO_STORE_ID,
      product_id: "sku-amul-milk-500",
      batch_id: "batch-milk-near-2d",
      discount_percent: 15,
      original_unit_price: 27,
      clearance_unit_price: computeClearanceUnitPrice(27, 15),
      max_quantity_base_units: 14,
      status: "ACTIVE",
      expires_on: expPlus2,
      approved_by_profile_id: DEMO_ACTOR_ID,
      approved_at: addHoursIso(anchorNow, -1),
      created_at: addHoursIso(anchorNow, -1),
      updated_at: addHoursIso(anchorNow, -1),
    },
  ];

  // 1 NEEDS_REVIEW sample invoice (preserved for OCR gating demo & tests)
  const sampleInvoiceId = "inv-demo-mahalaxmi-01";
  const sampleInvoice: PurchaseInvoiceRecord = {
    id: sampleInvoiceId,
    store_id: DEMO_STORE_ID,
    supplier_id: null,
    supplier_name_extracted: "Mahalaxmi Wholesale Distributors, Pune",
    invoice_number: "MWD-2026-8841",
    invoice_date: addDaysIsoDate(anchorNow, 0),
    storage_path: "demo/invoices/mwd-2026-8841.jpg",
    original_mime_type: "image/jpeg",
    file_size_bytes: 284_120,
    subtotal: 2920,
    tax_total: 146,
    charges_total: 0,
    discount_total: 0,
    grand_total: 3066,
    totals_mismatch_warning: false,
    status: "NEEDS_REVIEW",
    confirmed_at: null,
    created_at: addHoursIso(anchorNow, -1),
    updated_at: addHoursIso(anchorNow, -1),
  };

  const sampleLines: PurchaseInvoiceLineRecord[] = [
    {
      id: "inv-line-demo-1",
      store_id: DEMO_STORE_ID,
      invoice_id: sampleInvoiceId,
      line_number: 1,
      raw_description: "AMUL TAAZA MILK 500ML CRATE (24 PKT)",
      matched_product_id: "sku-amul-milk-500",
      proposed_product_name: null,
      proposed_selling_price: 27,
      proposed_reorder_level: 10,
      quantity_purchased: 2,
      purchase_unit_label: "crate",
      units_per_purchase_unit: null,
      base_unit_label: "packet",
      quantity_base_units: null,
      unit_rate_ex_tax: 560,
      tax_rate_percent: 0,
      tax_amount: 0,
      line_net_amount: 1120,
      line_total_payable: 1120,
      inventory_cost_per_base_unit: null,
      mrp: 28,
      batch_code: "MILK-NEW-01",
      expiry_date: addDaysIsoDate(anchorNow, 18),
      confidence: 0.62,
      review_status: "NEEDS_REVIEW",
      warnings: ["LOW_CONFIDENCE_CONVERSION"],
    },
    {
      id: "inv-line-demo-2",
      store_id: DEMO_STORE_ID,
      invoice_id: sampleInvoiceId,
      line_number: 2,
      raw_description: "PARLE-G GOLD 250G CTN",
      matched_product_id: "sku-parle-g-250",
      proposed_product_name: null,
      proposed_selling_price: 25,
      proposed_reorder_level: 12,
      quantity_purchased: 2,
      purchase_unit_label: "carton",
      units_per_purchase_unit: 24,
      base_unit_label: "packet",
      quantity_base_units: 48,
      unit_rate_ex_tax: 485,
      tax_rate_percent: 5,
      tax_amount: 48.5,
      line_net_amount: 970,
      line_total_payable: 1018.5,
      inventory_cost_per_base_unit: 21.2188,
      mrp: 25,
      batch_code: "PG-NEW-24",
      expiry_date: null,
      confidence: 0.74,
      review_status: "NEEDS_REVIEW",
      warnings: ["VERIFY_EXPIRY_DATE"],
    },
    {
      id: "inv-line-demo-3",
      store_id: DEMO_STORE_ID,
      invoice_id: sampleInvoiceId,
      line_number: 3,
      raw_description: "RED LABEL TEA 250G BOX X 6",
      matched_product_id: "sku-red-label-250g",
      proposed_product_name: null,
      proposed_selling_price: 142,
      proposed_reorder_level: 6,
      quantity_purchased: 1,
      purchase_unit_label: "box",
      units_per_purchase_unit: 6,
      base_unit_label: "packet",
      quantity_base_units: 6,
      unit_rate_ex_tax: 883.33,
      tax_rate_percent: 5,
      tax_amount: 44.17,
      line_net_amount: 883.33,
      line_total_payable: 927.5,
      inventory_cost_per_base_unit: 154.5833,
      mrp: 150,
      batch_code: "RL-NEW-06",
      expiry_date: addDaysIsoDate(anchorNow, 150),
      confidence: 0.94,
      review_status: "ACCEPTED",
      warnings: [],
    },
  ];

  // 12 Confirmed historical invoices across 3 suppliers for Sasta Supplier intelligence
  const supplierSpecs = [
    {
      supplier: "Patil Traders",
      offsetStart: 70,
      stepDays: 18,
      prices: {
        butter: [52, 54, 55, 56],
        oil: [132, 133, 134, 135],
        dal: [148, 150, 152, 154],
        tea: [128, 130, 132, 134],
      },
    },
    {
      supplier: "Mehta Wholesale",
      offsetStart: 65,
      stepDays: 17,
      prices: {
        butter: [53, 52, 51, 51],
        oil: [140, 141, 142, 142],
        dal: [142, 141, 140, 140],
        tea: [122, 121, 120, 120],
      },
    },
    {
      supplier: "Sharma Distributors",
      offsetStart: 60,
      stepDays: 15,
      prices: {
        butter: [50, 49.5, 49, 49],
        oil: [137, 138, 139, 139],
        dal: [145, 146, 146, 147],
        tea: [125, 126, 126, 127],
      },
    },
  ];

  const historicalSupplierInvoices: PurchaseInvoiceRecord[] = [];
  const historicalSupplierInvoiceDetails: Record<string, InvoiceDetailResponse> = {};

  supplierSpecs.forEach((spec, sIdx) => {
    for (let k = 0; k < 4; k += 1) {
      const invId = `hist-inv-${sIdx}-${k}`;
      const invDate = addDaysIsoDate(anchorNow, -(spec.offsetStart - k * spec.stepDays));
      const createdAt = `${invDate}T09:00:00.000Z`;

      const butterUnit = spec.prices.butter[k]!;
      const oilUnit = spec.prices.oil[k]!;
      const dalUnit = spec.prices.dal[k]!;
      const teaUnit = spec.prices.tea[k]!;

      const inv: PurchaseInvoiceRecord = {
        id: invId,
        store_id: DEMO_STORE_ID,
        supplier_id: null,
        supplier_name_extracted: spec.supplier,
        invoice_number: `SUP-${sIdx + 1}0${k + 1}`,
        invoice_date: invDate,
        storage_path: `demo/invoices/${invId}.jpg`,
        original_mime_type: "image/jpeg",
        file_size_bytes: 210_000,
        subtotal: 0,
        tax_total: 0,
        charges_total: 0,
        discount_total: 0,
        grand_total: Number((butterUnit * 20 + oilUnit * 16 + dalUnit * 30 + teaUnit * 16).toFixed(2)),
        totals_mismatch_warning: false,
        status: "CONFIRMED",
        confirmed_at: createdAt,
        created_at: createdAt,
        updated_at: createdAt,
      };

      const lines: PurchaseInvoiceLineRecord[] = [
        {
          id: `${invId}-l1`,
          store_id: DEMO_STORE_ID,
          invoice_id: invId,
          line_number: 1,
          raw_description: "Amul Pasteurised Butter 100g",
          matched_product_id: "sku-amul-butter-100",
          proposed_product_name: null,
          proposed_selling_price: 58,
          proposed_reorder_level: 6,
          quantity_purchased: 1,
          purchase_unit_label: "box",
          units_per_purchase_unit: 20,
          base_unit_label: "pack",
          quantity_base_units: 20,
          unit_rate_ex_tax: butterUnit,
          tax_rate_percent: 5,
          tax_amount: 0,
          line_net_amount: butterUnit * 20,
          line_total_payable: butterUnit * 20,
          inventory_cost_per_base_unit: butterUnit,
          mrp: 60,
          batch_code: null,
          expiry_date: null,
          confidence: 0.95,
          review_status: "ACCEPTED",
          warnings: [],
        },
        {
          id: `${invId}-l2`,
          store_id: DEMO_STORE_ID,
          invoice_id: invId,
          line_number: 2,
          raw_description: "Fortune Sunlite Refined Oil 1L",
          matched_product_id: "sku-fortune-oil-1l",
          proposed_product_name: null,
          proposed_selling_price: 150,
          proposed_reorder_level: 8,
          quantity_purchased: 1,
          purchase_unit_label: "tin",
          units_per_purchase_unit: 16,
          base_unit_label: "pouch",
          quantity_base_units: 16,
          unit_rate_ex_tax: oilUnit,
          tax_rate_percent: 5,
          tax_amount: 0,
          line_net_amount: oilUnit * 16,
          line_total_payable: oilUnit * 16,
          inventory_cost_per_base_unit: oilUnit,
          mrp: 160,
          batch_code: null,
          expiry_date: null,
          confidence: 0.93,
          review_status: "ACCEPTED",
          warnings: [],
        },
        {
          id: `${invId}-l3`,
          store_id: DEMO_STORE_ID,
          invoice_id: invId,
          line_number: 3,
          raw_description: "Unpolished Toor Dal 1kg",
          matched_product_id: "sku-toor-dal-1kg",
          proposed_product_name: null,
          proposed_selling_price: 160,
          proposed_reorder_level: 8,
          quantity_purchased: 1,
          purchase_unit_label: "bag",
          units_per_purchase_unit: 30,
          base_unit_label: "kg",
          quantity_base_units: 30,
          unit_rate_ex_tax: dalUnit,
          tax_rate_percent: 0,
          tax_amount: 0,
          line_net_amount: dalUnit * 30,
          line_total_payable: dalUnit * 30,
          inventory_cost_per_base_unit: dalUnit,
          mrp: 175,
          batch_code: null,
          expiry_date: null,
          confidence: 0.92,
          review_status: "ACCEPTED",
          warnings: [],
        },
        {
          id: `${invId}-l4`,
          store_id: DEMO_STORE_ID,
          invoice_id: invId,
          line_number: 4,
          raw_description: "Brooke Bond Red Label Tea 250g",
          matched_product_id: "sku-red-label-250g",
          proposed_product_name: null,
          proposed_selling_price: 142,
          proposed_reorder_level: 6,
          quantity_purchased: 1,
          purchase_unit_label: "box",
          units_per_purchase_unit: 16,
          base_unit_label: "packet",
          quantity_base_units: 16,
          unit_rate_ex_tax: teaUnit,
          tax_rate_percent: 5,
          tax_amount: 0,
          line_net_amount: teaUnit * 16,
          line_total_payable: teaUnit * 16,
          inventory_cost_per_base_unit: teaUnit,
          mrp: 150,
          batch_code: null,
          expiry_date: null,
          confidence: 0.91,
          review_status: "ACCEPTED",
          warnings: [],
        },
      ];

      historicalSupplierInvoices.push(inv);
      historicalSupplierInvoiceDetails[invId] = {
        invoice: inv,
        latestJob: null,
        lines,
      };
    }
  });

  return {
    storeId: DEMO_STORE_ID,
    storeName: DEMO_STORE_NAME,
    storeSlug: DEMO_STORE_SLUG,
    upiVpa: DEMO_UPI_VPA,
    products,
    categories,
    customers,
    khataEntries,
    sales,
    ledger,
    invoices: [sampleInvoice],
    invoiceDetails: {
      [sampleInvoiceId]: {
        invoice: sampleInvoice,
        latestJob: {
          id: "ocr-job-demo-1",
          store_id: DEMO_STORE_ID,
          invoice_id: sampleInvoiceId,
          status: "COMPLETED",
          attempt_count: 1,
          max_attempts: 3,
          locked_until: null,
          processor_request_id: "demo-ocr-req-1",
          last_error_code: null,
          created_at: addHoursIso(anchorNow, -1),
          updated_at: addHoursIso(anchorNow, -1),
        },
        lines: sampleLines,
      },
    },
    historicalSupplierInvoices,
    historicalSupplierInvoiceDetails,
    historicalWeatherSignals,
    clearanceOffers,
    updatedAtIso: createdIso,
    demoMode: true,
    demoResetCount,
  };
}
