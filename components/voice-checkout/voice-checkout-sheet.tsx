"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Alert, Badge, Button, Input, Label, ProductImageTile } from "@/components/ui";
import {
  getProductCategoryEmoji,
  resolveProductImageUrl,
} from "@/features/catalog/product-images";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSalePaymentMode } from "@/features/counter-sales/types";
import type { CustomerRecord } from "@/features/khata/types";
import {
  detectVoicePaymentMode,
  parseVoiceOrder,
} from "@/features/voice-checkout/voice-parser";
import type { ParsedVoiceItem } from "@/features/voice-checkout/types";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { formatINR } from "@/lib/utils/currency";

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface VoiceCheckoutItemTransfer {
  productId: string;
  quantityBaseUnits: number;
}

export interface VoiceCheckoutSheetProps {
  open: boolean;
  onClose: () => void;
  language: SupportedLanguage;
  products: ProductCatalogItem[];
  customers: CustomerRecord[];
  defaultTranscript?: string;
  onConfirmToCheckout: (payload: {
    items: VoiceCheckoutItemTransfer[];
    customerId: string | null;
    paymentMode: CounterSalePaymentMode | null;
  }) => void;
  onTransferToEdit: (payload: {
    items: VoiceCheckoutItemTransfer[];
    customerId: string | null;
  }) => void;
}

const SAMPLE_VOICE_TRANSCRIPTS = [
  "रमेशला दोन दूध, एक किलो साखर, आणि तीन पार्ले जी द्या",
  "Ramesh 2 Amul Milk, 1 Sugar, 3 Parle-G cash",
  "दो मॅगी और एक टाटा नमक UPI",
];

