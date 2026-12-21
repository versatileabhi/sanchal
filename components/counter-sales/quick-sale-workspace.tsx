"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@/components/ui";
import {
  DEMO_UPDATED_EVENT,
  emitDemoSnapshotUpdated,
} from "@/components/layout/demo-mode-bar";
import type { ProductCatalogItem } from "@/features/catalog/types";
import { allocateFefoBatches } from "@/features/counter-sales/service";
import type {
  CounterSalePaymentMode,
  CounterSaleWithItems,
} from "@/features/counter-sales/types";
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
  type ReceiptBreakdown,
} from "@/lib/offline/store-cache";
import {
  enqueueSyncMutation,
  flushSyncQueue,
  readSyncQueue,
  recordCheckoutLatencySample,
  subscribeSyncQueue,
  type SyncQueueItem,
  type SyncQueueStatus,
} from "@/lib/offline/sync-queue";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

export interface QuickSaleWorkspaceProps {
  storeId: string;
  language: SupportedLanguage;
  initialProducts: ProductCatalogItem[];
  initialSales: CounterSaleWithItems[];
  initialCustomers: CustomerRecord[];
  isDemoMode?: boolean;
}

interface SaleConfirmationDetails {
  saleNumber: string;
  grandTotal: number;
  paymentStatus: string;
  syncStatus: SyncQueueStatus;
  idempotentReplay: boolean;
  idempotencyKey: string;
  khataReceipt?: {
    customerName: string;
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
  language,
  initialProducts,
  initialSales,
  initialCustomers,
  isDemoMode = false,
}: QuickSaleWorkspaceProps) {
  const router = useRouter();
  const dict = getDictionary(language);
  const demoActive = isDemoMode || storeId === DEMO_STORE_ID;

  const [baseProducts, setBaseProducts] =
    useState<ProductCatalogItem[]>(initialProducts);
  const [baseSales, setBaseSales] =
    useState<CounterSaleWithItems[]>(initialSales);
  const [customers, setCustomers] =
    useState<CustomerRecord[]>(initialCustomers);
  const [baseKhataEntries, setBaseKhataEntries] = useState<KhataEntryRecord[]>([]);
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [skuVisibleLimit, setSkuVisibleLimit] = useState(12);
  const [salesVisibleLimit, setSalesVisibleLimit] = useState(10);

  const [selectedProductId, setSelectedProductId] = useState<string>(
    initialProducts.find((p) => p.quantityAvailableBaseUnits > 0)?.id ??
      initialProducts[0]?.id ??
      "",
  );
  const [quantity, setQuantity] = useState<string>("1");
  const [paymentMode, setPaymentMode] =
    useState<CounterSalePaymentMode>("CASH");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    initialCustomers[0]?.id ?? "",
  );
  const [upiMarkedReceived, setUpiMarkedReceived] = useState(false);

  const idempotencyKeyRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<SaleConfirmationDetails | null>(null);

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
          storeName: "Store",
          storeSlug: "",
          upiVpa: DEMO_UPI_VPA,
          products: initialProducts,
          categories: [],
          customers: initialCustomers,
          khataEntries: [],
          sales: initialSales,
          ledger: [],
          invoices: [],
          invoiceDetails: {},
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
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, demoActive]);

  // Single-source selectors over (base + unverified queued deltas)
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

  const filteredProducts = useMemo(() => {
    const needle = deferredSearch.trim().toLowerCase();
    if (!needle) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(needle) ||
        p.normalized_name.includes(needle) ||
        p.aliases.some((a) => a.normalised_alias.includes(needle)),
    );
  }, [products, deferredSearch]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, skuVisibleLimit),
    [filteredProducts, skuVisibleLimit],
  );

  const visibleSales = useMemo(
    () => sales.slice(0, salesVisibleLimit),
    [sales, salesVisibleLimit],
  );

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const selectedCustomerKhata = useMemo(() => {
    if (!selectedCustomer) return null;
    return selectCustomerKhataWithQueue({
      customer: selectedCustomer,
      baseEntries: baseKhataEntries,
      queueItems,
    });
  }, [selectedCustomer, baseKhataEntries, queueItems]);

  const parsedQty = Number(quantity);
  const isValidQty = Number.isFinite(parsedQty) && parsedQty > 0;
  const computedTotal =
    selectedProduct && isValidQty
      ? Number((selectedProduct.selling_price * parsedQty).toFixed(2))
      : 0;

  const upiDeepLink = useMemo(() => {
    if (paymentMode !== "UPI" || computedTotal <= 0) return null;
    const params = new URLSearchParams({
      pa: DEMO_UPI_VPA,
      pn: "GallaFlow Store",
      am: computedTotal.toFixed(2),
      cu: "INR",
      tn: selectedProduct ? `Bill ${selectedProduct.name}` : "Counter Bill",
    });
    return `upi://pay?${params.toString()}`;
  }, [paymentMode, computedTotal, selectedProduct]);

  function resetDraftKey() {
    idempotencyKeyRef.current = crypto.randomUUID();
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

  async function handleConfirmSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const tapStart = performance.now();
    setErrorMessage(null);
    setConfirmation(null);

    if (!selectedProduct) {
      setErrorMessage("Select a product to sell.");
      return;
    }
    if (!isValidQty) {
      setErrorMessage("Enter a quantity greater than zero.");
      return;
    }
    if (parsedQty > selectedProduct.quantityAvailableBaseUnits) {
      setErrorMessage(
        `Insufficient stock: only ${formatBaseQuantity(
          selectedProduct.quantityAvailableBaseUnits,
          selectedProduct.base_unit_label,
        )} available.`,
      );
      return;
    }
    if (paymentMode === "KHATA" && !selectedCustomerId) {
      setErrorMessage("Select a same-store customer for Khata credit sales.");
      return;
    }

    const activeKey =
      idempotencyKeyRef.current ??
      (idempotencyKeyRef.current = crypto.randomUUID());

    // Double-tap guard on same in-flight idempotency_key
    if (inFlightKeyRef.current === activeKey || isSubmitting) {
      return;
    }
    inFlightKeyRef.current = activeKey;
    setIsSubmitting(true);

    try {
      const fefoPreview = allocateFefoBatches(selectedProduct.batches, parsedQty);
      const saleNumber = `GF-${demoActive ? "DEMO" : "POS"}-${Math.floor(
        100 + Math.random() * 900,
      )}`;

      const prevBalance = selectedCustomerKhata?.derivedBalance ?? 0;
      const queuedPayload = {
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        baseUnitLabel: selectedProduct.base_unit_label,
        unitPrice: selectedProduct.selling_price,
        quantityBaseUnits: parsedQty,
        paymentMode,
        upiMarkedReceived: paymentMode === "UPI" ? upiMarkedReceived : false,
        customerId: paymentMode === "KHATA" ? selectedCustomerId : null,
        customerName: selectedCustomer?.display_name ?? null,
        saleNumber,
      };

      // 1. Optimistic local queue write ("Saved Offline") with idempotency_key
      const enqueued = enqueueSyncMutation({
        storeId,
        kind: "COUNTER_SALE",
        payload: queuedPayload,
        idempotencyKey: activeKey,
      });

      const khataReceipt =
        paymentMode === "KHATA" && selectedCustomer
          ? {
              customerName: selectedCustomer.display_name,
              breakdown: deriveReceiptBreakdown({
                previousBalance: prevBalance,
                deltaAmount: computedTotal,
                entryType: "CREDIT_GIVEN",
              }),
            }
          : undefined;

      // Immediate optimistic confirmation + INP latency sample
      recordCheckoutLatencySample(storeId, performance.now() - tapStart);

      if (demoActive) {
        const snap = await ensureJudgeDemoSnapshot();
        const applied = applyDemoCounterSale(snap, {
          ...queuedPayload,
          idempotencyKey: activeKey,
        });
        await writeStoreSnapshot(applied.snapshot);
        const flushed = await flushSyncQueue(
          storeId,
          async () => ({ ok: true, statusCode: 200 }),
          activeKey,
        );
        const syncedItem = flushed.find((i) => i.idempotency_key === activeKey);
        setBaseProducts(applied.snapshot.products);
        setBaseSales(applied.snapshot.sales);
        setBaseKhataEntries(applied.snapshot.khataEntries);
        emitDemoSnapshotUpdated();

        setConfirmation({
          saleNumber: applied.sale.sale_number,
          grandTotal: applied.sale.grand_total,
          paymentStatus: applied.sale.payment_status,
          syncStatus: syncedItem?.status ?? "Verified",
          idempotentReplay: applied.idempotentReplay || enqueued.deduplicated,
          idempotencyKey: activeKey,
          khataReceipt,
          allocations: applied.allocations,
        });
        setQuantity("1");
        setUpiMarkedReceived(false);
        resetDraftKey();
        return;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setConfirmation({
          saleNumber,
          grandTotal: computedTotal,
          paymentStatus:
            paymentMode === "CASH"
              ? "CASH_RECEIVED"
              : paymentMode === "KHATA"
                ? "KHATA_RECORDED"
                : upiMarkedReceived
                  ? "MERCHANT_MARKED_RECEIVED"
                  : "INITIATED",
          syncStatus: "Saved Offline",
          idempotentReplay: enqueued.deduplicated,
          idempotencyKey: activeKey,
          khataReceipt,
          allocations: fefoPreview,
        });
        setQuantity("1");
        setUpiMarkedReceived(false);
        resetDraftKey();
        return;
      }

      // Online live Supabase path through queue flush (deduplicates 409 / retries cleanly)
      let serverResponseData: {
        sale: { sale_number: string; grand_total: number; payment_status: string };
        allocations: SaleConfirmationDetails["allocations"];
        idempotentReplay: boolean;
      } | null = null;

      const flushed = await flushSyncQueue(
        storeId,
        async () => {
          const response = await fetch(`/api/stores/${storeId}/counter-sales`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              items: [
                {
                  productId: selectedProduct.id,
                  quantityBaseUnits: parsedQty,
                },
              ],
              paymentMode,
              upiMarkedReceived: paymentMode === "UPI" ? upiMarkedReceived : false,
              customerId: paymentMode === "KHATA" ? selectedCustomerId : null,
              discountTotal: 0,
              idempotencyKey: activeKey,
            }),
          });
          const payload = (await response.json().catch(() => null)) as {
            ok?: boolean;
            data?: typeof serverResponseData;
            error?: { message?: string };
          } | null;

          if (response.ok && payload?.ok && payload.data) {
            serverResponseData = payload.data;
            return {
              ok: true,
              statusCode: response.status,
              idempotentReplay: payload.data.idempotentReplay,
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
      const resultData = serverResponseData as {
        sale: { sale_number: string; grand_total: number; payment_status: string };
        allocations: SaleConfirmationDetails["allocations"];
        idempotentReplay: boolean;
      } | null;
      if (resultData) {
        setConfirmation({
          saleNumber: resultData.sale.sale_number,
          grandTotal: Number(resultData.sale.grand_total),
          paymentStatus: resultData.sale.payment_status,
          syncStatus: finalItem?.status ?? "Verified",
          idempotentReplay: resultData.idempotentReplay,
          idempotencyKey: activeKey,
          khataReceipt,
          allocations: resultData.allocations,
        });
        await refreshOnlineData();
      } else {
        setConfirmation({
          saleNumber,
          grandTotal: computedTotal,
          paymentStatus:
            paymentMode === "CASH" ? "CASH_RECEIVED" : "KHATA_RECORDED",
          syncStatus: finalItem?.status ?? "Saved Offline",
          idempotentReplay: false,
          idempotencyKey: activeKey,
          khataReceipt,
          allocations: fefoPreview,
        });
      }

      setQuantity("1");
      setUpiMarkedReceived(false);
      resetDraftKey();
    } catch {
      setErrorMessage("Unable to queue sale. Please retry safely.");
    } finally {
      inFlightKeyRef.current = null;
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-foreground">
          {dict.quickSale.title}
        </h1>
        <p className="text-sm text-ink-secondary">{dict.quickSale.subtitle}</p>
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

      {errorMessage ? (
        <Alert variant="danger">{errorMessage}</Alert>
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
              · Status: <code>{confirmation.paymentStatus}</code>
            </p>
            <Badge
              variant={
                confirmation.syncStatus === "Verified" ? "forest" : "amber"
              }
            >
              {confirmation.syncStatus}
            </Badge>
          </div>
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
                  + New Bill:{" "}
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
              {confirmation.allocations.map((step) => (
                <li key={step.batchId}>
                  FEFO deducted {step.quantityDeductedBaseUnits} from{" "}
                  <strong>{step.batchKind}</strong>
                  {step.expiryDate ? ` (exp ${step.expiryDate})` : " (no expiry)"}
                </li>
              ))}
            </ul>
          ) : null}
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

            <div className="grid max-h-80 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
              {visibleProducts.map((product) => {
                const isSelected = product.id === selectedProductId;
                const outOfStock = product.quantityAvailableBaseUnits <= 0;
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

                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={outOfStock}
                    onClick={() => {
                      setSelectedProductId(product.id);
                      setErrorMessage(null);
                      resetDraftKey();
                    }}
                    className={[
                      "min-h-16 flex flex-col items-start justify-between rounded-none border p-3.5 text-left transition-colors duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron",
                      outOfStock
                        ? "cursor-not-allowed border-border-warm bg-sandstone/30 opacity-55"
                        : isSelected
                          ? "border-saffron bg-saffron-soft/55 ring-1 ring-saffron"
                          : "border-border-warm bg-surface hover:border-border-strong hover:bg-sandstone/30",
                    ].join(" ")}
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span className="font-semibold text-foreground leading-snug">
                        {product.name}
                      </span>
                      {hasNearExpiry ? (
                        <Badge variant="amber" className="shrink-0 text-[10px]">
                          FEFO
                        </Badge>
                      ) : null}
                    </div>
                    <div className="mt-2 flex w-full items-baseline justify-between gap-2 text-xs">
                      <span className="tabular-inr font-semibold text-saffron-hover">
                        {formatINR(product.selling_price)} /{" "}
                        {product.base_unit_label}
                      </span>
                      <span className="tabular-inr text-forest font-medium">
                        {formatBaseQuantity(
                          product.quantityAvailableBaseUnits,
                          product.base_unit_label,
                        )}
                      </span>
                    </div>
                  </button>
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
                Show more SKUs ({filteredProducts.length - skuVisibleLimit} remaining)
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5 border-border-strong">
          <form onSubmit={handleConfirmSale}>
            <CardHeader>
              <CardTitle>
                {selectedProduct ? selectedProduct.name : dict.quickSale.title}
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
                </div>
              </div>

              <div className="space-y-2">
                <Label>{dict.quickSale.paymentModeLabel}</Label>
                <div className="grid grid-cols-3 gap-2">
                  <Button
                    type="button"
                    variant={paymentMode === "CASH" ? "primary" : "outline"}
                    onClick={() => setPaymentMode("CASH")}
                  >
                    {dict.quickSale.cashLabel}
                  </Button>
                  <Button
                    type="button"
                    variant={paymentMode === "UPI" ? "secondary" : "outline"}
                    onClick={() => setPaymentMode("UPI")}
                  >
                    {dict.quickSale.upiLabel}
                  </Button>
                  <Button
                    type="button"
                    variant={paymentMode === "KHATA" ? "secondary" : "outline"}
                    onClick={() => setPaymentMode("KHATA")}
                  >
                    {dict.nav.khata}
                  </Button>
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
                      {selectedCustomerKhata ? (
                        <p className="tabular-inr text-xs text-ink-secondary">
                          Current balance due:{" "}
                          <strong>
                            {formatINR(selectedCustomerKhata.derivedBalance)}
                          </strong>{" "}
                          → After bill:{" "}
                          <strong className="text-saffron-ink">
                            {formatINR(
                              selectedCustomerKhata.derivedBalance +
                                computedTotal,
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
                    <a
                      href={upiDeepLink}
                      className="inline-flex min-h-9 items-center justify-center border border-saffron bg-saffron-soft px-3 py-1.5 text-xs font-semibold text-saffron-ink hover:bg-saffron hover:text-white transition-colors"
                    >
                      Open UPI App Intent (INITIATED) →
                    </a>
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
                <span className="text-sm font-semibold text-ink-secondary">
                  {dict.quickSale.totalLabel}
                </span>
                <span className="tabular-inr font-[family-name:var(--font-display)] text-3xl font-bold text-foreground">
                  {formatINR(computedTotal)}
                </span>
              </div>
            </CardContent>

            <CardFooter>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                disabled={
                  isSubmitting ||
                  !selectedProduct ||
                  selectedProduct.quantityAvailableBaseUnits <= 0 ||
                  (paymentMode === "KHATA" && !selectedCustomerId)
                }
              >
                {isSubmitting
                  ? dict.quickSale.confirmingCta
                  : dict.quickSale.confirmCta}
              </Button>
            </CardFooter>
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
                    Show more sales ({sales.length - salesVisibleLimit} remaining)
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
