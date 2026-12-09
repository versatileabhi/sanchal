"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent } from "react";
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
import type { ProductCatalogItem } from "@/features/catalog/types";
import type {
  CounterSalePaymentMode,
  CounterSaleWithItems,
} from "@/features/counter-sales/types";
import type { CustomerRecord } from "@/features/khata/types";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

export interface QuickSaleWorkspaceProps {
  storeId: string;
  language: SupportedLanguage;
  initialProducts: ProductCatalogItem[];
  initialSales: CounterSaleWithItems[];
  initialCustomers: CustomerRecord[];
}

interface SaleConfirmationDetails {
  saleNumber: string;
  grandTotal: number;
  paymentStatus: string;
  idempotentReplay: boolean;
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
}: QuickSaleWorkspaceProps) {
  const router = useRouter();
  const dict = getDictionary(language);

  const [products, setProducts] = useState<ProductCatalogItem[]>(initialProducts);
  const [sales, setSales] = useState<CounterSaleWithItems[]>(initialSales);
  const [searchQuery, setSearchQuery] = useState("");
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<SaleConfirmationDetails | null>(null);

  const filteredProducts = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(needle) ||
        p.normalized_name.includes(needle) ||
        p.aliases.some((a) => a.normalised_alias.includes(needle)),
    );
  }, [products, searchQuery]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

  const parsedQty = Number(quantity);
  const isValidQty = Number.isFinite(parsedQty) && parsedQty > 0;
  const computedTotal =
    selectedProduct && isValidQty
      ? Number((selectedProduct.selling_price * parsedQty).toFixed(2))
      : 0;

  function resetDraftKey() {
    idempotencyKeyRef.current = crypto.randomUUID();
  }

  async function refreshData() {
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
        setProducts(prodJson.data.products);
      }
    }

    if (salesRes.ok) {
      const salesJson = (await salesRes.json()) as {
        ok: boolean;
        data?: { sales: CounterSaleWithItems[] };
      };
      if (salesJson.ok && salesJson.data) {
        setSales(salesJson.data.sales);
      }
    }

    router.refresh();
  }

  async function handleConfirmSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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

    setIsSubmitting(true);
    try {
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
          idempotencyKey:
            idempotencyKeyRef.current ??
            (idempotencyKeyRef.current = crypto.randomUUID()),
        }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        data?: {
          sale: {
            sale_number: string;
            grand_total: number;
            payment_status: string;
          };
          allocations: Array<{
            batchId: string;
            batchKind: string;
            expiryDate: string | null;
            quantityDeductedBaseUnits: number;
          }>;
          idempotentReplay: boolean;
        };
        error?: { message?: string };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setErrorMessage(
          payload.error?.message ?? "Unable to confirm Quick Sale.",
        );
        return;
      }

      setConfirmation({
        saleNumber: payload.data.sale.sale_number,
        grandTotal: Number(payload.data.sale.grand_total),
        paymentStatus: payload.data.sale.payment_status,
        idempotentReplay: payload.data.idempotentReplay,
        allocations: payload.data.allocations,
      });

      setQuantity("1");
      setUpiMarkedReceived(false);
      resetDraftKey();
      await refreshData();
    } catch {
      setErrorMessage("Network error while confirming sale. Safe to retry.");
    } finally {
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
            href="/inventory"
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
        <Alert variant="success" title={`Sale recorded: ${confirmation.saleNumber}`}>
          <p className="font-medium">
            Total:{" "}
            <span className="tabular-inr font-bold">
              {formatINR(confirmation.grandTotal)}
            </span>{" "}
            · Payment status: <code>{confirmation.paymentStatus}</code>
          </p>
          {confirmation.allocations.length > 0 ? (
            <ul className="mt-1.5 list-disc pl-5 text-xs">
              {confirmation.allocations.map((step) => (
                <li key={step.batchId}>
                  Deducted {step.quantityDeductedBaseUnits} from{" "}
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
              {filteredProducts.map((product) => {
                const isSelected = product.id === selectedProductId;
                const outOfStock = product.quantityAvailableBaseUnits <= 0;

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
                      "min-h-16 flex flex-col items-start justify-between rounded-none border p-3.5 text-left transition-all duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron",
                      outOfStock
                        ? "cursor-not-allowed border-border-warm bg-sandstone/30 opacity-55"
                        : isSelected
                          ? "border-saffron bg-saffron-soft/55 ring-1 ring-saffron"
                          : "border-border-warm bg-surface hover:border-border-strong hover:bg-sandstone/30",
                    ].join(" ")}
                  >
                    <span className="font-semibold text-foreground leading-snug">
                      {product.name}
                    </span>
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
                  {initialCustomers.length === 0 ? (
                    <p className="text-xs text-amber-status">
                      No customers found.{" "}
                      <Link href="/khata" className="underline font-semibold">
                        Add a customer in Khata →
                      </Link>
                    </p>
                  ) : (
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
                      {initialCustomers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.display_name}
                          {customer.phone ? ` (${customer.phone})` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ) : null}

              {paymentMode === "UPI" ? (
                <div className="rounded-none border border-border-warm bg-sandstone/40 p-3 space-y-2">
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
              {sales.map((sale) => (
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
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