export default function VoiceCheckoutSheet({
  open,
  onClose,
  language,
  products,
  customers,
  defaultTranscript = "",
  onConfirmToCheckout,
  onTransferToEdit,
}: VoiceCheckoutSheetProps) {
  const dict = getDictionary(language);

  const [transcript, setTranscript] = useState(defaultTranscript);
  const deferredTranscript = useDeferredValue(transcript);
  const [speechLang, setSpeechLang] = useState<"mr-IN" | "hi-IN" | "en-IN">(
    language === "mr" ? "mr-IN" : language === "hi" ? "hi-IN" : "en-IN",
  );
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);

  const [overrideProductByItemId, setOverrideProductByItemId] = useState<
    Record<string, string>
  >({});
  const [overrideCustomerId, setOverrideCustomerId] = useState<string | null>(
    null,
  );
  const [selectedPaymentMode, setSelectedPaymentMode] =
    useState<CounterSalePaymentMode | null>(null);
  const [paymentPromptListening, setPaymentPromptListening] = useState(false);

  const parsedOrder = useMemo(
    () =>
      parseVoiceOrder(deferredTranscript, {
        products,
        customers,
      }),
    [deferredTranscript, products, customers],
  );

  // Resolve final items applying any user disambiguation selections
  const resolvedItems = useMemo(() => {
    return parsedOrder.items.map((item) => {
      const overrideProdId = overrideProductByItemId[item.id];
      if (overrideProdId) {
        const prod = products.find((p) => p.id === overrideProdId);
        if (prod) {
          return {
            ...item,
            status: "matched" as const,
            selectedProduct: {
              productId: prod.id,
              productName: prod.name,
              baseUnitLabel: prod.base_unit_label,
              sellingPrice: prod.selling_price,
              quantityAvailableBaseUnits: prod.quantityAvailableBaseUnits,
              confidence: 1,
              matchedVia: "merchant-selected",
            },
            lineTotal: Number((prod.selling_price * item.quantity).toFixed(2)),
          };
        }
      }
      return item;
    });
  }, [parsedOrder.items, overrideProductByItemId, products]);

  const effectiveCustomerId =
    overrideCustomerId !== null
      ? overrideCustomerId
      : parsedOrder.customer.matched?.customerId ?? "";

  const effectivePaymentMode =
    selectedPaymentMode ?? parsedOrder.paymentModeHint;

  const matchedItemsOnly = resolvedItems.filter(
    (item): item is ParsedVoiceItem & { selectedProduct: NonNullable<ParsedVoiceItem["selectedProduct"]> } =>
      item.status === "matched" && item.selectedProduct !== null,
  );

  const hasUnresolvedItems = resolvedItems.some(
    (item) => item.status !== "matched" || !item.selectedProduct,
  );

  const runningTotal = useMemo(
    () =>
      Number(
        matchedItemsOnly
          .reduce((sum, item) => sum + item.lineTotal, 0)
          .toFixed(2),
      ),
    [matchedItemsOnly],
  );

  function startSpeechCapture(mode: "order" | "payment") {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Recognition) {
      setSpeechError(
        "SpeechRecognition unavailable on this browser — type or tap a sample voice order below.",
      );
      return;
    }

    const rec = new Recognition();
    rec.lang = speechLang;
    rec.interimResults = true;
    rec.maxAlternatives = 2;
    setSpeechError(null);
    if (mode === "order") {
      setIsListening(true);
    } else {
      setPaymentPromptListening(true);
    }

    const timeout = setTimeout(() => {
      try {
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }, 10_000);

    rec.onresult = (event) => {
      const latestIdx = event.results.length - 1;
      const text = event.results?.[latestIdx]?.[0]?.transcript ?? "";
      if (!text) return;
      if (mode === "order") {
        setTranscript(text);
        setOverrideProductByItemId({});
        setOverrideCustomerId(null);
      } else {
        const hint = detectVoicePaymentMode(text);
        if (hint) {
          setSelectedPaymentMode(hint);
        } else {
          setSpeechError(`Could not detect payment mode from "${text}". Tap Cash, UPI, or Khata.`);
        }
      }
    };
    rec.onerror = () => {
      clearTimeout(timeout);
      setIsListening(false);
      setPaymentPromptListening(false);
      setSpeechError(
        "Microphone capture timed out or was blocked — use text input below.",
      );
    };
    rec.onend = () => {
      clearTimeout(timeout);
      setIsListening(false);
      setPaymentPromptListening(false);
    };

    try {
      rec.start();
    } catch {
      clearTimeout(timeout);
      setIsListening(false);
      setPaymentPromptListening(false);
      setSpeechError("Unable to start microphone — use text input below.");
    }
  }

  function handleConfirm() {
    if (matchedItemsOnly.length === 0) return;
    onConfirmToCheckout({
      items: matchedItemsOnly.map((i) => ({
        productId: i.selectedProduct.productId,
        quantityBaseUnits: i.quantity,
      })),
      customerId: effectiveCustomerId || null,
      paymentMode: effectivePaymentMode,
    });
  }

  function handleEdit() {
    if (matchedItemsOnly.length === 0) return;
    onTransferToEdit({
      items: matchedItemsOnly.map((i) => ({
        productId: i.selectedProduct.productId,
        quantityBaseUnits: i.quantity,
      })),
      customerId: effectiveCustomerId || null,
    });
  }

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={dict.voiceCheckout.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl border border-black/[0.08] bg-surface shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border-warm px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-foreground">
                {dict.voiceCheckout.title}
              </h2>
              <Badge variant="saffron">Draft Only</Badge>
            </div>
            <p className="text-xs text-ink-secondary">
              {dict.voiceCheckout.subtitle}
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            {dict.voiceCheckout.cancelCta}
          </Button>
        </div>

        <div className="space-y-4 p-5">
          {/* Language & Live Mic Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {(
                [
                  { code: "mr-IN", label: "मराठी" },
                  { code: "hi-IN", label: "हिन्दी" },
                  { code: "en-IN", label: "English" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setSpeechLang(opt.code)}
                  className={`min-h-9 border px-3 py-1 text-xs font-semibold ${
                    speechLang === opt.code
                      ? "border-saffron bg-saffron text-white"
                      : "border-border-warm bg-sandstone/40 text-foreground hover:bg-sandstone"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              size="sm"
              variant={isListening ? "danger" : "primary"}
              onClick={() => startSpeechCapture("order")}
            >
              {isListening ? "Listening..." : dict.voiceCheckout.micCta}
            </Button>
          </div>

          {/* Real-time Transcript / Text Fallback Input */}
          <div className="space-y-1.5">
            <Label htmlFor="voice-transcript-input">
              {dict.voiceCheckout.transcriptLabel}
            </Label>
            <Input
              id="voice-transcript-input"
              placeholder="e.g. रमेशला दोन दूध, एक किलो साखर, आणि तीन पार्ले जी द्या"
              value={transcript}
              onChange={(e) => {
                setTranscript(e.target.value);
                setOverrideProductByItemId({});
                setOverrideCustomerId(null);
              }}
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {SAMPLE_VOICE_TRANSCRIPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setTranscript(sample);
                    setOverrideProductByItemId({});
                    setOverrideCustomerId(null);
                  }}
                  className="min-h-8 border border-border-warm bg-sandstone/45 px-2.5 py-1 text-[11px] text-ink-secondary hover:border-border-strong hover:text-foreground text-left"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>

          {speechError ? <Alert variant="warning">{speechError}</Alert> : null}

          {/* Customer Auto-Detection + Ambiguity Dropdown */}
          <div className="border border-border-warm bg-sandstone/30 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                {dict.voiceCheckout.customerLabel}
              </span>
              {parsedOrder.customer.ambiguous ? (
                <Badge variant="amber">⚠ Select Customer</Badge>
              ) : parsedOrder.customer.matched ? (
                <Badge variant="forest">
                  ✓ {Math.round(parsedOrder.customer.confidence * 100)}% match
                </Badge>
              ) : (
                <Badge variant="neutral">Walk-in / Optional</Badge>
              )}
            </div>

            <select
              aria-label="Voice checkout customer"
              value={effectiveCustomerId}
              onChange={(e) => setOverrideCustomerId(e.target.value)}
              className="min-h-11 w-full border border-border-strong bg-input px-3 text-sm text-foreground"
            >
              <option value="">Walk-in customer (no Khata)</option>
              {(parsedOrder.customer.candidates.length > 0
                ? parsedOrder.customer.candidates.map((c) => ({
                    id: c.customerId,
                    display_name: `${c.displayName} (${Math.round(c.confidence * 100)}%)`,
                  }))
                : customers
              ).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
            </select>
          </div>

          {/* Parsed Items Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-foreground">
                Parsed Order Lines ({resolvedItems.length})
              </span>
              <span className="tabular-inr font-bold text-foreground">
                Catalog Total: {formatINR(runningTotal)}
              </span>
            </div>

            {resolvedItems.length === 0 ? (
              <p className="border border-border-warm bg-sandstone/20 p-3 text-xs text-ink-muted">
                Speak or type an order above to stage line items from your local
                catalog.
              </p>
            ) : (
              <div className="divide-y divide-border-warm rounded-2xl border border-border-warm">
                {resolvedItems.map((item) => {
                  const matchedProd = item.selectedProduct
                    ? products.find((p) => p.id === item.selectedProduct!.productId)
                    : undefined;
                  return (
                  <div key={item.id} className="p-3 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2.5">
                      {matchedProd ? (
                        <ProductImageTile
                          size="drawer"
                          name={matchedProd.name}
                          imageUrl={resolveProductImageUrl(matchedProd)}
                          categoryEmoji={getProductCategoryEmoji(matchedProd.categoryName)}
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        {item.status === "matched" && item.selectedProduct ? (
                          <p className="font-semibold text-foreground">
                            <span className="text-forest mr-1">✓</span>
                            {item.selectedProduct.productName} × {item.quantity}{" "}
                            {item.selectedProduct.baseUnitLabel}
                          </p>
                        ) : (
                          <p className="font-semibold text-amber-ink">
                            ⚠ Ambiguous / Unmatched: &ldquo;{item.rawSegment}&rdquo;
                          </p>
                        )}
                        <p className="text-[11px] text-ink-muted">
                          Spoken: &ldquo;{item.rawSegment}&rdquo; · Qty {item.quantity}
                          {item.unitHint ? ` (${item.unitHint})` : ""}
                        </p>
                      </div>
                      <span className="tabular-inr font-bold text-foreground shrink-0">
                        {item.selectedProduct
                          ? formatINR(item.lineTotal)
                          : "—"}
                      </span>
                    </div>

                    {(item.status !== "matched" || item.candidates.length > 1) ? (
                      <select
                        aria-label={`Select product for ${item.rawSegment}`}
                        value={item.selectedProduct?.productId ?? ""}
                        onChange={(e) =>
                          setOverrideProductByItemId((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        className="min-h-10 w-full border border-amber-status bg-amber-soft/20 px-2.5 text-xs text-foreground"
                      >
                        <option value="">Choose matching product...</option>
                        {(item.candidates.length > 0
                          ? item.candidates.map((c) => ({
                              id: c.productId,
                              name: `${c.productName} (₹${c.sellingPrice}/${c.baseUnitLabel})`,
                            }))
                          : products.map((p) => ({
                              id: p.id,
                              name: `${p.name} (₹${p.selling_price}/${p.base_unit_label})`,
                            }))
                        ).map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.name}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Optional Voice Payment Mode Confirmation ("कॅश, UPI, की खात्यावर?") */}
          <div className="border border-border-warm bg-sandstone/30 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                कॅश, UPI, की खात्यावर? (Payment Mode)
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => startSpeechCapture("payment")}
              >
                {paymentPromptListening ? "Listening..." : "Speak Mode"}
              </Button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(["CASH", "UPI", "KHATA", "SPLIT"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSelectedPaymentMode(mode)}
                  className={`min-h-9 border px-2 py-1 text-xs font-semibold ${
                    effectivePaymentMode === mode
                      ? "border-saffron bg-saffron text-white"
                      : "border-border-warm bg-surface text-foreground hover:bg-sandstone"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-ink-muted">
            Prices are locked from your local catalog. Confirming moves this draft
            into QuickSale checkout—nothing is posted until you tap final confirmation.
          </p>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={matchedItemsOnly.length === 0}
              onClick={handleEdit}
            >
              {dict.voiceCheckout.editCta}
            </Button>
            <Button
              type="button"
              variant="primary"
              className="flex-1"
              disabled={matchedItemsOnly.length === 0 || hasUnresolvedItems}
              onClick={handleConfirm}
            >
              {dict.voiceCheckout.confirmCta}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
