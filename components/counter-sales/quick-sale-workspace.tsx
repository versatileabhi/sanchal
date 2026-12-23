"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  ProductImageTile,
} from "@/components/ui";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import {
  PENDING_VOICE_DRAFT_PREFIX,
  type PendingVoiceDraftPayload,
} from "@/components/dashboard/dashboard-voice-hero";
import { emitSalesSummaryUpdated } from "@/components/layout/today-summary-bar";

const LazyVoiceCheckoutSheet = dynamic(
  () => import("@/components/voice-checkout/voice-checkout-sheet"),
  { ssr: false },
);
const LazyUpiIntentQr = dynamic(
  () => import("@/components/khata/upi-intent-qr"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[120px] w-[120px] border border-border-warm bg-sandstone/40" />
    ),
  },
);

function nowPerfMs(): number {
  return typeof performance !== "undefined" ? performance.now() : 0;
}

function buildQuickSaleNumber(isDemo: boolean): string {
  return `GF-${isDemo ? "DEMO" : "POS"}-${Math.floor(100 + Math.random() * 900)}`;
}

function computeRecentFrequentProducts(
  products: ProductCatalogItem[],
  sales: CounterSaleWithItems[],
  cutoffMs: number,
): ProductCatalogItem[] {
  const freqMap = new Map<string, number>();

  for (const sale of sales) {
    const createdMs = Date.parse(sale.created_at);
    if (Number.isFinite(createdMs) && createdMs < cutoffMs) continue;
    for (const item of sale.items) {
      freqMap.set(
        item.product_id,
        (freqMap.get(item.product_id) ?? 0) + Number(item.quantity_base_units || 0),
      );
    }
  }

  const activeProducts = products.filter((p) => p.quantityAvailableBaseUnits > 0);
  const ordered: ProductCatalogItem[] = [];
  const seen = new Set<string>();

  const rankedIds = Array.from(freqMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([pid]) => pid);

  for (const pid of rankedIds) {
    const found = activeProducts.find((p) => p.id === pid);
    if (found && !seen.has(found.id)) {
      seen.add(found.id);
      ordered.push(found);
      if (ordered.length >= 6) break;
    }
  }

  if (ordered.length < 6) {
    for (const prod of activeProducts) {
      if (!seen.has(prod.id)) {
        seen.add(prod.id);
        ordered.push(prod);
        if (ordered.length >= 6) break;
      }
    }
  }

  return ordered;
}
import {
  DEMO_UPDATED_EVENT,
  emitDemoSnapshotUpdated,
} from "@/components/layout/demo-mode-bar";
import { SplitPaymentSheet } from "@/components/counter-sales/split-payment-sheet";
import {
  getProductCategoryEmoji,
  resolveProductImageUrl,
} from "@/features/catalog/product-images";
import type { ProductCatalogItem } from "@/features/catalog/types";
import { allocateFefoBatches } from "@/features/counter-sales/service";
import {
  fromPaise,
  toPaise,
  type NormalizedSplitAllocation,
  type SplitPaymentAllocationInput,
} from "@/features/counter-sales/split-pay";
import type {
  CounterSalePaymentMode,
  CounterSaleWithItems,
} from "@/features/counter-sales/types";
import {
  validateBatchClearanceEligibility,
  type BatchClearanceOfferRecord,
} from "@/features/health/expiry-rescue";
import type { CustomerRecord, KhataEntryRecord } from "@/features/khata/types";
import { DEMO_STORE_ID, DEMO_UPI_VPA } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  applyDemoCounterSale,
  deriveReceiptBreakdown,
  ensureJudgeDemoSnapshot,
  readStoreSnapshot,
  selectCustomerKhataWithQueue,
  selectProductsWithQueue,
  selectSalesWithQueue,
  writeStoreSnapshot,
  type QueuedCounterSaleLine,
  type ReceiptBreakdown,
} from "@/lib/offline/store-cache";
import {
  enqueueSyncMutation,
  flushSyncQueue,
  isDemoSimulatedOffline,
  readSyncQueue,
  recordCheckoutLatencySample,
  subscribeSyncQueue,
  type SyncQueueItem,
  type SyncQueueStatus,
} from "@/lib/offline/sync-queue";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

export interface QuickSaleWorkspaceProps {
  storeId: string;
  storeName?: string;
  upiVpa?: string;
  language: SupportedLanguage;
  initialProducts: ProductCatalogItem[];
  initialSales: CounterSaleWithItems[];
  initialCustomers: CustomerRecord[];
  initialClearanceOffers?: BatchClearanceOfferRecord[];
  isDemoMode?: boolean;
}

interface CartItemDraft {
  productId: string;
  quantityBaseUnits: number;
  clearanceOfferId: string | null;
  batchId: string | null;
}

interface SaleConfirmationDetails {
  saleNumber: string;
  originalSubtotal: number;
  clearanceDiscountTotal: number;
  grandTotal: number;
  paymentMode: CounterSalePaymentMode;
  paymentStatus: string;
  paymentAllocations: NormalizedSplitAllocation[];
  syncStatus: SyncQueueStatus;
  idempotentReplay: boolean;
  idempotencyKey: string;
  itemsSummary: Array<{
    productName: string;
    quantityBaseUnits: number;
    baseUnitLabel: string;
    originalUnitPrice: number;
    finalUnitPrice: number;
    discountAmount: number;
    lineTotal: number;
  }>;
  khataReceipt?: {
    customerName: string;
    customerPhone: string | null;
    breakdown: ReceiptBreakdown;
  };
  allocations: Array<{
    batchId: string;
    batchKind: string;
    expiryDate: string | null;
    quantityDeductedBaseUnits: number;
  }>;
}

