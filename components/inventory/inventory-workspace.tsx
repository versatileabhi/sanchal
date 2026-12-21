"use client";

import { useRouter } from "next/navigation";
import {
  useDeferredValue,
  useEffect,
  useMemo,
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
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@/components/ui";
import {
  DEMO_UPDATED_EVENT,
  emitDemoSnapshotUpdated,
} from "@/components/layout/demo-mode-bar";
import { SUGGESTED_BASE_UNITS } from "@/features/catalog/schemas";
import type { CategoryRecord, ProductCatalogItem } from "@/features/catalog/types";
import {
  ADJUSTMENT_REASON_CATEGORIES,
  type AdjustmentReasonCategory,
  type StockLedgerWithDetails,
} from "@/features/inventory/types";
import { DEMO_ACTOR_ID, DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  ensureJudgeDemoSnapshot,
  selectProductsWithQueue,
  writeStoreSnapshot,
} from "@/lib/offline/store-cache";
import {
  enqueueSyncMutation,
  flushSyncQueue,
  readSyncQueue,
  subscribeSyncQueue,
  type SyncQueueItem,
} from "@/lib/offline/sync-queue";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

export interface InventoryWorkspaceProps {
  storeId: string;
  language: SupportedLanguage;
  initialProducts: ProductCatalogItem[];
  initialCategories: CategoryRecord[];
  initialLedger: StockLedgerWithDetails[];
  canManageCatalog: boolean;
  isDemoMode?: boolean;
}

export function InventoryWorkspace({
  storeId,
  language,
  initialProducts,
  initialCategories,
  initialLedger,
  canManageCatalog,
  isDemoMode = false,
}: InventoryWorkspaceProps) {
  const router = useRouter();
  const dict = getDictionary(language);
  const demoActive = isDemoMode || storeId === DEMO_STORE_ID;

  const [baseProducts, setBaseProducts] =
    useState<ProductCatalogItem[]>(initialProducts);
  const [categories, setCategories] =
    useState<CategoryRecord[]>(initialCategories);
  const [ledger, setLedger] = useState<StockLedgerWithDetails[]>(initialLedger);
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [productsVisibleLimit, setProductsVisibleLimit] = useState(12);
  const [ledgerVisibleLimit, setLedgerVisibleLimit] = useState(15);
  const [feedback, setFeedback] = useState<{
    variant: "success" | "danger";
    message: string;
  } | null>(null);

  // Add Product form state
  const [prodName, setProdName] = useState("");
  const [prodBrand, setProdBrand] = useState("");
  const [prodCategoryName, setProdCategoryName] = useState("");
  const [prodBaseUnit, setProdBaseUnit] = useState("packet");
  const [prodSellingPrice, setProdSellingPrice] = useState("");
  const [prodMrp, setProdMrp] = useState("");
  const [prodReorderLevel, setProdReorderLevel] = useState("");
  const [prodOpeningQty, setProdOpeningQty] = useState("0");
  const [prodOpeningExpiry, setProdOpeningExpiry] = useState("");
  const [prodAliases, setProdAliases] = useState("");
  const [isCreatingProduct, setIsCreatingProduct] = useState(false);

  // Manual Adjustment form state
  const [adjProductId, setAdjProductId] = useState(
    initialProducts[0]?.id ?? "",
  );
  const [adjBatchId, setAdjBatchId] = useState("");
  const [adjReasonCategory, setAdjReasonCategory] =
    useState<AdjustmentReasonCategory>("correction");
  const [adjReasonDetail, setAdjReasonDetail] = useState("");
  const [adjDelta, setAdjDelta] = useState("");
  const [isAdjusting, setIsAdjusting] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setQueueItems(readSyncQueue(storeId));
      if (demoActive) {
        const snap = await ensureJudgeDemoSnapshot();
        if (!active) return;
        setBaseProducts(snap.products);
        setCategories(snap.categories);
        setLedger(snap.ledger);
      }
    });
    const unsub = subscribeSyncQueue(storeId, () => {
      setQueueItems(readSyncQueue(storeId));
    });
    const onDemoUpdated = () => {
      if (demoActive) {
        void ensureJudgeDemoSnapshot().then((snap) => {
          setBaseProducts(snap.products);
          setCategories(snap.categories);
          setLedger(snap.ledger);
        });
      }
    };
    window.addEventListener(DEMO_UPDATED_EVENT, onDemoUpdated);
    return () => {
      active = false;
      unsub();
      window.removeEventListener(DEMO_UPDATED_EVENT, onDemoUpdated);
    };
  }, [storeId, demoActive]);

  const products = useMemo(
    () =>
      selectProductsWithQueue({
        baseProducts,
        baseSales: [],
        queueItems,
      }),
    [baseProducts, queueItems],
  );

  const filteredProducts = useMemo(() => {
    const needle = deferredSearch.trim().toLowerCase();
    return products.filter((item) => {
      if (selectedCategoryId && item.category_id !== selectedCategoryId) {
        return false;
      }
      if (!needle) {
        return true;
      }
      if (
        item.name.toLowerCase().includes(needle) ||
        item.normalized_name.includes(needle) ||
        (item.brand?.toLowerCase().includes(needle) ?? false) ||
        (item.barcode?.toLowerCase().includes(needle) ?? false)
      ) {
        return true;
      }
      return item.aliases.some((alias) =>
        alias.normalised_alias.includes(needle),
      );
    });
  }, [products, deferredSearch, selectedCategoryId]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, productsVisibleLimit),
    [filteredProducts, productsVisibleLimit],
  );

  const visibleLedger = useMemo(
    () => ledger.slice(0, ledgerVisibleLimit),
    [ledger, ledgerVisibleLimit],
  );

  const selectedAdjProduct = useMemo(
    () => products.find((p) => p.id === adjProductId) ?? null,
    [products, adjProductId],
  );

  async function refreshInventoryData() {
    const [catalogRes, ledgerRes] = await Promise.all([
      fetch(`/api/stores/${storeId}/products`, { method: "GET" }),
      fetch(`/api/stores/${storeId}/inventory/ledger`, { method: "GET" }),
    ]);

    if (catalogRes.ok) {
      const catJson = (await catalogRes.json()) as {
        ok: boolean;
        data?: {
          products: ProductCatalogItem[];
          categories: CategoryRecord[];
        };
      };
      if (catJson.ok && catJson.data) {
        setBaseProducts(catJson.data.products);
        setCategories(catJson.data.categories);
        if (!adjProductId && catJson.data.products[0]) {
          setAdjProductId(catJson.data.products[0].id);
        }
      }
    }

    if (ledgerRes.ok) {
      const ledgerJson = (await ledgerRes.json()) as {
        ok: boolean;
        data?: { ledger: StockLedgerWithDetails[] };
      };
      if (ledgerJson.ok && ledgerJson.data) {
        setLedger(ledgerJson.data.ledger);
      }
    }

    router.refresh();
  }

  async function handleCreateProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setIsCreatingProduct(true);

    try {
      const sellingPriceNum = Number(prodSellingPrice);
      const openingQtyNum = Number(prodOpeningQty || "0");
      const mrpNum = prodMrp.trim() ? Number(prodMrp) : null;
      const reorderNum = prodReorderLevel.trim()
        ? Number(prodReorderLevel)
        : null;
      const aliases = prodAliases
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const response = await fetch(`/api/stores/${storeId}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: prodName,
          brand: prodBrand,
          categoryName: prodCategoryName,
          baseUnitLabel: prodBaseUnit,
          sellingPrice: sellingPriceNum,
          mrp: mrpNum,
          reorderLevel: reorderNum,
          openingQuantity: openingQtyNum,
          openingExpiryDate: prodOpeningExpiry,
          aliases,
          idempotencyKey: crypto.randomUUID(),
        }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        error?: { message?: string };
      };

      if (!response.ok || !payload.ok) {
        setFeedback({
          variant: "danger",
          message: payload.error?.message ?? "Could not create product.",
        });
        return;
      }

      setProdName("");
      setProdBrand("");
      setProdCategoryName("");
      setProdSellingPrice("");
      setProdMrp("");
      setProdReorderLevel("");
      setProdOpeningQty("0");
      setProdOpeningExpiry("");
      setProdAliases("");

      setFeedback({
        variant: "success",
        message: "Product and DEFAULT_MANUAL batch created.",
      });
      await refreshInventoryData();
    } catch {
      setFeedback({
        variant: "danger",
        message: "Network error while creating product.",
      });
    } finally {
      setIsCreatingProduct(false);
    }
  }

  async function handleAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setIsAdjusting(true);

    try {
      const deltaNum = Number(adjDelta);
      const idempotencyKey = crypto.randomUUID();
      if (demoActive) {
        const snap = await ensureJudgeDemoSnapshot();
        const targetProduct = snap.products.find((p) => p.id === adjProductId);
        if (!targetProduct) {
          setFeedback({ variant: "danger", message: "Product not found." });
          return;
        }
        const targetBatch =
          targetProduct.batches.find((b) => b.id === adjBatchId) ??
          targetProduct.batches[0];
        if (!targetBatch) {
          setFeedback({ variant: "danger", message: "No batch available." });
          return;
        }

        enqueueSyncMutation({
          storeId,
          kind: "STOCK_ADJUSTMENT",
          payload: {
            productId: adjProductId,
            batchId: targetBatch.id,
            reasonCategory: adjReasonCategory,
            reasonDetail: adjReasonDetail,
            quantityDeltaBaseUnits: deltaNum,
          },
          idempotencyKey,
        });

        const nowIso = new Date().toISOString();
        const nextProducts = snap.products.map((p) => {
          if (p.id !== adjProductId) return p;
          const nextBatches = p.batches.map((b) => {
            if (b.id !== targetBatch.id) return b;
            const q = Number(Math.max(0, b.quantity_on_hand + deltaNum).toFixed(3));
            return {
              ...b,
              quantity_on_hand: q,
              status: q > 0 ? ("ACTIVE" as const) : ("DEPLETED" as const),
              updated_at: nowIso,
            };
          });
          return {
            ...p,
            batches: nextBatches,
            quantityAvailableBaseUnits: Number(
              nextBatches
                .filter((b) => b.status === "ACTIVE")
                .reduce((s, b) => s + b.quantity_on_hand, 0)
                .toFixed(3),
            ),
          };
        });
        const newLedgerEntry: StockLedgerWithDetails = {
          id: `ledger-adj-${idempotencyKey}`,
          store_id: storeId,
          product_id: adjProductId,
          batch_id: targetBatch.id,
          movement_type: "ADJUSTMENT",
          quantity_delta_base_units: deltaNum,
          unit_cost: targetBatch.purchase_cost_per_base_unit,
          reference_type: "manual_adjustment",
          reference_id: null,
          reason: `${adjReasonCategory}: ${adjReasonDetail}`,
          actor_profile_id: DEMO_ACTOR_ID,
          idempotency_key: idempotencyKey,
          created_at: nowIso,
          productName: targetProduct.name,
          baseUnitLabel: targetProduct.base_unit_label,
          batchKind: targetBatch.batch_kind,
          batchCode: targetBatch.batch_code,
        };
        const nextSnap = {
          ...snap,
          products: nextProducts,
          ledger: [newLedgerEntry, ...snap.ledger],
          updatedAtIso: nowIso,
        };
        await writeStoreSnapshot(nextSnap);
        await flushSyncQueue(
          storeId,
          async () => ({ ok: true, statusCode: 200 }),
          idempotencyKey,
        );
        setBaseProducts(nextProducts);
        setLedger(nextSnap.ledger);
        emitDemoSnapshotUpdated();
        setAdjReasonDetail("");
        setAdjDelta("");
        setFeedback({
          variant: "success",
          message: "Stock ledger adjustment recorded (append-only).",
        });
        return;
      }

      const response = await fetch(
        `/api/stores/${storeId}/inventory/adjustments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productId: adjProductId,
            batchId: adjBatchId || null,
            reasonCategory: adjReasonCategory,
            reasonDetail: adjReasonDetail,
            quantityDeltaBaseUnits: deltaNum,
            idempotencyKey,
          }),
        },
      );

      const payload = (await response.json()) as {
        ok: boolean;
        error?: { message?: string };
      };

      if (!response.ok || !payload.ok) {
        setFeedback({
          variant: "danger",
          message: payload.error?.message ?? "Could not post adjustment.",
        });
        return;
      }

      setAdjReasonDetail("");
      setAdjDelta("");
      setFeedback({
        variant: "success",
        message: "Stock ledger adjustment recorded.",
      });
      await refreshInventoryData();
    } catch {
      setFeedback({
        variant: "danger",
        message: "Network error while recording adjustment.",
      });
    } finally {
      setIsAdjusting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-foreground">
          {dict.inventory.title}
        </h1>
        <p className="text-sm text-ink-secondary">{dict.inventory.subtitle}</p>
      </div>

      {feedback ? (
        <Alert variant={feedback.variant}>{feedback.message}</Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Catalogue & Batch visibility */}
        <div className="space-y-4 lg:col-span-7">
          <Card>
            <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex-1">
                <Input
                  aria-label={dict.inventory.searchPlaceholder}
                  placeholder={dict.inventory.searchPlaceholder}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
              <select
                aria-label="Filter by category"
                value={selectedCategoryId}
                onChange={(event) => setSelectedCategoryId(event.target.value)}
                className="min-h-11 rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
              >
                <option value="">{dict.inventory.allCategories}</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </CardContent>
          </Card>

          {filteredProducts.length === 0 ? (
            <Alert variant="info">{dict.inventory.emptyProducts}</Alert>
          ) : (
            <div className="space-y-3">
              {visibleProducts.map((product) => {
                const isLowStock =
                  product.reorder_level !== null &&
                  product.quantityAvailableBaseUnits <= product.reorder_level;

                return (
                  <Card key={product.id}>
                    <CardHeader className="pb-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            {/* Branded product name remains untranslated */}
                            <CardTitle>{product.name}</CardTitle>
                            {product.categoryName ? (
                              <Badge variant="neutral">
                                {product.categoryName}
                              </Badge>
                            ) : null}
                            {isLowStock ? (
                              <Badge variant="amber">Low stock</Badge>
                            ) : null}
                          </div>
                          <CardDescription className="mt-1">
                            {product.brand ? `${product.brand} · ` : ""}
                            <span className="tabular-inr font-semibold text-foreground">
                              {formatINR(product.selling_price)}
                            </span>{" "}
                            / {product.base_unit_label}
                            {product.reorder_level !== null
                              ? ` · Reorder ≤ ${formatBaseQuantity(product.reorder_level, product.base_unit_label)}`
                              : ""}
                          </CardDescription>
                        </div>

                        <div className="rounded-none border border-forest/25 bg-forest-soft px-3 py-1.5 text-right">
                          <span className="block text-[11px] font-medium text-forest">
                            {dict.inventory.availableLabel}
                          </span>
                          <span className="tabular-inr text-base font-bold text-foreground">
                            {formatBaseQuantity(
                              product.quantityAvailableBaseUnits,
                              product.base_unit_label,
                            )}
                          </span>
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-2.5 pt-3 text-xs">
                      {product.aliases.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {product.aliases.map((alias) => (
                            <Badge key={alias.id} variant="neutral">
                              {alias.alias_text}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      <div className="space-y-1.5">
                        <p className="font-semibold uppercase tracking-wider text-ink-muted">
                          {dict.inventory.batchesLabel} ({product.batches.length})
                        </p>
                        <div className="space-y-1.5">
                          {product.batches.map((batch) => {
                            const isNearExpiry =
                              batch.status === "ACTIVE" &&
                              batch.quantity_on_hand > 0 &&
                              batch.expiry_date !== null &&
                              (new Date(`${batch.expiry_date}T00:00:00Z`).getTime() -
                                Date.now()) /
                                86_400_000 <=
                                7;
                            return (
                              <div
                                key={batch.id}
                                className={
                                  isNearExpiry
                                    ? "flex flex-wrap items-center justify-between gap-2 rounded-none border-2 border-amber-status bg-amber-soft/30 px-3 py-2"
                                    : "flex flex-wrap items-center justify-between gap-2 rounded-none border border-border-warm bg-sandstone/40 px-3 py-2"
                                }
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge
                                    variant={
                                      batch.is_default_batch
                                        ? "saffron"
                                        : "forest"
                                    }
                                  >
                                    {batch.batch_kind}
                                  </Badge>
                                  {isNearExpiry ? (
                                    <Badge variant="amber">Near Expiry · FEFO</Badge>
                                  ) : null}
                                  {batch.batch_code ? (
                                    <span className="font-mono text-ink-secondary">
                                      {batch.batch_code}
                                    </span>
                                  ) : null}
                                  <span className="text-ink-muted">
                                    {batch.expiry_date
                                      ? `Exp: ${batch.expiry_date}`
                                      : "No expiry date"}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="tabular-inr font-semibold text-foreground">
                                    {formatBaseQuantity(
                                      batch.quantity_on_hand,
                                      product.base_unit_label,
                                    )}
                                  </span>
                                  <Badge variant="neutral">{batch.status}</Badge>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
              {filteredProducts.length > productsVisibleLimit ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() => setProductsVisibleLimit((prev) => prev + 12)}
                >
                  Show more products ({filteredProducts.length - productsVisibleLimit} remaining)
                </Button>
              ) : null}
            </div>
          )}
        </div>

        {/* Right column: Add Product & Mandatory-Reason Adjustments */}
        <div className="space-y-6 lg:col-span-5">
          {canManageCatalog ? (
            <Card className="border-border-strong">
              <CardHeader>
                <CardTitle>{dict.inventory.addProductTitle}</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateProduct} className="space-y-3.5">
                  <div className="space-y-1">
                    <Label htmlFor="prod-name">
                      {dict.inventory.productNameLabel}
                    </Label>
                    <Input
                      id="prod-name"
                      placeholder="e.g. Amul Taaza 500 ml"
                      value={prodName}
                      onChange={(e) => setProdName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="prod-brand">
                        {dict.inventory.brandLabel}
                      </Label>
                      <Input
                        id="prod-brand"
                        placeholder="e.g. Amul"
                        value={prodBrand}
                        onChange={(e) => setProdBrand(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="prod-category">
                        {dict.inventory.categoryLabel}
                      </Label>
                      <Input
                        id="prod-category"
                        placeholder="e.g. Dairy"
                        value={prodCategoryName}
                        onChange={(e) => setProdCategoryName(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="prod-unit">
                        {dict.inventory.baseUnitLabel}
                      </Label>
                      <select
                        id="prod-unit"
                        value={prodBaseUnit}
                        onChange={(e) => setProdBaseUnit(e.target.value)}
                        className="min-h-11 w-full rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                      >
                        {SUGGESTED_BASE_UNITS.map((unit) => (
                          <option key={unit} value={unit}>
                            {unit}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="prod-price">
                        {dict.inventory.sellingPriceLabel}
                      </Label>
                      <Input
                        id="prod-price"
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="25.00"
                        value={prodSellingPrice}
                        onChange={(e) => setProdSellingPrice(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="prod-mrp">
                        {dict.inventory.mrpLabel}
                      </Label>
                      <Input
                        id="prod-mrp"
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="25.00"
                        value={prodMrp}
                        onChange={(e) => setProdMrp(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="prod-reorder">
                        {dict.inventory.reorderLevelLabel}
                      </Label>
                      <Input
                        id="prod-reorder"
                        type="number"
                        step="0.001"
                        min="0"
                        placeholder="10"
                        value={prodReorderLevel}
                        onChange={(e) => setProdReorderLevel(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="prod-opening-qty">
                        {dict.inventory.openingQtyLabel}
                      </Label>
                      <Input
                        id="prod-opening-qty"
                        type="number"
                        step="0.001"
                        min="0"
                        value={prodOpeningQty}
                        onChange={(e) => setProdOpeningQty(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="prod-opening-expiry">
                        {dict.inventory.openingExpiryLabel}
                      </Label>
                      <Input
                        id="prod-opening-expiry"
                        type="date"
                        value={prodOpeningExpiry}
                        onChange={(e) => setProdOpeningExpiry(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="prod-aliases">
                      {dict.inventory.aliasesLabel}
                    </Label>
                    <Input
                      id="prod-aliases"
                      placeholder="ताज़ा दूध, Taaza milk"
                      value={prodAliases}
                      onChange={(e) => setProdAliases(e.target.value)}
                    />
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    className="w-full"
                    disabled={isCreatingProduct}
                  >
                    {dict.inventory.saveProductCta}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{dict.inventory.adjustStockTitle}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAdjustment} className="space-y-3.5">
                <div className="space-y-1">
                  <Label htmlFor="adj-product">Product</Label>
                    <select
                    id="adj-product"
                    value={adjProductId}
                    onChange={(e) => {
                      setAdjProductId(e.target.value);
                      setAdjBatchId("");
                    }}
                    className="min-h-11 w-full rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                    required
                  >
                    <option value="" disabled>
                      Select product
                    </option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.base_unit_label})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedAdjProduct ? (
                  <div className="space-y-1">
                    <Label htmlFor="adj-batch">Target Batch</Label>
                    <select
                      id="adj-batch"
                      value={adjBatchId}
                      onChange={(e) => setAdjBatchId(e.target.value)}
                      className="min-h-11 w-full rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                    >
                      <option value="">DEFAULT_MANUAL (auto)</option>
                      {selectedAdjProduct.batches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.batch_kind} · on hand{" "}
                          {formatBaseQuantity(
                            b.quantity_on_hand,
                            selectedAdjProduct.base_unit_label,
                          )}
                          {b.expiry_date ? ` · exp ${b.expiry_date}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="adj-reason-cat">
                      {dict.inventory.reasonCategoryLabel}
                    </Label>
                    <select
                      id="adj-reason-cat"
                      value={adjReasonCategory}
                      onChange={(e) =>
                        setAdjReasonCategory(
                          e.target.value as AdjustmentReasonCategory,
                        )
                      }
                      className="min-h-11 w-full rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                    >
                      {ADJUSTMENT_REASON_CATEGORIES.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="adj-delta">
                      {dict.inventory.deltaLabel}
                    </Label>
                    <Input
                      id="adj-delta"
                      type="number"
                      step="0.001"
                      placeholder="-2 or +5"
                      value={adjDelta}
                      onChange={(e) => setAdjDelta(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="adj-detail">
                    {dict.inventory.reasonDetailLabel}
                  </Label>
                  <Input
                    id="adj-detail"
                    placeholder="e.g. 2 packets leaked during unloading"
                    value={adjReasonDetail}
                    onChange={(e) => setAdjReasonDetail(e.target.value)}
                    required
                  />
                </div>

                <Button
                  type="submit"
                  variant="secondary"
                  className="w-full"
                  disabled={isAdjusting || !adjProductId}
                >
                  {dict.inventory.saveAdjustmentCta}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Append-only Stock Ledger History */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{dict.inventory.ledgerTitle}</CardTitle>
            <span className="tabular-inr text-xs font-medium text-ink-muted">
              {ledger.length} entries
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {ledger.length === 0 ? (
            <p className="px-5 py-4 text-sm text-ink-muted">
              {dict.inventory.emptyLedger}
            </p>
          ) : (
            <div className="divide-y divide-border-warm/70">
              {visibleLedger.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm transition-colors hover:bg-sandstone/20"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {entry.productName}
                      </span>
                      <Badge variant="neutral">{entry.movement_type}</Badge>
                      <Badge variant="saffron">{entry.batchKind}</Badge>
                    </div>
                    <p className="text-xs text-ink-secondary">
                      {entry.reason ?? "—"}
                    </p>
                  </div>

                  <div className="text-right">
                    <span
                      className={
                        entry.quantity_delta_base_units >= 0
                          ? "tabular-inr font-[family-name:var(--font-display)] font-bold text-forest"
                          : "tabular-inr font-[family-name:var(--font-display)] font-bold text-danger-status"
                      }
                    >
                      {entry.quantity_delta_base_units >= 0 ? "+" : ""}
                      {formatBaseQuantity(
                        entry.quantity_delta_base_units,
                        entry.baseUnitLabel,
                      )}
                    </span>
                    <p className="tabular-inr text-[11px] text-ink-muted">
                      {new Date(entry.created_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </p>
                  </div>
                </div>
              ))}
              {ledger.length > ledgerVisibleLimit ? (
                <div className="p-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={() => setLedgerVisibleLimit((prev) => prev + 15)}
                  >
                    Show older ledger entries ({ledger.length - ledgerVisibleLimit} remaining)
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