export function QuickSaleWorkspace({
  storeId,
  storeName = "GallaFlow Store",
  upiVpa = DEMO_UPI_VPA,
  language,
  initialProducts,
  initialSales,
  initialCustomers,
  initialClearanceOffers = [],
  isDemoMode = false,
}: QuickSaleWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dict = getDictionary(language);
  const demoActive = isDemoMode || storeId === DEMO_STORE_ID;

  const [baseProducts, setBaseProducts] =
    useState<ProductCatalogItem[]>(initialProducts);
  const [baseSales, setBaseSales] =
    useState<CounterSaleWithItems[]>(initialSales);
  const [customers, setCustomers] =
    useState<CustomerRecord[]>(initialCustomers);
  const [baseKhataEntries, setBaseKhataEntries] = useState<KhataEntryRecord[]>([]);
  const [clearanceOffers, setClearanceOffers] = useState<
    BatchClearanceOfferRecord[]
  >(initialClearanceOffers);
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const deferredSearch = useDeferredValue(searchQuery);
  const [skuVisibleLimit, setSkuVisibleLimit] = useState(12);
  const [salesVisibleLimit, setSalesVisibleLimit] = useState(10);
  const [recentCutoffMs] = useState(() => Date.now() - 30 * 86_400_000);

  const initialClearanceProd = searchParams?.get("clearanceProductId") ?? null;
  const initialClearanceBatch = searchParams?.get("clearanceBatchId") ?? null;
  const initialClearanceOffer = searchParams?.get("clearanceOfferId") ?? null;

  const [selectedProductId, setSelectedProductId] = useState<string>(
    initialClearanceProd ||
      initialProducts.find((p) => p.quantityAvailableBaseUnits > 0)?.id ||
      initialProducts[0]?.id ||
      "",
  );
  const [quantity, setQuantity] = useState<string>("1");
  const [useClearanceOffer, setUseClearanceOffer] = useState<boolean>(
    Boolean(initialClearanceProd && initialClearanceOffer),
  );
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(
    initialClearanceBatch,
  );
  const [cartItems, setCartItems] = useState<CartItemDraft[]>([]);

  const [paymentMode, setPaymentMode] =
    useState<CounterSalePaymentMode>("CASH");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    initialCustomers[0]?.id ?? "",
  );
  const [upiMarkedReceived, setUpiMarkedReceived] = useState(false);
  const [splitSheetOpen, setSplitSheetOpen] = useState(false);
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [barcodeLookupQuery, setBarcodeLookupQuery] = useState("");
  const [customerSearchQuery, setCustomerSearchQuery] = useState("");
  const [voiceKhataCountdownSec, setVoiceKhataCountdownSec] = useState<number | null>(null);
  const voiceKhataTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [splitPresetAmounts, setSplitPresetAmounts] = useState<{
    cashPaise?: number;
    upiPaise?: number;
    khataPaise?: number;
  }>({});

  const idempotencyKeyRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<SaleConfirmationDetails | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  // Consume optional pending voice draft transferred from Dashboard Bol Ke Bill hero
  useEffect(() => {
    if (typeof window === "undefined") return;
    queueMicrotask(() => {
      try {
        const storageKey = `${PENDING_VOICE_DRAFT_PREFIX}${storeId}`;
        const raw = window.sessionStorage.getItem(storageKey);
        if (!raw) return;
        window.sessionStorage.removeItem(storageKey);
        const parsed = JSON.parse(raw) as PendingVoiceDraftPayload;
        if (Array.isArray(parsed.items) && parsed.items.length > 0) {
          setCartItems(
            parsed.items.map((item) => ({
              productId: item.productId,
              quantityBaseUnits: item.quantityBaseUnits,
              clearanceOfferId: null,
              batchId: null,
            })),
          );
        }
        if (parsed.customerId) {
          setSelectedCustomerId(parsed.customerId);
        }
        if (parsed.paymentMode) {
          setPaymentMode(parsed.paymentMode);
          if (parsed.paymentMode === "SPLIT") {
            setSplitPresetAmounts({});
            setSplitSheetOpen(true);
          } else if (window.innerWidth < 768 && parsed.items?.length > 0) {
            setMobileCartOpen(true);
          }
        } else if (window.innerWidth < 768 && parsed.items?.length > 0) {
          setMobileCartOpen(true);
        }
      } catch {
        // Ignore malformed draft
      }
    });
  }, [storeId]);

  // Instant hydration from local IndexedDB/localStorage snapshot
  useEffect(() => {
    let active = true;
    const syncCache = async () => {
      const snap = demoActive
        ? await ensureJudgeDemoSnapshot()
        : await readStoreSnapshot(storeId);
      if (!active) return;
      setQueueItems(readSyncQueue(storeId));
      if (snap) {
        setBaseProducts(snap.products);
        setBaseSales(snap.sales);
        setCustomers(snap.customers);
        setBaseKhataEntries(snap.khataEntries);
        setClearanceOffers(snap.clearanceOffers ?? []);
        setSelectedProductId((prev) =>
          snap.products.some((p) => p.id === prev)
            ? prev
            : (snap.products[0]?.id ?? ""),
        );
        setSelectedCustomerId((prev) =>
          snap.customers.some((c) => c.id === prev)
            ? prev
            : (snap.customers[0]?.id ?? ""),
        );
      } else if (!demoActive) {
        const nowIso = new Date().toISOString();
        await writeStoreSnapshot({
          storeId,
          storeName,
          storeSlug: "",
          upiVpa,
          products: initialProducts,
          categories: [],
          customers: initialCustomers,
          khataEntries: [],
          sales: initialSales,
          ledger: [],
          invoices: [],
          invoiceDetails: {},
          clearanceOffers: initialClearanceOffers,
          updatedAtIso: nowIso,
          demoMode: false,
          demoResetCount: 0,
        });
      }
    };

    void syncCache();
    const unsubQueue = subscribeSyncQueue(storeId, () => {
      setQueueItems(readSyncQueue(storeId));
    });
    const onDemoUpdated = () => {
      void syncCache();
    };
    window.addEventListener(DEMO_UPDATED_EVENT, onDemoUpdated);
    return () => {
      active = false;
      unsubQueue();
      window.removeEventListener(DEMO_UPDATED_EVENT, onDemoUpdated);
      if (voiceKhataTimerRef.current) clearInterval(voiceKhataTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, demoActive]);

  // Single-source selectors over (base + un-synced queued deltas)
  const products = useMemo(
    () =>
      selectProductsWithQueue({
        baseProducts,
        baseSales,
        queueItems,
      }),
    [baseProducts, baseSales, queueItems],
  );

  const sales = useMemo(
    () =>
      selectSalesWithQueue({
        baseSales,
        queueItems,
      }),
    [baseSales, queueItems],
  );

  const activeOfferByProductId = useMemo(() => {
    const map = new Map<string, BatchClearanceOfferRecord>();
    for (const offer of clearanceOffers) {
      if (offer.status === "ACTIVE") {
        map.set(offer.product_id, offer);
      }
    }
    return map;
  }, [clearanceOffers]);

  const categoryOptions = useMemo(() => {
    const names = new Set<string>(["All"]);
    for (const prod of products) {
      if (prod.categoryName) names.add(prod.categoryName);
    }
    return Array.from(names);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const needle = deferredSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== "All" && p.categoryName !== selectedCategory) {
        return false;
      }
      if (!needle) return true;
      return (
        p.name.toLowerCase().includes(needle) ||
        p.normalized_name.includes(needle) ||
        (p.barcode ? p.barcode.toLowerCase().includes(needle) : false) ||
        p.aliases.some((a) => a.normalised_alias.includes(needle))
      );
    });
  }, [products, deferredSearch, selectedCategory]);

  const filteredCustomersForKhata = useMemo(() => {
    const q = customerSearchQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.display_name.toLowerCase().includes(q) ||
        (c.phone ? c.phone.toLowerCase().includes(q) : false),
    );
  }, [customers, customerSearchQuery]);

  const cartQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cartItems) {
      map.set(
        item.productId,
        Number(((map.get(item.productId) ?? 0) + item.quantityBaseUnits).toFixed(3)),
      );
    }
    return map;
  }, [cartItems]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, skuVisibleLimit),
    [filteredProducts, skuVisibleLimit],
  );

  const visibleSales = useMemo(
    () => sales.slice(0, salesVisibleLimit),
    [sales, salesVisibleLimit],
  );

  // Top 6 frequently sold products over the last 30 days (with active fallback)
  const recentProducts = useMemo(
    () => computeRecentFrequentProducts(products, sales, recentCutoffMs),
    [products, sales, recentCutoffMs],
  );

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

  const selectedProductOffer = useMemo(() => {
    if (!selectedProduct) return null;
    const offer = activeOfferByProductId.get(selectedProduct.id);
    if (!offer) return null;
    const batch = selectedProduct.batches.find((b) => b.id === offer.batch_id);
    if (!batch || batch.status !== "ACTIVE" || batch.quantity_on_hand <= 0) {
      return null;
    }
    return { offer, batch };
  }, [selectedProduct, activeOfferByProductId]);

  const customerBalancesMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of customers) {
      map.set(
        c.id,
        selectCustomerKhataWithQueue({
          customer: c,
          baseEntries: baseKhataEntries,
          queueItems,
        }).derivedBalance,
      );
    }
    return map;
  }, [customers, baseKhataEntries, queueItems]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const parsedQty = Number(quantity);
  const isValidQty = Number.isFinite(parsedQty) && parsedQty > 0;

  // Build effective checkout lines: either explicit multi-item cart OR current selected product + qty
  const effectiveDraftLines = useMemo<CartItemDraft[]>(() => {
    if (cartItems.length > 0) return cartItems;
    if (!selectedProduct || !isValidQty) return [];
    const activeOffer = useClearanceOffer ? selectedProductOffer : null;
    return [
      {
        productId: selectedProduct.id,
        quantityBaseUnits: parsedQty,
        clearanceOfferId: activeOffer?.offer.id ?? null,
        batchId:
          activeOffer?.batch.id ??
          (selectedBatchId &&
          selectedProduct.batches.some((b) => b.id === selectedBatchId)
            ? selectedBatchId
            : null),
      },
    ];
  }, [
    cartItems,
    selectedProduct,
    isValidQty,
    parsedQty,
    useClearanceOffer,
    selectedProductOffer,
    selectedBatchId,
  ]);

  const resolvedBillTotals = useMemo(() => {
    let originalPaise = 0;
    let finalPaise = 0;
    const lines: QueuedCounterSaleLine[] = [];

    for (const draft of effectiveDraftLines) {
      const product = products.find((p) => p.id === draft.productId);
      if (!product) continue;

      let unitPrice = product.selling_price;
      let discountPerUnit = 0;

      if (draft.clearanceOfferId) {
        const offer = clearanceOffers.find(
          (o) => o.id === draft.clearanceOfferId,
        );
        const batch = product.batches.find(
          (b) => b.id === (draft.batchId ?? offer?.batch_id),
        );
        const check = validateBatchClearanceEligibility({
          product,
          batch,
          offer,
          requestedQuantityBaseUnits: draft.quantityBaseUnits,
        });
        if (check.eligible) {
          unitPrice = check.finalUnitPrice;
          discountPerUnit = check.discountPerUnit;
        }
      }

      const lineOrigPaise = toPaise(
        product.selling_price * draft.quantityBaseUnits,
      );
      const lineFinalPaise = toPaise(unitPrice * draft.quantityBaseUnits);
      originalPaise += lineOrigPaise;
      finalPaise += lineFinalPaise;

      lines.push({
        productId: product.id,
        productName: product.name,
        baseUnitLabel: product.base_unit_label,
        unitPrice,
        originalUnitPrice: product.selling_price,
        discountPerUnit,
        quantityBaseUnits: draft.quantityBaseUnits,
        clearanceOfferId: draft.clearanceOfferId,
        batchId: draft.batchId,
      });
    }

    return {
      lines,
      originalSubtotalPaise: originalPaise,
      grandTotalPaise: finalPaise,
      clearanceDiscountPaise: Math.max(0, originalPaise - finalPaise),
    };
  }, [effectiveDraftLines, products, clearanceOffers]);

  const computedTotal = fromPaise(resolvedBillTotals.grandTotalPaise);

  const upiDeepLink = useMemo(() => {
    if (paymentMode !== "UPI" || computedTotal <= 0) return null;
    const params = new URLSearchParams({
      pa: upiVpa,
      pn: storeName,
      am: computedTotal.toFixed(2),
      cu: "INR",
      tn: selectedProduct ? `Bill ${selectedProduct.name}` : "Counter Bill",
    });
    return `upi://pay?${params.toString()}`;
  }, [paymentMode, computedTotal, selectedProduct, upiVpa, storeName]);

  function resetDraftKey() {
    idempotencyKeyRef.current = crypto.randomUUID();
  }

  function addSelectedToCart() {
    if (!selectedProduct || !isValidQty) return;
    setErrorMessage(null);
    const activeOffer = useClearanceOffer ? selectedProductOffer : null;
    setCartItems((prev) => {
      const existingIdx = prev.findIndex(
        (c) =>
          c.productId === selectedProduct.id &&
          c.clearanceOfferId === (activeOffer?.offer.id ?? null),
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantityBaseUnits: Number(
            (next[existingIdx].quantityBaseUnits + parsedQty).toFixed(3),
          ),
        };
        return next;
      }
      return [
        ...prev,
        {
          productId: selectedProduct.id,
          quantityBaseUnits: parsedQty,
          clearanceOfferId: activeOffer?.offer.id ?? null,
          batchId: activeOffer?.batch.id ?? null,
        },
      ];
    });
    setQuantity("1");
    resetDraftKey();
  }

  function quickAddProductToCart(product: ProductCatalogItem) {
    if (product.quantityAvailableBaseUnits <= 0) return;
    setErrorMessage(null);
    setSelectedProductId(product.id);
    const offer = activeOfferByProductId.get(product.id);
    const eligibleOffer =
      offer &&
      product.batches.some(
        (b) =>
          b.id === offer.batch_id &&
          b.status === "ACTIVE" &&
          b.quantity_on_hand > 0,
      )
        ? offer
        : null;
    setUseClearanceOffer(Boolean(eligibleOffer));
    setSelectedBatchId(eligibleOffer?.batch_id ?? null);

    setCartItems((prev) => {
      const existingIdx = prev.findIndex(
        (c) =>
          c.productId === product.id &&
          c.clearanceOfferId === (eligibleOffer?.id ?? null),
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantityBaseUnits: Number(
            (next[existingIdx].quantityBaseUnits + 1).toFixed(3),
          ),
        };
        return next;
      }
      return [
        ...prev,
        {
          productId: product.id,
          quantityBaseUnits: 1,
          clearanceOfferId: eligibleOffer?.id ?? null,
          batchId: eligibleOffer?.batch_id ?? null,
        },
      ];
    });
    resetDraftKey();
  }

  function updateCartProductQuantity(productId: string, delta: number) {
    setErrorMessage(null);
    setCartItems((prev) => {
      const idx = prev.findIndex((c) => c.productId === productId);
      if (idx === -1) return prev;
      const nextQty = Number((prev[idx].quantityBaseUnits + delta).toFixed(3));
      if (nextQty <= 0) {
        return prev.filter((_, i) => i !== idx);
      }
      const next = [...prev];
      next[idx] = { ...next[idx], quantityBaseUnits: nextQty };
      return next;
    });
    resetDraftKey();
  }

  function toggleLineClearanceOffer(productId: string) {
    const product = products.find((p) => p.id === productId);
    const offer = activeOfferByProductId.get(productId);
    if (!product || !offer) return;
    setCartItems((prev) =>
      prev.map((line) => {
        if (line.productId !== productId) return line;
        if (line.clearanceOfferId) {
          return { ...line, clearanceOfferId: null, batchId: null };
        }
        return {
          ...line,
          clearanceOfferId: offer.id,
          batchId: offer.batch_id,
        };
      }),
    );
    resetDraftKey();
  }

  function load850SplitPayDemoPreset() {
    setErrorMessage(null);
    setConfirmation(null);
    // 4 × Fortune Oil (₹150 = ₹600) + 2 × Wada Kolam Rice (₹75 = ₹150) + 4 × Parle-G (₹25 = ₹100) = ₹850.00
    setCartItems([
      {
        productId: "sku-fortune-oil-1l",
        quantityBaseUnits: 4,
        clearanceOfferId: null,
        batchId: null,
      },
      {
        productId: "sku-kolam-rice-1kg",
        quantityBaseUnits: 2,
        clearanceOfferId: null,
        batchId: null,
      },
      {
        productId: "sku-parle-g-250",
        quantityBaseUnits: 4,
        clearanceOfferId: null,
        batchId: null,
      },
    ]);
    setSelectedCustomerId("cust-ramesh-patil");
    setPaymentMode("SPLIT");
    setSplitPresetAmounts({
      cashPaise: 30000,
      upiPaise: 40000,
      khataPaise: 15000,
    });
    setSplitSheetOpen(true);
    resetDraftKey();
  }

  async function refreshOnlineData() {
    if (demoActive || (typeof navigator !== "undefined" && !navigator.onLine)) {
      return;
    }
    const [prodRes, salesRes] = await Promise.all([
      fetch(`/api/stores/${storeId}/products`, { method: "GET" }),
      fetch(`/api/stores/${storeId}/counter-sales`, { method: "GET" }),
    ]);

    if (prodRes.ok) {
      const prodJson = (await prodRes.json()) as {
        ok: boolean;
        data?: { products: ProductCatalogItem[] };
      };
      if (prodJson.ok && prodJson.data) {
        setBaseProducts(prodJson.data.products);
      }
    }

    if (salesRes.ok) {
      const salesJson = (await salesRes.json()) as {
        ok: boolean;
        data?: { sales: CounterSaleWithItems[] };
      };
      if (salesJson.ok && salesJson.data) {
        setBaseSales(salesJson.data.sales);
      }
    }

    router.refresh();
  }

  async function executeCounterSaleSubmit(options: {
    mode: CounterSalePaymentMode;
    splitAllocations?: SplitPaymentAllocationInput[];
    customerIdOverride?: string | null;
  }) {
    const tapStart = nowPerfMs();
    setErrorMessage(null);
    setConfirmation(null);

    if (resolvedBillTotals.lines.length === 0) {
      setErrorMessage("Select at least one product and quantity > 0.");
      return;
    }

    // Revalidate stock & batch clearance eligibility before enqueueing
    const allAllocPreviews: SaleConfirmationDetails["allocations"] = [];
    for (const line of resolvedBillTotals.lines) {
      const product = products.find((p) => p.id === line.productId);
      if (!product) {
        setErrorMessage(`Product ${line.productName} not found.`);
        return;
      }
      if (line.clearanceOfferId) {
        const offer = clearanceOffers.find(
          (o) => o.id === line.clearanceOfferId,
        );
        const batch = product.batches.find(
          (b) => b.id === (line.batchId ?? offer?.batch_id),
        );
        const check = validateBatchClearanceEligibility({
          product,
          batch,
          offer,
          requestedQuantityBaseUnits: line.quantityBaseUnits,
        });
        if (!check.eligible) {
          setErrorMessage(
            check.reason ?? "Clearance batch is no longer eligible for sale.",
          );
          return;
        }
      }
      const targetBatches = line.batchId
        ? product.batches.filter((b) => b.id === line.batchId)
        : product.batches;
      try {
        const steps = allocateFefoBatches(targetBatches, line.quantityBaseUnits);
        allAllocPreviews.push(...steps);
      } catch {
        setErrorMessage(
          `Insufficient eligible stock for ${product.name} (${formatBaseQuantity(
            product.quantityAvailableBaseUnits,
            product.base_unit_label,
          )} available).`,
        );
        return;
      }
    }

    const effectiveCustomerId =
      options.customerIdOverride !== undefined
        ? options.customerIdOverride
        : options.mode === "KHATA"
          ? selectedCustomerId
          : null;

    if (options.mode === "KHATA" && !effectiveCustomerId) {
      setErrorMessage("Select a same-store customer for Khata credit sales.");
      return;
    }

    const activeKey =
      idempotencyKeyRef.current ??
      (idempotencyKeyRef.current = crypto.randomUUID());

    if (inFlightKeyRef.current === activeKey || isSubmitting) {
      return;
    }
    inFlightKeyRef.current = activeKey;
    setIsSubmitting(true);

    try {
      const firstLine = resolvedBillTotals.lines[0];
      const saleNumber = buildQuickSaleNumber(demoActive);

      const khataShareRupees =
        options.mode === "KHATA"
          ? computedTotal
          : options.mode === "SPLIT"
            ? fromPaise(
                options.splitAllocations?.find((a) => a.paymentMode === "KHATA")
                  ?.amountPaise ?? 0,
              )
            : 0;

      const targetCustomer = effectiveCustomerId
        ? customers.find((c) => c.id === effectiveCustomerId) ?? null
        : null;
      const prevBalance = effectiveCustomerId
        ? (customerBalancesMap.get(effectiveCustomerId) ?? 0)
        : 0;

      const queuedPayload = {
        items: resolvedBillTotals.lines,
        productId: firstLine.productId,
        productName: firstLine.productName,
        baseUnitLabel: firstLine.baseUnitLabel,
        unitPrice: firstLine.unitPrice,
        quantityBaseUnits: firstLine.quantityBaseUnits,
        paymentMode: options.mode,
        upiMarkedReceived: options.mode === "UPI" ? upiMarkedReceived : false,
        paymentAllocations: options.splitAllocations,
        grandTotalPaise: resolvedBillTotals.grandTotalPaise,
        customerId: effectiveCustomerId,
        customerName: targetCustomer?.display_name ?? null,
        saleNumber,
      };

      const enqueued = enqueueSyncMutation({
        storeId,
        kind: "COUNTER_SALE",
        payload: queuedPayload,
        idempotencyKey: activeKey,
      });

      recordCheckoutLatencySample(storeId, nowPerfMs() - tapStart);

      const khataReceipt =
        khataShareRupees > 0 && targetCustomer
          ? {
              customerName: targetCustomer.display_name,
              customerPhone: targetCustomer.phone,
              breakdown: deriveReceiptBreakdown({
                previousBalance: prevBalance,
                deltaAmount: khataShareRupees,
                entryType: "CREDIT_GIVEN",
              }),
            }
          : undefined;

      const itemsSummary = resolvedBillTotals.lines.map((l) => ({
        productName: l.productName,
        quantityBaseUnits: l.quantityBaseUnits,
        baseUnitLabel: l.baseUnitLabel,
        originalUnitPrice: l.originalUnitPrice ?? l.unitPrice,
        finalUnitPrice: l.unitPrice,
        discountAmount: Number(
          ((l.discountPerUnit ?? 0) * l.quantityBaseUnits).toFixed(2),
        ),
        lineTotal: Number((l.unitPrice * l.quantityBaseUnits).toFixed(2)),
      }));

      const simulatedOffline = demoActive && isDemoSimulatedOffline(storeId);
      const browserOffline =
        typeof navigator !== "undefined" && !navigator.onLine;

      if (demoActive) {
        const snap = await ensureJudgeDemoSnapshot();
        const applied = applyDemoCounterSale(snap, {
          ...queuedPayload,
          idempotencyKey: activeKey,
        });
        await writeStoreSnapshot(applied.snapshot);

        let syncStatus: SyncQueueStatus = "Saved Offline";
        if (!simulatedOffline && !browserOffline) {
          const flushed = await flushSyncQueue(
            storeId,
            async () => ({ ok: true, statusCode: 200 }),
            activeKey,
          );
          const syncedItem = flushed.find(
            (i) => i.idempotency_key === activeKey,
          );
          syncStatus = syncedItem?.status ?? "Synced";
        }

        setBaseProducts(applied.snapshot.products);
        setBaseSales(applied.snapshot.sales);
        setBaseKhataEntries(applied.snapshot.khataEntries);
        setClearanceOffers(applied.snapshot.clearanceOffers ?? []);
        emitDemoSnapshotUpdated();
        emitSalesSummaryUpdated(storeId);

        setConfirmation({
          saleNumber: applied.sale.sale_number,
          originalSubtotal: fromPaise(resolvedBillTotals.originalSubtotalPaise),
          clearanceDiscountTotal: fromPaise(
            resolvedBillTotals.clearanceDiscountPaise,
          ),
          grandTotal: applied.sale.grand_total,
          paymentMode: applied.sale.payment_mode,
          paymentStatus: applied.sale.payment_status,
          paymentAllocations: applied.sale.payment_allocations ?? [],
          syncStatus,
          idempotentReplay: applied.idempotentReplay || enqueued.deduplicated,
          idempotencyKey: activeKey,
          itemsSummary,
          khataReceipt,
          allocations: applied.allocations,
        });
        setReceiptModalOpen(true);

        setQuantity("1");
        setCartItems([]);
        setUseClearanceOffer(false);
        setUpiMarkedReceived(false);
        setSplitSheetOpen(false);
        setMobileCartOpen(false);
        resetDraftKey();
        return;
      }

      if (browserOffline) {
        emitSalesSummaryUpdated(storeId);
        setConfirmation({
          saleNumber,
          originalSubtotal: fromPaise(resolvedBillTotals.originalSubtotalPaise),
          clearanceDiscountTotal: fromPaise(
            resolvedBillTotals.clearanceDiscountPaise,
          ),
          grandTotal: computedTotal,
          paymentMode: options.mode,
          paymentStatus:
            options.mode === "CASH"
              ? "CASH_RECEIVED"
              : options.mode === "KHATA"
                ? "KHATA_RECORDED"
                : options.mode === "SPLIT"
                  ? "MERCHANT_MARKED_RECEIVED"
                  : upiMarkedReceived
                    ? "MERCHANT_MARKED_RECEIVED"
                    : "INITIATED",
          paymentAllocations: [],
          syncStatus: "Saved Offline",
          idempotentReplay: enqueued.deduplicated,
          idempotencyKey: activeKey,
          itemsSummary,
          khataReceipt,
          allocations: allAllocPreviews,
        });
        setReceiptModalOpen(true);
        setQuantity("1");
        setCartItems([]);
        setUseClearanceOffer(false);
        setUpiMarkedReceived(false);
        setSplitSheetOpen(false);
        setMobileCartOpen(false);
        resetDraftKey();
        return;
      }

      // Online Supabase path
      interface ServerCounterSalePayload {
        sale: {
          sale_number: string;
          grand_total: number;
          payment_status: string;
          payment_mode: CounterSalePaymentMode;
          payment_allocations?: NormalizedSplitAllocation[];
        };
        allocations: SaleConfirmationDetails["allocations"];
        idempotentReplay: boolean;
      }
      let serverResponseData: ServerCounterSalePayload | null = null;

      const flushed = await flushSyncQueue(
        storeId,
        async (item) => {
          const response = await fetch(`/api/stores/${storeId}/counter-sales`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              items: resolvedBillTotals.lines.map((l) => ({
                productId: l.productId,
                quantityBaseUnits: l.quantityBaseUnits,
                clearanceOfferId: l.clearanceOfferId ?? undefined,
                batchId: l.batchId ?? undefined,
              })),
              paymentMode: options.mode,
              upiMarkedReceived:
                options.mode === "UPI" ? upiMarkedReceived : false,
              paymentAllocations: options.splitAllocations,
              customerId: effectiveCustomerId,
              discountTotal: 0,
              idempotencyKey: activeKey,
            }),
          });
          const payload = (await response.json().catch(() => null)) as {
            ok?: boolean;
            data?: ServerCounterSalePayload;
            error?: { message?: string };
          } | null;

          if (response.ok && payload?.ok && payload.data) {
            serverResponseData = payload.data;
            return {
              ok: true,
              statusCode: response.status,
              idempotentReplay: payload.data.idempotentReplay,
              existingTransaction: {
                idempotency_key: item.idempotency_key,
                payloadFingerprint: item.payloadFingerprint,
              },
            };
          }
          return {
            ok: false,
            statusCode: response.status,
            retryable: response.status >= 500 || response.status === 429,
            errorMessage: payload?.error?.message ?? "Server sync pending",
          };
        },
        activeKey,
      );

      const finalItem = flushed.find((q) => q.idempotency_key === activeKey);
      const resultData = serverResponseData as ServerCounterSalePayload | null;
      if (resultData) {
        setConfirmation({
          saleNumber: resultData.sale.sale_number,
          originalSubtotal: fromPaise(resolvedBillTotals.originalSubtotalPaise),
          clearanceDiscountTotal: fromPaise(
            resolvedBillTotals.clearanceDiscountPaise,
          ),
          grandTotal: Number(resultData.sale.grand_total),
          paymentMode: resultData.sale.payment_mode ?? options.mode,
          paymentStatus: resultData.sale.payment_status,
          paymentAllocations: resultData.sale.payment_allocations ?? [],
          syncStatus: finalItem?.status ?? "Synced",
          idempotentReplay: resultData.idempotentReplay,
          idempotencyKey: activeKey,
          itemsSummary,
          khataReceipt,
          allocations: resultData.allocations,
        });
        setReceiptModalOpen(true);
        emitSalesSummaryUpdated(storeId);
        await refreshOnlineData();
      } else {
        setConfirmation({
          saleNumber,
          originalSubtotal: fromPaise(resolvedBillTotals.originalSubtotalPaise),
          clearanceDiscountTotal: fromPaise(
            resolvedBillTotals.clearanceDiscountPaise,
          ),
          grandTotal: computedTotal,
          paymentMode: options.mode,
          paymentStatus:
            options.mode === "CASH" ? "CASH_RECEIVED" : "KHATA_RECORDED",
          paymentAllocations: [],
          syncStatus: finalItem?.status ?? "Saved Offline",
          idempotentReplay: false,
          idempotencyKey: activeKey,
          itemsSummary,
          khataReceipt,
          allocations: allAllocPreviews,
        });
        setReceiptModalOpen(true);
        emitSalesSummaryUpdated(storeId);
      }

      setQuantity("1");
      setCartItems([]);
      setUseClearanceOffer(false);
      setUpiMarkedReceived(false);
      setSplitSheetOpen(false);
      setMobileCartOpen(false);
      resetDraftKey();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Unable to queue sale. Please retry safely.",
      );
    } finally {
      inFlightKeyRef.current = null;
      setIsSubmitting(false);
    }
  }

  function cancelVoiceKhataUndo() {
    if (voiceKhataTimerRef.current) {
      clearInterval(voiceKhataTimerRef.current);
      voiceKhataTimerRef.current = null;
    }
    setVoiceKhataCountdownSec(null);
    setErrorMessage(null);
  }

  async function triggerCheckoutAction() {
    if (paymentMode === "SPLIT") {
      setSplitSheetOpen(true);
      return;
    }
    if (
      paymentMode === "KHATA" &&
      cartItems.length > 0 &&
      voiceKhataCountdownSec === null
    ) {
      // 4-second Undo toast guard before posting Khata credit mutation
      let remaining = 4;
      setVoiceKhataCountdownSec(4);
      if (voiceKhataTimerRef.current) clearInterval(voiceKhataTimerRef.current);
      voiceKhataTimerRef.current = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          if (voiceKhataTimerRef.current) {
            clearInterval(voiceKhataTimerRef.current);
            voiceKhataTimerRef.current = null;
          }
          setVoiceKhataCountdownSec(null);
          void executeCounterSaleSubmit({ mode: "KHATA" });
        } else {
          setVoiceKhataCountdownSec(remaining);
        }
      }, 1000);
      return;
    }
    await executeCounterSaleSubmit({ mode: paymentMode });
  }

  async function handleConfirmSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await triggerCheckoutAction();
  }

  function buildReceiptText(rec: SaleConfirmationDetails): string {
    const lines = [
      `*${storeName} — Bill ${rec.saleNumber}*`,
      ...rec.itemsSummary.map((item) => {
        const base = `${item.productName} × ${item.quantityBaseUnits} ${item.baseUnitLabel} = ${formatINR(item.lineTotal)}`;
        return item.discountAmount > 0
          ? `${base} (Saved ${formatINR(item.discountAmount)} Clearance)`
          : base;
      }),
      rec.clearanceDiscountTotal > 0
        ? `Original: ${formatINR(rec.originalSubtotal)} | Clearance Discount: -${formatINR(rec.clearanceDiscountTotal)}`
        : "",
      `*Grand Total: ${formatINR(rec.grandTotal)}*`,
      rec.paymentAllocations.length > 0
        ? `SplitPay: ${rec.paymentAllocations
            .map((a) => `${a.paymentMode} ${formatINR(a.amount)}`)
            .join(" + ")}`
        : `Payment: ${rec.paymentMode} (${rec.paymentStatus})`,
      rec.khataReceipt
        ? `Khata (${rec.khataReceipt.customerName}): Prev ${formatINR(rec.khataReceipt.breakdown.previousBalance)} + Credit ${formatINR(rec.khataReceipt.breakdown.deltaAmount)} = *Running Total ${formatINR(rec.khataReceipt.breakdown.runningTotal)}*`
        : "",
    ].filter(Boolean);
    return lines.join("\n");
  }

  function buildWhatsAppReceiptUrl(rec: SaleConfirmationDetails): string {
    const text = encodeURIComponent(buildReceiptText(rec));
    const digits =
      rec.khataReceipt?.customerPhone?.replace(/\D/g, "") ?? "";
    if (digits.length >= 10) {
      const normalized = digits.length === 10 ? `91${digits}` : digits;
      return `https://wa.me/${normalized}?text=${text}`;
    }
    return `https://wa.me/?text=${text}`;
  }

  const mobileCartStats = useMemo(() => {
    let totalUnits = 0;
    let totalPaise = 0;
    let origPaise = 0;
    for (const draft of cartItems) {
      const product = products.find((p) => p.id === draft.productId);
      if (!product) continue;
      let unitPrice = product.selling_price;
      if (draft.clearanceOfferId) {
        const offer = clearanceOffers.find((o) => o.id === draft.clearanceOfferId);
        const batch = product.batches.find(
          (b) => b.id === (draft.batchId ?? offer?.batch_id),
        );
        const check = validateBatchClearanceEligibility({
          product,
          batch,
          offer,
          requestedQuantityBaseUnits: draft.quantityBaseUnits,
        });
        if (check.eligible) {
          unitPrice = check.finalUnitPrice;
        }
      }
      totalUnits += draft.quantityBaseUnits;
      origPaise += toPaise(product.selling_price * draft.quantityBaseUnits);
      totalPaise += toPaise(unitPrice * draft.quantityBaseUnits);
    }
    return {
      lineCount: cartItems.length,
      totalUnits: Number(totalUnits.toFixed(3)),
      totalRupees: fromPaise(totalPaise),
      discountRupees: fromPaise(Math.max(0, origPaise - totalPaise)),
    };
  }, [cartItems, products, clearanceOffers]);

  const barcodeMatches = useMemo(() => {
    const q = barcodeLookupQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 8);
    return products
      .filter(
        (p) =>
          (p.barcode && p.barcode.toLowerCase().includes(q)) ||
          p.name.toLowerCase().includes(q) ||
          p.normalized_name.includes(q),
      )
      .slice(0, 8);
  }, [products, barcodeLookupQuery]);

  return (
    <div className="h-[calc(100dvh-3.5rem)] flex flex-col overflow-hidden overscroll-none bg-[#F2F7F5] md:h-auto md:overflow-visible md:bg-transparent">
      {/* ============================================================
          MOBILE APP-SHELL POS (390x844, single scrollable grid)
          ============================================================ */}
      <div className="flex flex-1 flex-col overflow-hidden overscroll-none md:hidden">
        {/* 1. Compact Fixed POS Header (<= 52px) */}
        <div
          data-testid="mobile-pos-header"
          className="flex h-[52px] shrink-0 items-center gap-1.5 border-b border-teal-900/[0.08] bg-white px-2.5"
        >
          <div className="relative flex min-w-0 flex-1 items-center">
            <svg
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className="pointer-events-none absolute left-3 h-4 w-4 text-[#5E7E79]"
            >
              <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
              <path d="M10.5 10.5L13.5 13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input
              type="text"
              aria-label={dict.quickSale.searchPlaceholder}
              placeholder="Search SKU or barcode..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-11 w-full rounded-full border border-teal-900/15 bg-[#F2F7F5] pl-8 pr-9 text-sm text-[#07211D] placeholder:text-[#5E7E79] focus:border-[#0A3832] focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery("")}
                className="absolute right-0 flex h-11 w-9 items-center justify-center rounded-full text-sm font-bold text-[#4A6964] hover:text-[#07211D]"
              >
                ×
              </button>
            ) : null}
          </div>

          <button
            type="button"
            aria-label="Barcode scanner lookup"
            onClick={() => setBarcodeModalOpen(true)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#C2E0D7] bg-[#E6F2EE] text-base text-[#0A3832] transition-transform duration-100 active:scale-[0.96]"
          >
            <span aria-hidden="true">📷</span>
          </button>

          <button
            type="button"
            aria-label="Bol Ke Bill Voice Checkout"
            onClick={() => setVoiceSheetOpen(true)}
            onMouseEnter={() => {
              void import("@/components/voice-checkout/voice-checkout-sheet");
            }}
            className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-[#062E28] to-[#0D4E44] px-3 text-xs font-bold text-white shadow-xs transition-transform duration-100 active:scale-[0.96]"
          >
            <span aria-hidden="true">🎙️</span>
            <span>Bol Ke Bill</span>
          </button>
        </div>

        {/* 2. Compact Category Chip Scroller (<= 40px) */}
        <div
          data-testid="mobile-pos-categories"
          className="no-scrollbar flex h-10 shrink-0 snap-x snap-mandatory items-center gap-1.5 overflow-x-auto bg-[#F2F7F5] px-2.5"
        >
          {categoryOptions.map((cat) => {
            const isActive = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={
                  isActive
                    ? "h-8 min-w-11 shrink-0 snap-start rounded-full bg-[#0A3832] px-3.5 text-xs font-semibold text-white shadow-2xs transition-transform duration-100 active:scale-[0.96]"
                    : "h-8 min-w-11 shrink-0 snap-start rounded-full bg-[#E6F2EE] px-3.5 text-xs font-semibold text-[#07211D] transition-transform duration-100 active:scale-[0.96]"
                }
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* 3. Scrollable Product Catalog Grid (sole vertical scroll region) */}
        <div
          data-testid="mobile-pos-grid-scroll"
          className="flex-1 overflow-y-auto overscroll-contain"
        >
          {errorMessage ? (
            <div className="px-2.5 pt-2">
              <Alert variant="danger">{errorMessage}</Alert>
            </div>
          ) : null}

          {voiceKhataCountdownSec !== null ? (
            <div
              role="status"
              className="mx-2.5 mt-2 flex items-center justify-between gap-2 rounded-2xl border border-[#C2E0D7] bg-[#E6F2EE] p-3 text-xs"
            >
              <span className="font-semibold text-[#07211D]">
                Khata Bill ({formatINR(computedTotal)}) in {voiceKhataCountdownSec}s
              </span>
              <div className="flex gap-1.5">
                <Button type="button" size="sm" variant="danger" onClick={cancelVoiceKhataUndo}>
                  Undo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    cancelVoiceKhataUndo();
                    void executeCounterSaleSubmit({ mode: "KHATA" });
                  }}
                >
                  Confirm
                </Button>
              </div>
            </div>
          ) : null}

          {products.length === 0 ? (
            <div className="p-3">
              <Alert variant="info" title={dict.quickSale.noProductsPrompt}>
                <Link
                  href={demoActive ? "/inventory?demo=1" : "/inventory"}
                  className="font-semibold text-[#0A3832] underline"
                >
                  {dict.nav.inventory} →
                </Link>
              </Alert>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 p-2.5 pb-40">
              {visibleProducts.map((product) => {
                const outOfStock = product.quantityAvailableBaseUnits <= 0;
                const activeOffer = activeOfferByProductId.get(product.id);
                const unitPrice = activeOffer
                  ? activeOffer.clearance_unit_price
                  : product.selling_price;
                const inCartQty = cartQtyByProductId.get(product.id) ?? 0;

                return (
                  <div
                    key={product.id}
                    className={[
                      "flex flex-col justify-between gap-2 rounded-2xl border bg-white p-2.5 shadow-[0_2px_10px_rgba(10,56,50,0.04)]",
                      outOfStock
                        ? "border-teal-900/5 opacity-50"
                        : inCartQty > 0
                          ? "border-[#0A3832] ring-1 ring-[#0A3832]/30"
                          : "border-teal-900/[0.06]",
                    ].join(" ")}
                  >
                    <div className="flex items-start gap-2">
                      <ProductImageTile
                        size="pos"
                        name={product.name}
                        imageUrl={resolveProductImageUrl(product)}
                        categoryEmoji={getProductCategoryEmoji(product.categoryName)}
                      />
                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-1 text-xs font-bold text-[#07211D]">
                          {product.name}
                        </h3>
                        <p className="truncate text-[11px] font-medium text-[#4A6964]">
                          {product.base_unit_label} ·{" "}
                          {formatBaseQuantity(
                            product.quantityAvailableBaseUnits,
                            product.base_unit_label,
                          )}
                        </p>
                        {activeOffer ? (
                          <span className="mt-0.5 inline-block rounded-full bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-bold text-[#0A3832]">
                            -{activeOffer.discount_percent}%
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      <span className="tabular-inr text-sm font-extrabold text-[#0A3832]">
                        {formatINR(unitPrice)}
                      </span>

                      {inCartQty > 0 ? (
                        <div className="inline-flex h-11 items-center rounded-full border border-[#C2E0D7] bg-[#E6F2EE] p-0.5">
                          <button
                            type="button"
                            aria-label={`Decrease ${product.name} quantity`}
                            onClick={() => updateCartProductQuantity(product.id, -1)}
                            className="flex h-10 w-8 items-center justify-center rounded-full text-base font-bold text-[#0A3832] active:scale-[0.94]"
                          >
                            −
                          </button>
                          <span className="tabular-inr min-w-5 text-center text-xs font-extrabold text-[#07211D]">
                            {inCartQty}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${product.name} quantity`}
                            onClick={() => quickAddProductToCart(product)}
                            className="flex h-10 w-8 items-center justify-center rounded-full text-base font-bold text-[#0A3832] active:scale-[0.94]"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={outOfStock}
                          aria-label={`Add ${product.name} to bill`}
                          onClick={() => quickAddProductToCart(product)}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0A3832] text-lg font-bold text-white shadow-2xs transition-transform duration-100 active:scale-[0.96] disabled:opacity-40"
                        >
                          +
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredProducts.length > skuVisibleLimit ? (
                <div className="col-span-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full min-h-11"
                    onClick={() => setSkuVisibleLimit((prev) => prev + 12)}
                  >
                    Show more SKUs ({filteredProducts.length - skuVisibleLimit} left)
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* 4. Floating Deep Teal Cart Pill (docked cleanly at bottom-20 above global dock) */}
        <div
          data-testid="mobile-pos-cart-pill"
          className="fixed right-3 bottom-20 left-3 z-30 md:hidden"
        >
          <div className="flex items-center justify-between gap-2 rounded-full border border-white/10 bg-gradient-to-r from-[#062E28] via-[#0A3832] to-[#0D4E44] p-1.5 pl-4 text-white shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="min-h-11 min-w-0 flex-1 text-left transition-transform duration-100 active:scale-[0.98]"
            >
              <span className="tabular-inr block truncate text-sm font-bold text-white">
                {mobileCartStats.lineCount} Items • {formatINR(mobileCartStats.totalRupees)}
              </span>
              <span className="block truncate text-[11px] text-[#CDE4DD]">
                {mobileCartStats.lineCount > 0
                  ? `Tap to review bill · ${paymentMode}`
                  : "Tap + to add items or open bill"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-[#E6F2EE] px-4 py-2 text-xs font-extrabold text-[#0A3832] shadow-sm transition-transform duration-100 active:scale-[0.96]"
            >
              Charge / Pay →
            </button>
          </div>
        </div>
      </div>

      {/* ============================================================
          DESKTOP / TABLET POS (md:block)
          ============================================================ */}
      <div className="hidden md:block space-y-6 pb-24">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-foreground">
              {dict.quickSale.title}
            </h1>
            <p className="text-sm text-ink-secondary">{dict.quickSale.subtitle}</p>
          </div>

          {demoActive ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={load850SplitPayDemoPreset}
            >
              Load ₹850 SplitPay Demo (Ramesh Patil)
            </Button>
          ) : null}
        </div>

        {products.length === 0 ? (
          <Alert variant="info" title={dict.quickSale.noProductsPrompt}>
            <Link
              href={demoActive ? "/inventory?demo=1" : "/inventory"}
              className="font-semibold text-saffron-hover underline"
            >
              {dict.nav.inventory} →
            </Link>
          </Alert>
        ) : null}

      {/* Frequently Sold 1-Tap Grid */}
      {recentProducts.length > 0 ? (
        <section aria-label={dict.mobileUx.frequentlySoldTitle} className="animate-enter-1 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-[family-name:var(--font-display)] text-base sm:text-lg font-bold text-[#07211D] dark:text-foreground">
              {dict.mobileUx.frequentlySoldTitle}
            </h2>
            <span className="rounded-full border border-[#C2E0D7] bg-[#E6F2EE] px-3 py-0.5 text-xs font-semibold text-[#0A3832]">
              1-tap add
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {recentProducts.map((product) => {
              const activeOffer = activeOfferByProductId.get(product.id);
              const unitPrice = activeOffer
                ? activeOffer.clearance_unit_price
                : product.selling_price;
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => quickAddProductToCart(product)}
                  className="min-h-24 flex flex-col items-center justify-between gap-1 rounded-2xl border border-teal-900/[0.06] bg-surface p-2.5 text-center shadow-[0_4px_20px_rgba(10,56,50,0.04)] transition-all duration-100 ease-out hover:border-[#0A3832] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832] active:scale-[0.96] dark:border-white/10"
                >
                  <ProductImageTile
                    size="pos"
                    name={product.name}
                    imageUrl={resolveProductImageUrl(product)}
                    categoryEmoji={getProductCategoryEmoji(product.categoryName)}
                  />
                  <span className="line-clamp-2 text-xs font-semibold leading-snug text-[#07211D] dark:text-foreground">
                    {product.name}
                  </span>
                  <span className="tabular-inr text-sm sm:text-base font-extrabold text-[#0A3832] dark:text-foreground">
                    {formatINR(unitPrice)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

      {voiceKhataCountdownSec !== null ? (
        <div
          role="status"
          className="border-2 border-saffron bg-saffron-soft/45 p-3.5 text-sm flex flex-wrap items-center justify-between gap-2"
        >
          <div className="space-y-0.5">
            <p className="font-semibold text-foreground">
              Staging Khata Bill ({formatINR(computedTotal)}) — Auto-confirming in{" "}
              {voiceKhataCountdownSec}s
            </p>
            <p className="text-xs text-ink-secondary">
              Tap Undo to cancel before writing to customer Khata ledger.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="danger"
              onClick={cancelVoiceKhataUndo}
            >
              Undo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                cancelVoiceKhataUndo();
                void executeCounterSaleSubmit({ mode: "KHATA" });
              }}
            >
              Confirm Now
            </Button>
          </div>
        </div>
      ) : null}

      {confirmation ? (
        <Alert
          variant="success"
          title={`Sale recorded: ${confirmation.saleNumber}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">
              Total:{" "}
              <span className="tabular-inr font-bold">
                {formatINR(confirmation.grandTotal)}
              </span>{" "}
              · Mode: <code>{confirmation.paymentMode}</code> · Status:{" "}
              <code>{confirmation.paymentStatus}</code>
            </p>
            <Badge
              variant={
                confirmation.syncStatus === "Synced" ? "forest" : "amber"
              }
            >
              {confirmation.syncStatus}
            </Badge>
          </div>

          {confirmation.clearanceDiscountTotal > 0 ? (
            <p className="mt-1 text-xs tabular-inr text-forest font-semibold">
              Expiry Rescue Savings: Original{" "}
              {formatINR(confirmation.originalSubtotal)} → Discount -
              {formatINR(confirmation.clearanceDiscountTotal)} → Final{" "}
              {formatINR(confirmation.grandTotal)}
            </p>
          ) : null}

          {confirmation.paymentAllocations.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2 text-xs tabular-inr">
              {confirmation.paymentAllocations.map((alloc) => (
                <Badge key={alloc.paymentMode} variant="neutral">
                  {alloc.paymentMode}: {formatINR(alloc.amount)} (
                  {alloc.paymentStatus})
                </Badge>
              ))}
            </div>
          ) : null}

          {confirmation.khataReceipt ? (
            <div className="mt-2 border border-border-warm bg-surface p-2.5 text-xs space-y-1">
              <p className="font-semibold text-foreground">
                Khata Receipt — {confirmation.khataReceipt.customerName}
              </p>
              <div className="flex flex-wrap gap-4 tabular-inr">
                <span>
                  Previous:{" "}
                  {formatINR(
                    confirmation.khataReceipt.breakdown.previousBalance,
                  )}
                </span>
                <span>
                  + Credit Posted:{" "}
                  {formatINR(confirmation.khataReceipt.breakdown.deltaAmount)}
                </span>
                <span className="font-bold text-saffron-ink">
                  Running Total:{" "}
                  {formatINR(confirmation.khataReceipt.breakdown.runningTotal)}
                </span>
              </div>
            </div>
          ) : null}

          {confirmation.allocations.length > 0 ? (
            <ul className="mt-1.5 list-disc pl-5 text-xs">
              {confirmation.allocations.map((step, i) => (
                <li key={`${step.batchId}-${i}`}>
                  FEFO deducted {step.quantityDeductedBaseUnits} from{" "}
                  <strong>{step.batchKind}</strong>
                  {step.expiryDate ? ` (exp ${step.expiryDate})` : " (no expiry)"}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-2.5 flex flex-wrap gap-2">
            <a
              href={buildWhatsAppReceiptUrl(confirmation)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-8 items-center justify-center bg-forest px-3 py-1 text-xs font-semibold text-white hover:bg-forest-hover"
            >
              Share Receipt on WhatsApp →
            </a>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                await navigator.clipboard?.writeText(
                  buildReceiptText(confirmation),
                );
                setCopiedReceipt(true);
                setTimeout(() => setCopiedReceipt(false), 2000);
              }}
            >
              {copiedReceipt ? "Copied!" : "Copy Breakdown"}
            </Button>
          </div>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <CardTitle>{dict.quickSale.selectProductLabel}</CardTitle>
              <span className="tabular-inr text-xs font-medium text-ink-muted">
                {filteredProducts.length} item(s)
              </span>
            </div>
            <CardDescription>{dict.languageRuleNote}</CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <Input
              aria-label={dict.quickSale.searchPlaceholder}
              placeholder={dict.quickSale.searchPlaceholder}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />

            {/* Horizontal Category Pill Carousel */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-foreground">Categories</span>
                {selectedCategory !== "All" ? (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory("All")}
                    className="font-semibold text-forest hover:underline"
                  >
                    See all
                  </button>
                ) : (
                  <span className="text-ink-muted">
                    {categoryOptions.length - 1} groups
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {categoryOptions.map((cat) => {
                  const isActive = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={
                        isActive
                          ? "min-h-11 shrink-0 rounded-full bg-[#0A3832] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-transform active:scale-[0.96]"
                          : "min-h-11 shrink-0 rounded-full border border-teal-900/15 bg-white px-4 py-2 text-xs font-medium text-[#4A6964] transition-transform hover:bg-[#EDF7F4] active:scale-[0.96] dark:border-white/15 dark:bg-surface dark:text-ink-secondary"
                      }
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Modern 2-Column E-Commerce Product Card Grid */}
            <div className="grid max-h-[34rem] grid-cols-2 gap-3 overflow-y-auto pr-1">
              {visibleProducts.map((product) => {
                const isSelected = product.id === selectedProductId;
                const outOfStock = product.quantityAvailableBaseUnits <= 0;
                const activeOffer = activeOfferByProductId.get(product.id);
                const hasNearExpiry = product.batches.some(
                  (b) =>
                    b.status === "ACTIVE" &&
                    b.quantity_on_hand > 0 &&
                    b.expiry_date !== null &&
                    (new Date(`${b.expiry_date}T00:00:00Z`).getTime() -
                      Date.now()) /
                      86_400_000 <=
                      7,
                );
                const unitPrice = activeOffer
                  ? activeOffer.clearance_unit_price
                  : product.selling_price;

                return (
                  <div
                    key={product.id}
                    className={[
                      "flex flex-col justify-between rounded-2xl border bg-surface p-3 text-left shadow-[0_4px_20px_rgba(10,56,50,0.04)] transition-all duration-150",
                      outOfStock
                        ? "border-teal-900/5 opacity-50"
                        : isSelected
                          ? "border-[#0A3832] ring-2 ring-[#0A3832]/25"
                          : "border-teal-900/[0.06] hover:border-teal-900/20 dark:border-white/10",
                    ].join(" ")}
                  >
                    <div className="flex items-start gap-3">
                      <ProductImageTile
                        size="desktop"
                        name={product.name}
                        imageUrl={resolveProductImageUrl(product)}
                        categoryEmoji={getProductCategoryEmoji(product.categoryName)}
                      />
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => {
                          setSelectedProductId(product.id);
                          setUseClearanceOffer(Boolean(activeOffer));
                          setSelectedBatchId(activeOffer?.batch_id ?? null);
                          setErrorMessage(null);
                          resetDraftKey();
                        }}
                        className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832] disabled:cursor-not-allowed"
                      >
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs font-medium text-[#5E7E79]">
                            {product.categoryName ?? product.base_unit_label} ·{" "}
                            <span className="font-semibold text-[#0A3832]">
                              {formatBaseQuantity(
                                product.quantityAvailableBaseUnits,
                                product.base_unit_label,
                              )}
                            </span>
                          </p>
                          {activeOffer ? (
                            <Badge variant="forest" className="px-2 py-0 text-[10px]">
                              -{activeOffer.discount_percent}%
                            </Badge>
                          ) : hasNearExpiry ? (
                            <Badge variant="amber" className="px-2 py-0 text-[10px]">
                              FEFO
                            </Badge>
                          ) : null}
                        </div>
                        <h3 className="mt-0.5 line-clamp-2 text-sm sm:text-base font-bold leading-snug text-[#07211D] dark:text-foreground">
                          {product.name}
                        </h3>
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <div className="tabular-inr">
                        {activeOffer ? (
                          <span className="block text-[11px] line-through text-ink-muted">
                            {formatINR(product.selling_price)}
                          </span>
                        ) : null}
                        <span className="text-base sm:text-lg font-extrabold text-[#07211D] dark:text-foreground">
                          {formatINR(unitPrice)}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={outOfStock}
                        aria-label={`Add ${product.name} to bill`}
                        onClick={() => quickAddProductToCart(product)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0A3832] text-xl font-bold text-white shadow-xs transition-all duration-100 ease-out hover:bg-[#062E28] active:scale-[0.96] disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredProducts.length > skuVisibleLimit ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full"
                onClick={() => setSkuVisibleLimit((prev) => prev + 12)}
              >
                Show more SKUs ({filteredProducts.length - skuVisibleLimit}{" "}
                remaining)
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5 border-border-strong">
          <form onSubmit={handleConfirmSale}>
            <CardHeader>
              <CardTitle>
                {cartItems.length > 0
                  ? `Counter Bill (${cartItems.length} items)`
                  : selectedProduct
                    ? selectedProduct.name
                    : dict.quickSale.title}
              </CardTitle>
              <CardDescription className="tabular-inr">
                {selectedProduct
                  ? `${formatINR(selectedProduct.selling_price)} / ${selectedProduct.base_unit_label} · ${formatBaseQuantity(
                      selectedProduct.quantityAvailableBaseUnits,
                      selectedProduct.base_unit_label,
                    )} available`
                  : dict.quickSale.noProductsPrompt}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Optional Clearance Batch Offer Toggle */}
              {selectedProductOffer ? (
                <div className="border border-forest/40 bg-forest-soft/30 p-3 text-xs space-y-1.5">
                  <label className="flex items-start gap-2 cursor-pointer font-semibold text-foreground">
                    <input
                      type="checkbox"
                      checked={useClearanceOffer}
                      onChange={(e) => {
                        setUseClearanceOffer(e.target.checked);
                        setSelectedBatchId(
                          e.target.checked
                            ? selectedProductOffer.batch.id
                            : null,
                        );
                        resetDraftKey();
                      }}
                      className="mt-0.5 h-4 w-4 accent-forest"
                    />
                    <span>
                      Apply Expiry Rescue Batch ({selectedProductOffer.batch.batch_code ?? "Near-expiry"}):{" "}
                      {selectedProductOffer.offer.discount_percent}% OFF →{" "}
                      {formatINR(
                        selectedProductOffer.offer.clearance_unit_price,
                      )}
                    </span>
                  </label>
                  <p className="text-[11px] text-ink-secondary pl-6">
                    Valid on batch expiring {selectedProductOffer.batch.expiry_date} (
                    {formatBaseQuantity(
                      selectedProductOffer.batch.quantity_on_hand,
                      selectedProduct?.base_unit_label ?? "unit",
                    )}{" "}
                    left).
                  </p>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="qs-quantity">
                  {dict.quickSale.quantityLabel}
                  {selectedProduct ? ` (${selectedProduct.base_unit_label})` : ""}
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="qs-quantity"
                    type="number"
                    step="0.001"
                    min="0.001"
                    className="tabular-inr font-semibold"
                    value={quantity}
                    onChange={(event) => {
                      setQuantity(event.target.value);
                      resetDraftKey();
                    }}
                    required
                  />
                  {[1, 2, 5].map((step) => (
                    <Button
                      key={step}
                      type="button"
                      variant="outline"
                      size="md"
                      className="tabular-inr shrink-0"
                      onClick={() => {
                        setQuantity(String(step));
                        resetDraftKey();
                      }}
                    >
                      {step}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    className="shrink-0"
                    disabled={!selectedProduct || !isValidQty}
                    onClick={addSelectedToCart}
                  >
                    + Bill
                  </Button>
                </div>
              </div>

              {/* Multi-item Cart Preview when >0 items added */}
              {cartItems.length > 0 ? (
                <div className="border border-border-warm bg-sandstone/35 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">
                      Bill Items ({resolvedBillTotals.lines.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setCartItems([])}
                      className="text-[11px] font-semibold text-danger-ink hover:underline"
                    >
                      Clear Cart
                    </button>
                  </div>
                  <div className="divide-y divide-border-warm/60">
                    {resolvedBillTotals.lines.map((line, i) => (
                      <div
                        key={`${line.productId}-${i}`}
                        className="flex items-center justify-between py-1.5 tabular-inr"
                      >
                        <span className="truncate pr-2 text-foreground">
                          {line.productName} × {line.quantityBaseUnits}
                        </span>
                        <span className="font-semibold text-foreground shrink-0">
                          {formatINR(line.unitPrice * line.quantityBaseUnits)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="space-y-2.5">
                <Label className="text-base font-bold">
                  {dict.quickSale.paymentModeLabel}
                </Label>
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setPaymentMode("CASH");
                      if (resolvedBillTotals.lines.length > 0 && !isSubmitting) {
                        void executeCounterSaleSubmit({ mode: "CASH" });
                      }
                    }}
                    className={[
                      "min-h-16 w-full rounded-2xl border-2 p-4 text-left transition-all flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fresh",
                      paymentMode === "CASH"
                        ? "border-[#88C62A] bg-[#EDF7D9]/70"
                        : "border-black/[0.06] bg-surface hover:border-[#88C62A] hover:bg-[#EDF7D9]/35",
                    ].join(" ")}
                  >
                    <span aria-hidden="true" className="text-3xl leading-none">
                      💵
                    </span>
                    <span className="flex-1">
                      <span className="block text-xl font-bold text-foreground">
                        {dict.quickSale.cashLabel}
                      </span>
                      <span className="devanagari-plus2 block text-sm text-ink-secondary">
                        {dict.mobileUx.cashSub}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMode("UPI")}
                    className={[
                      "min-h-16 w-full rounded-2xl border-2 p-4 text-left transition-all flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron",
                      paymentMode === "UPI"
                        ? "border-saffron bg-saffron-soft/55"
                        : "border-black/[0.06] bg-surface hover:border-saffron hover:bg-saffron-soft/30",
                    ].join(" ")}
                  >
                    <span aria-hidden="true" className="text-3xl leading-none">
                      📱
                    </span>
                    <span className="flex-1">
                      <span className="block text-xl font-bold text-foreground">
                        {dict.quickSale.upiLabel}
                      </span>
                      <span className="block text-sm text-ink-secondary">
                        {dict.mobileUx.upiSub}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMode("KHATA")}
                    className={[
                      "min-h-16 w-full rounded-2xl border-2 p-4 text-left transition-all flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-status",
                      paymentMode === "KHATA"
                        ? "border-amber-status bg-[#FEF3C7]/75"
                        : "border-black/[0.06] bg-surface hover:border-amber-status hover:bg-[#FEF3C7]/35",
                    ].join(" ")}
                  >
                    <span aria-hidden="true" className="text-3xl leading-none">
                      📖
                    </span>
                    <span className="flex-1">
                      <span className="block text-xl font-bold text-foreground">
                        {dict.mobileUx.khataTitle}
                      </span>
                      <span className="devanagari-plus2 block text-sm text-ink-secondary">
                        {dict.mobileUx.khataSub}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMode("SPLIT");
                      setSplitPresetAmounts({});
                      if (resolvedBillTotals.lines.length > 0) {
                        setSplitSheetOpen(true);
                      }
                    }}
                    className={[
                      "min-h-16 w-full rounded-2xl border-2 p-4 text-left transition-all flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900",
                      paymentMode === "SPLIT"
                        ? "border-zinc-900 bg-sandstone/85"
                        : "border-black/[0.06] bg-surface hover:border-zinc-400 hover:bg-sandstone/40",
                    ].join(" ")}
                  >
                    <span aria-hidden="true" className="text-3xl leading-none">
                      🔀
                    </span>
                    <span className="flex-1">
                      <span className="block text-xl font-bold text-foreground">
                        {dict.mobileUx.splitTitle}
                      </span>
                      <span className="block text-sm text-ink-secondary">
                        {dict.mobileUx.splitSub}
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              {paymentMode === "KHATA" ? (
                <div className="rounded-none border border-border-warm bg-sandstone/40 p-3 space-y-2">
                  <Label htmlFor="qs-khata-customer">
                    Same-store Customer (Required for Khata)
                  </Label>
                  {customers.length === 0 ? (
                    <p className="text-xs text-amber-status">
                      No customers found.{" "}
                      <Link
                        href={demoActive ? "/khata?demo=1" : "/khata"}
                        className="underline font-semibold"
                      >
                        Add a customer in Khata →
                      </Link>
                    </p>
                  ) : (
                    <>
                      <select
                        id="qs-khata-customer"
                        value={selectedCustomerId}
                        onChange={(event) => {
                          setSelectedCustomerId(event.target.value);
                          resetDraftKey();
                        }}
                        className="min-h-11 w-full rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                        required
                      >
                        <option value="">Select customer...</option>
                        {customers.map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.display_name}
                            {customer.phone ? ` (${customer.phone})` : ""}
                          </option>
                        ))}
                      </select>
                      {selectedCustomer ? (
                        <p className="tabular-inr text-xs text-ink-secondary">
                          Current balance due:{" "}
                          <strong>
                            {formatINR(
                              customerBalancesMap.get(selectedCustomer.id) ?? 0,
                            )}
                          </strong>{" "}
                          → After bill:{" "}
                          <strong className="text-saffron-ink">
                            {formatINR(
                              (customerBalancesMap.get(selectedCustomer.id) ??
                                0) + computedTotal,
                            )}
                          </strong>
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}

              {paymentMode === "UPI" ? (
                <div className="rounded-none border border-border-warm bg-sandstone/40 p-3 space-y-2.5">
                  {upiDeepLink ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <WorkspaceErrorBoundary fallbackTitle="UPI QR unavailable">
                        <LazyUpiIntentQr
                          upiUri={upiDeepLink}
                          label={`UPI QR ${formatINR(computedTotal)}`}
                        />
                      </WorkspaceErrorBoundary>
                      <a
                        href={upiDeepLink}
                        className="inline-flex min-h-11 items-center justify-center border border-saffron bg-saffron-soft px-3 py-2 text-sm font-semibold text-saffron-ink hover:bg-saffron hover:text-white transition-colors"
                      >
                        Open UPI App Intent (INITIATED) →
                      </a>
                    </div>
                  ) : null}
                  <label className="flex items-start gap-2.5 text-sm font-medium text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={upiMarkedReceived}
                      onChange={(event) =>
                        setUpiMarkedReceived(event.target.checked)
                      }
                      className="mt-0.5 h-5 w-5 accent-forest"
                    />
                    <span>{dict.quickSale.upiMarkedReceivedLabel}</span>
                  </label>
                  <p className="text-xs text-ink-secondary">
                    {dict.quickSale.upiHonestyNote}
                  </p>
                </div>
              ) : null}

              <div className="flex items-baseline justify-between rounded-none border border-border-strong bg-sandstone/45 px-4 py-3.5">
                <div>
                  <span className="block text-sm font-semibold text-ink-secondary">
                    {dict.quickSale.totalLabel}
                  </span>
                  {resolvedBillTotals.clearanceDiscountPaise > 0 ? (
                    <span className="tabular-inr text-xs font-semibold text-forest">
                      Includes -
                      {formatINR(
                        fromPaise(resolvedBillTotals.clearanceDiscountPaise),
                      )}{" "}
                      clearance discount
                    </span>
                  ) : null}
                </div>
                <span className="tabular-inr font-[family-name:var(--font-display)] text-3xl font-bold text-foreground">
                  {formatINR(computedTotal)}
                </span>
              </div>
            </CardContent>
          </form>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{dict.quickSale.recentSalesTitle}</CardTitle>
            <span className="tabular-inr text-xs font-medium text-ink-muted">
              {sales.length} recent
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {sales.length === 0 ? (
            <p className="px-5 py-4 text-sm text-ink-muted">
              {dict.quickSale.emptySales}
            </p>
          ) : (
            <div className="divide-y divide-border-warm/70">
              {visibleSales.map((sale) => (
                <div
                  key={sale.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm transition-colors hover:bg-sandstone/20"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {sale.sale_number}
                      </span>
                      <Badge variant="saffron">{sale.payment_mode}</Badge>
                      <Badge variant="neutral">{sale.payment_status}</Badge>
                      {(sale.clearance_discount_total ?? 0) > 0 ? (
                        <Badge variant="forest">Clearance</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-ink-secondary">
                      {sale.items
                        .map(
                          (item) =>
                            `${item.product_name_snapshot} × ${formatBaseQuantity(
                              item.quantity_base_units,
                              item.base_unit_label_snapshot,
                            )}`,
                        )
                        .join(", ")}
                    </p>
                    {sale.payment_allocations &&
                    sale.payment_allocations.length > 0 ? (
                      <p className="tabular-inr text-[11px] text-ink-muted">
                        {sale.payment_allocations
                          .map((a) => `${a.paymentMode} ${formatINR(a.amount)}`)
                          .join(" + ")}
                      </p>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <span className="tabular-inr font-[family-name:var(--font-display)] text-base font-bold text-foreground">
                      {formatINR(sale.grand_total)}
                    </span>
                    <p className="tabular-inr text-[11px] text-ink-muted">
                      {new Date(sale.created_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </p>
                  </div>
                </div>
              ))}
              {sales.length > salesVisibleLimit ? (
                <div className="p-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={() => setSalesVisibleLimit((prev) => prev + 10)}
                  >
                    Show more sales ({sales.length - salesVisibleLimit}{" "}
                    remaining)
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      {splitSheetOpen ? (
        <SplitPaymentSheet
          key={`${resolvedBillTotals.grandTotalPaise}-${splitPresetAmounts.cashPaise ?? "d"}-${splitPresetAmounts.upiPaise ?? "d"}-${splitPresetAmounts.khataPaise ?? "d"}`}
          open={splitSheetOpen}
          onClose={() => setSplitSheetOpen(false)}
          language={language}
          grandTotalPaise={resolvedBillTotals.grandTotalPaise}
          customers={customers}
          selectedCustomerId={selectedCustomerId}
          onSelectCustomerId={setSelectedCustomerId}
          customerBalancesMap={customerBalancesMap}
          upiVpa={upiVpa}
          storeName={storeName}
          initialCashPaise={splitPresetAmounts.cashPaise}
          initialUpiPaise={splitPresetAmounts.upiPaise}
          initialKhataPaise={splitPresetAmounts.khataPaise}
          isSubmitting={isSubmitting}
          onConfirmSplit={async ({ allocations, customerId }) => {
            await executeCounterSaleSubmit({
              mode: "SPLIT",
              splitAllocations: allocations,
              customerIdOverride: customerId,
            });
          }}
        />
      ) : null}

      </div>
      {/* End Desktop Container */}

      {/* Desktop Sticky Cart & Voice Pill (md: only) */}
      <button
        type="button"
        aria-label="Desktop Bol Ke Bill Voice Checkout"
        onClick={() => setVoiceSheetOpen(true)}
        onMouseEnter={() => {
          void import("@/components/voice-checkout/voice-checkout-sheet");
        }}
        className="hidden md:inline-flex fixed bottom-24 right-6 z-30 min-h-11 items-center gap-2 rounded-full bg-[#0A3832] px-4 py-2 text-sm font-bold text-white shadow-xl transition-transform duration-100 ease-out hover:scale-105 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6F2EE]"
      >
        <span aria-hidden="true">🎙️</span>
        <span>Bol Ke Bill</span>
      </button>

      <div
        data-testid="sticky-checkout-footer"
        className="hidden md:block sticky bottom-4 z-30 mx-auto max-w-lg"
      >
        <div className="flex items-center justify-between gap-3 rounded-full border border-white/10 bg-[#0A2E28] p-2.5 pl-5 text-white shadow-2xl">
          <div className="min-w-0">
            <span className="block text-[11px] font-medium text-[#8FB8B0]">
              {resolvedBillTotals.lines.length} item(s) · {paymentMode}
            </span>
            <span className="tabular-inr block truncate text-base sm:text-lg font-extrabold text-white">
              {formatINR(computedTotal)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void triggerCheckoutAction()}
            disabled={
              isSubmitting ||
              resolvedBillTotals.lines.length === 0 ||
              (paymentMode === "KHATA" && !selectedCustomerId)
            }
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#E6F2EE] px-5 py-2.5 text-sm font-bold text-[#0A3832] shadow-md transition-all duration-100 ease-out hover:bg-white active:scale-[0.96] disabled:bg-white/15 disabled:text-white/40"
          >
            <span>
              {isSubmitting
                ? dict.quickSale.confirmingCta
                : paymentMode === "SPLIT"
                  ? "SplitPay →"
                  : "Proceed to Pay →"}
            </span>
          </button>
        </div>
      </div>

      {/* 5. Mobile Slide-Up Cart & Checkout Drawer */}
      {mobileCartOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Mobile Bill & Checkout Drawer"
              className="fixed inset-0 z-50 flex items-end justify-center bg-[#062E28]/60 backdrop-blur-xs md:hidden"
              onClick={() => setMobileCartOpen(false)}
            >
              <div
                className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-enter-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2 border-b border-teal-900/[0.08] px-5 py-3.5">
                  <div>
                    <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#07211D]">
                      Current Bill ({cartItems.length})
                    </h2>
                    <p className="text-xs text-[#4A6964]">
                      Review items, adjust quantities, or split payment
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {cartItems.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setCartItems([])}
                        className="min-h-11 rounded-full px-3 text-xs font-bold text-danger-ink hover:bg-danger-soft"
                      >
                        Clear
                      </button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setMobileCartOpen(false)}
                    >
                      Close
                    </Button>
                  </div>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                  {demoActive && cartItems.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileCartOpen(false);
                        load850SplitPayDemoPreset();
                      }}
                      className="min-h-11 w-full rounded-2xl border border-[#C2E0D7] bg-[#E6F2EE] px-4 py-2.5 text-xs font-bold text-[#0A3832] active:scale-[0.98]"
                    >
                      Load ₹850 SplitPay Demo (Ramesh Patil) →
                    </button>
                  ) : null}

                  {cartItems.length === 0 ? (
                    <div className="rounded-2xl bg-[#F2F7F5] p-4 text-center text-xs text-[#4A6964]">
                      Cart is empty. Tap <strong>+</strong> on any product or speak via{" "}
                      <strong>Bol Ke Bill</strong>.
                    </div>
                  ) : (
                    <div className="divide-y divide-teal-900/[0.06] rounded-2xl border border-teal-900/[0.08] bg-[#F2F7F5]/60">
                      {cartItems.map((draft) => {
                        const product = products.find((p) => p.id === draft.productId);
                        if (!product) return null;
                        const activeOffer = activeOfferByProductId.get(product.id);
                        const eligibleOffer =
                          activeOffer &&
                          product.batches.some(
                            (b) =>
                              b.id === activeOffer.batch_id &&
                              b.status === "ACTIVE" &&
                              b.quantity_on_hand > 0,
                          )
                            ? activeOffer
                            : null;
                        const usingOffer = Boolean(draft.clearanceOfferId && eligibleOffer);
                        const unitPrice = usingOffer
                          ? eligibleOffer!.clearance_unit_price
                          : product.selling_price;

                        return (
                          <div
                            key={`${draft.productId}-${draft.clearanceOfferId ?? "std"}`}
                            className="space-y-2 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <ProductImageTile
                                size="drawer"
                                name={product.name}
                                imageUrl={resolveProductImageUrl(product)}
                                categoryEmoji={getProductCategoryEmoji(product.categoryName)}
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-bold text-[#07211D]">
                                  {product.name}
                                </p>
                                <p className="tabular-inr text-xs text-[#4A6964]">
                                  {formatINR(unitPrice)} / {product.base_unit_label}
                                </p>
                              </div>
                              <div className="inline-flex h-11 items-center rounded-full border border-[#C2E0D7] bg-white p-0.5">
                                <button
                                  type="button"
                                  aria-label={`Drawer decrease ${product.name}`}
                                  onClick={() => updateCartProductQuantity(product.id, -1)}
                                  className="flex h-10 w-8 items-center justify-center rounded-full text-base font-bold text-[#0A3832]"
                                >
                                  −
                                </button>
                                <span className="tabular-inr min-w-6 text-center text-xs font-extrabold text-[#07211D]">
                                  {draft.quantityBaseUnits}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Drawer increase ${product.name}`}
                                  onClick={() => quickAddProductToCart(product)}
                                  className="flex h-10 w-8 items-center justify-center rounded-full text-base font-bold text-[#0A3832]"
                                >
                                  +
                                </button>
                              </div>
                              <span className="tabular-inr min-w-16 text-right text-sm font-extrabold text-[#0A3832]">
                                {formatINR(unitPrice * draft.quantityBaseUnits)}
                              </span>
                            </div>
                            {eligibleOffer ? (
                              <label className="flex items-center gap-2 text-[11px] font-semibold text-[#0A3832]">
                                <input
                                  type="checkbox"
                                  checked={usingOffer}
                                  onChange={() => toggleLineClearanceOffer(product.id)}
                                  className="h-4 w-4 accent-[#0A3832]"
                                />
                                <span>
                                  Expiry Rescue -{eligibleOffer.discount_percent}% (
                                  {formatINR(eligibleOffer.clearance_unit_price)})
                                </span>
                              </label>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Payment Mode Picker */}
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-[#4A6964]">
                      Payment Mode
                    </Label>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: "CASH", label: "💵 Cash", sub: "Instant" },
                          { id: "UPI", label: "📱 UPI", sub: "QR / Intent" },
                          { id: "KHATA", label: "📖 Khata", sub: "Udhaar" },
                          { id: "SPLIT", label: "🔀 SplitPay", sub: "Mix" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setPaymentMode(opt.id);
                            if (opt.id === "SPLIT" && cartItems.length > 0) {
                              setMobileCartOpen(false);
                              setSplitPresetAmounts({});
                              setSplitSheetOpen(true);
                            }
                          }}
                          className={[
                            "min-h-12 rounded-2xl border-2 p-2.5 text-left transition-all active:scale-[0.97]",
                            paymentMode === opt.id
                              ? "border-[#0A3832] bg-[#E6F2EE]"
                              : "border-teal-900/10 bg-white",
                          ].join(" ")}
                        >
                          <span className="block text-sm font-bold text-[#07211D]">
                            {opt.label}
                          </span>
                          <span className="block text-[11px] text-[#4A6964]">
                            {opt.sub}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Khata Customer Search & Selection */}
                  {paymentMode === "KHATA" ? (
                    <div className="space-y-2 rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF]/60 p-3">
                      <Label htmlFor="mobile-khata-search" className="text-xs font-bold">
                        Khata Customer (Search &amp; Select)
                      </Label>
                      <Input
                        id="mobile-khata-search"
                        placeholder="Search customer name or phone..."
                        value={customerSearchQuery}
                        onChange={(e) => setCustomerSearchQuery(e.target.value)}
                      />
                      <select
                        aria-label="Mobile Khata customer"
                        value={selectedCustomerId}
                        onChange={(e) => {
                          setSelectedCustomerId(e.target.value);
                          resetDraftKey();
                        }}
                        className="min-h-11 w-full rounded-full border border-teal-900/15 bg-white px-3.5 text-sm text-[#07211D]"
                      >
                        <option value="">Select customer...</option>
                        {filteredCustomersForKhata.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.display_name} ({formatINR(customerBalancesMap.get(c.id) ?? 0)})
                          </option>
                        ))}
                      </select>
                      {selectedCustomer ? (
                        <p className="tabular-inr text-xs text-[#3730A3]">
                          Prev: <strong>{formatINR(customerBalancesMap.get(selectedCustomer.id) ?? 0)}</strong> → After:{" "}
                          <strong>
                            {formatINR(
                              (customerBalancesMap.get(selectedCustomer.id) ?? 0) +
                                mobileCartStats.totalRupees,
                            )}
                          </strong>
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {/* UPI Intent Gate */}
                  {paymentMode === "UPI" && cartItems.length > 0 ? (
                    <div className="space-y-2 rounded-2xl border border-[#C2E0D7] bg-[#E6F2EE]/55 p-3">
                      {upiDeepLink ? (
                        <div className="flex items-center gap-3">
                          <WorkspaceErrorBoundary fallbackTitle="UPI QR unavailable">
                            <LazyUpiIntentQr
                              upiUri={upiDeepLink}
                              label={`UPI QR ${formatINR(mobileCartStats.totalRupees)}`}
                            />
                          </WorkspaceErrorBoundary>
                          <a
                            href={upiDeepLink}
                            className="inline-flex min-h-11 items-center rounded-full bg-[#0A3832] px-4 py-2 text-xs font-bold text-white"
                          >
                            Open UPI Intent →
                          </a>
                        </div>
                      ) : null}
                      <label className="flex items-start gap-2.5 text-xs font-medium text-[#07211D]">
                        <input
                          type="checkbox"
                          checked={upiMarkedReceived}
                          onChange={(e) => setUpiMarkedReceived(e.target.checked)}
                          className="mt-0.5 h-5 w-5 accent-[#0A3832]"
                        />
                        <span>{dict.quickSale.upiMarkedReceivedLabel}</span>
                      </label>
                    </div>
                  ) : null}
                </div>

                {/* Sticky Drawer Footer */}
                <div className="border-t border-teal-900/[0.08] bg-[#F2F7F5] px-5 py-3.5 space-y-2.5">
                  <div className="flex items-baseline justify-between tabular-inr">
                    <div>
                      <span className="text-xs font-semibold text-[#4A6964]">
                        Bill Total
                      </span>
                      {mobileCartStats.discountRupees > 0 ? (
                        <span className="ml-2 text-xs font-bold text-[#0A3832]">
                          (Saved {formatINR(mobileCartStats.discountRupees)})
                        </span>
                      ) : null}
                    </div>
                    <span className="font-[family-name:var(--font-display)] text-2xl font-extrabold text-[#07211D]">
                      {formatINR(mobileCartStats.totalRupees)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    className="w-full"
                    disabled={
                      isSubmitting ||
                      cartItems.length === 0 ||
                      (paymentMode === "KHATA" && !selectedCustomerId)
                    }
                    onClick={() => void triggerCheckoutAction()}
                  >
                    {isSubmitting
                      ? dict.quickSale.confirmingCta
                      : paymentMode === "SPLIT"
                        ? "Open SplitPay Sheet →"
                        : `Confirm ${paymentMode} Sale (${formatINR(mobileCartStats.totalRupees)})`}
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Barcode / Quick SKU Scanner Sheet */}
      {barcodeModalOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Barcode and Quick SKU Lookup"
              className="fixed inset-0 z-50 flex items-end justify-center bg-[#062E28]/55 backdrop-blur-xs sm:items-center sm:p-4"
              onClick={() => setBarcodeModalOpen(false)}
            >
              <div
                className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl space-y-3 sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#07211D]">
                    📷 Barcode / Quick SKU Scan
                  </h2>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setBarcodeModalOpen(false)}
                  >
                    Close
                  </Button>
                </div>
                <Input
                  autoFocus
                  aria-label="Enter barcode or product name"
                  placeholder="Type barcode digits or product name..."
                  value={barcodeLookupQuery}
                  onChange={(e) => setBarcodeLookupQuery(e.target.value)}
                />
                <div className="max-h-64 divide-y divide-teal-900/[0.06] overflow-y-auto rounded-2xl border border-teal-900/[0.08]">
                  {barcodeMatches.map((prod) => (
                    <button
                      key={prod.id}
                      type="button"
                      disabled={prod.quantityAvailableBaseUnits <= 0}
                      onClick={() => {
                        quickAddProductToCart(prod);
                        setBarcodeLookupQuery("");
                        setBarcodeModalOpen(false);
                      }}
                      className="flex min-h-12 w-full items-center justify-between gap-2 px-3.5 py-2 text-left hover:bg-[#E6F2EE]/60 disabled:opacity-45"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ProductImageTile
                          size="drawer"
                          name={prod.name}
                          imageUrl={resolveProductImageUrl(prod)}
                          categoryEmoji={getProductCategoryEmoji(prod.categoryName)}
                        />
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-bold text-[#07211D]">
                            {prod.name}
                          </span>
                          <span className="block text-[11px] text-[#4A6964]">
                            {prod.barcode ? `Barcode: ${prod.barcode}` : prod.base_unit_label}
                          </span>
                        </div>
                      </div>
                      <span className="tabular-inr shrink-0 rounded-full bg-[#0A3832] px-3 py-1 text-xs font-bold text-white">
                        + {formatINR(prod.selling_price)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* WhatsApp-Style Post-Sale Receipt Preview Modal */}
      {receiptModalOpen && confirmation && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={dict.mobileUx.saleCompleteTitle}
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            >
              <div className="w-full max-w-md rounded-t-3xl border border-black/[0.08] bg-surface p-6 shadow-2xl space-y-4 sm:rounded-3xl">
                <div className="text-center space-y-1">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#EDF7D9] text-3xl font-bold text-forest" aria-hidden="true">
                    ✓
                  </div>
                  <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-forest">
                    {dict.mobileUx.saleCompleteTitle}
                  </h2>
                  <div className="flex items-center justify-center gap-2 text-xs">
                    <Badge
                      variant={
                        confirmation.syncStatus === "Synced" ? "forest" : "amber"
                      }
                    >
                      {confirmation.syncStatus}
                    </Badge>
                    <Badge variant="neutral">{confirmation.paymentStatus}</Badge>
                  </div>
                </div>

                <div className="rounded-2xl border border-black/[0.06] bg-[#E7FFDB] p-4 text-[#0F172A] space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-bold">🧾 {storeName}</span>
                    <span className="font-mono text-xs text-[#334155]">
                      #{confirmation.saleNumber}
                    </span>
                  </div>

                  <div className="divide-y divide-[#CBD5E1] text-sm">
                    {confirmation.itemsSummary.map((item, idx) => (
                      <div
                        key={`${item.productName}-${idx}`}
                        className="flex items-baseline justify-between gap-2 py-1 tabular-inr"
                      >
                        <span className="truncate">
                          {item.productName} × {item.quantityBaseUnits}
                        </span>
                        <span className="font-bold shrink-0">
                          {formatINR(item.lineTotal)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {confirmation.clearanceDiscountTotal > 0 ? (
                    <div className="flex justify-between text-xs font-semibold text-[#137333] tabular-inr">
                      <span>Expiry Rescue Discount</span>
                      <span>-{formatINR(confirmation.clearanceDiscountTotal)}</span>
                    </div>
                  ) : null}

                  <div className="flex justify-between border-t border-[#94A3B8] pt-2 text-base font-bold tabular-inr">
                    <span>Total</span>
                    <span>{formatINR(confirmation.grandTotal)}</span>
                  </div>

                  <p className="text-xs text-[#334155] tabular-inr">
                    {confirmation.paymentAllocations.length > 0
                      ? `Paid: ${confirmation.paymentAllocations
                          .map((a) => `${formatINR(a.amount)} ${a.paymentMode}`)
                          .join(" + ")}`
                      : `Paid: ${formatINR(confirmation.grandTotal)} ${confirmation.paymentMode}`}
                  </p>

                  {confirmation.khataReceipt ? (
                    <p className="text-xs font-medium text-[#1E293B] tabular-inr">
                      Khata ({confirmation.khataReceipt.customerName}): Prev{" "}
                      {formatINR(confirmation.khataReceipt.breakdown.previousBalance)}{" "}
                      + {formatINR(confirmation.khataReceipt.breakdown.deltaAmount)} ={" "}
                      <strong>
                        {formatINR(confirmation.khataReceipt.breakdown.runningTotal)}
                      </strong>
                    </p>
                  ) : null}

                  <p className="text-xs text-[#334155] pt-1">Thank you! 🙏</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <a
                    href={buildWhatsAppReceiptUrl(confirmation)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-3 text-base font-bold text-white shadow-sm transition-opacity hover:opacity-95"
                  >
                    <span aria-hidden="true">📤</span>
                    <span>{dict.mobileUx.shareWhatsAppCta}</span>
                  </a>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="min-w-28"
                    onClick={() => setReceiptModalOpen(false)}
                  >
                    {dict.mobileUx.doneCta}
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {voiceSheetOpen ? (
        <WorkspaceErrorBoundary fallbackTitle="Voice Checkout unavailable">
          <LazyVoiceCheckoutSheet
            open={voiceSheetOpen}
            onClose={() => setVoiceSheetOpen(false)}
            language={language}
            products={products}
            customers={customers}
            defaultTranscript={
              demoActive
                ? "रमेशला दोन दूध, एक किलो साखर, आणि तीन पार्ले जी द्या"
                : ""
            }
            onConfirmToCheckout={({ items, customerId, paymentMode: mode }) => {
              setCartItems(
                items.map((item) => ({
                  productId: item.productId,
                  quantityBaseUnits: item.quantityBaseUnits,
                  clearanceOfferId: null,
                  batchId: null,
                })),
              );
              if (customerId) {
                setSelectedCustomerId(customerId);
              }
              if (mode) {
                setPaymentMode(mode);
                if (mode === "SPLIT") {
                  setSplitPresetAmounts({});
                  setSplitSheetOpen(true);
                } else if (typeof window !== "undefined" && window.innerWidth < 768) {
                  setMobileCartOpen(true);
                }
              } else if (typeof window !== "undefined" && window.innerWidth < 768) {
                setMobileCartOpen(true);
              }
              setVoiceSheetOpen(false);
              resetDraftKey();
            }}
            onTransferToEdit={({ items, customerId }) => {
              setCartItems(
                items.map((item) => ({
                  productId: item.productId,
                  quantityBaseUnits: item.quantityBaseUnits,
                  clearanceOfferId: null,
                  batchId: null,
                })),
              );
              if (customerId) {
                setSelectedCustomerId(customerId);
              }
              setVoiceSheetOpen(false);
              resetDraftKey();
            }}
          />
        </WorkspaceErrorBoundary>
      ) : null}
    </div>
  );
}
