"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Input } from "@/components/ui";
import { DEMO_UPDATED_EVENT, emitDemoSnapshotUpdated } from "@/components/layout/demo-mode-bar";
import {
  parseBilingualSaathiAction,
  type StagedSaathiAction,
} from "@/features/copilot/action-parser";
import type {
  CopilotCandidate,
  CopilotQueryResponse,
} from "@/features/copilot/types";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CustomerRecord } from "@/features/khata/types";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  applyDemoCounterSale,
  applyDemoKhataPayment,
  ensureJudgeDemoSnapshot,
  readStoreSnapshot,
  writeStoreSnapshot,
} from "@/lib/offline/store-cache";
import {
  enqueueSyncMutation,
  flushSyncQueue,
} from "@/lib/offline/sync-queue";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface SaathiPanelProps {
  storeId: string;
  language: SupportedLanguage;
}

const ACTION_SAMPLES: Record<SupportedLanguage, string[]> = {
  en: [
    "2 Amul Taaza Milk cash",
    "Ramesh Patil 200 UPI jama",
    "Check FEFO Amul Taaza Milk",
  ],
  mr: [
    "२ अमूल ताजा दूध कॅश बिल",
    "Ramesh Patil 200 UPI जमा",
    "Amul Taaza Milk एक्सपायरी चेक कर",
  ],
  hi: [
    "2 Amul Taaza Milk cash",
    "Ramesh Patil 200 UPI jama",
    "Check FEFO Amul Taaza Milk",
  ],
};

export default function SaathiPanel({ storeId, language }: SaathiPanelProps) {
  const dict = getDictionary(language);
  const isDemo = storeId === DEMO_STORE_ID;

  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<CopilotQueryResponse | null>(null);

  const [products, setProducts] = useState<ProductCatalogItem[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);

  // Undoable staged action state (4s countdown before committing)
  const [stagedAction, setStagedAction] = useState<StagedSaathiAction | null>(null);
  const [countdownSec, setCountdownSec] = useState(0);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function loadLocalContext() {
    const snap =
      (await readStoreSnapshot(storeId)) ??
      (isDemo ? await ensureJudgeDemoSnapshot() : null);
    if (snap) {
      setProducts(snap.products);
      setCustomers(snap.customers);
    }
  }

  useEffect(() => {
    let active = true;
    const syncLocal = async () => {
      const snap =
        (await readStoreSnapshot(storeId)) ??
        (isDemo ? await ensureJudgeDemoSnapshot() : null);
      if (active && snap) {
        setProducts(snap.products);
        setCustomers(snap.customers);
      }
    };
    void syncLocal();
    const handler = () => void syncLocal();
    window.addEventListener(DEMO_UPDATED_EVENT, handler);
    return () => {
      active = false;
      window.removeEventListener(DEMO_UPDATED_EVENT, handler);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [storeId, isDemo]);

  function cancelStagedAction() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setStagedAction(null);
    setCountdownSec(0);
    setActionToast("Action undone — zero ledger changes made.");
  }

  async function commitStagedAction(action: StagedSaathiAction) {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setStagedAction(null);
    setCountdownSec(0);

    if (action.actionType === "CHECK_FEFO" && action.checkFefo) {
      setActionToast(
        `FEFO verified for ${action.checkFefo.productName}: ${action.checkFefo.batches[0]?.batchCode ?? "DEFAULT"} goes first.`,
      );
      return;
    }

    const idempotencyKey = crypto.randomUUID();
    const snap =
      (await readStoreSnapshot(storeId)) ??
      (isDemo ? await ensureJudgeDemoSnapshot() : null);

    if (action.actionType === "ADD_SALE" && action.addSale) {
      const payload = {
        productId: action.addSale.productId,
        productName: action.addSale.productName,
        baseUnitLabel: action.addSale.baseUnitLabel,
        unitPrice: action.addSale.unitPrice,
        quantityBaseUnits: action.addSale.quantityBaseUnits,
        paymentMode: action.addSale.paymentMode,
        upiMarkedReceived: action.addSale.paymentMode === "UPI",
        customerId: action.addSale.customerId,
        customerName: action.addSale.customerName,
        saleNumber: `GF-SAATHI-${idempotencyKey.slice(0, 4).toUpperCase()}`,
      };

      enqueueSyncMutation({
        storeId,
        kind: "COUNTER_SALE",
        payload,
        idempotencyKey,
      });

      if (snap && isDemo) {
        const applied = applyDemoCounterSale(snap, {
          ...payload,
          idempotencyKey,
        });
        await writeStoreSnapshot(applied.snapshot);
        await flushSyncQueue(
          storeId,
          async () => ({ ok: true, statusCode: 200 }),
          idempotencyKey,
        );
        emitDemoSnapshotUpdated();
        await loadLocalContext();
      } else if (!isDemo) {
        await flushSyncQueue(
          storeId,
          async () => {
            const res = await fetch(`/api/stores/${storeId}/counter-sales`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                items: [
                  {
                    productId: payload.productId,
                    quantityBaseUnits: payload.quantityBaseUnits,
                  },
                ],
                paymentMode: payload.paymentMode,
                upiMarkedReceived: payload.upiMarkedReceived,
                customerId: payload.customerId,
                discountTotal: 0,
                idempotencyKey,
              }),
            });
            return { ok: res.ok, statusCode: res.status };
          },
          idempotencyKey,
        );
      }

      setActionToast(`Committed: ${action.summary}`);
      return;
    }

    if (action.actionType === "RECORD_PAYMENT" && action.recordPayment) {
      const payload = {
        customerId: action.recordPayment.customerId,
        customerName: action.recordPayment.customerName,
        amount: action.recordPayment.amount,
        paymentMethod: action.recordPayment.paymentMethod,
        note: "Recorded via Galla Saathi",
      };

      enqueueSyncMutation({
        storeId,
        kind: "KHATA_PAYMENT",
        payload,
        idempotencyKey,
      });

      if (snap && isDemo) {
        const applied = applyDemoKhataPayment(snap, {
          ...payload,
          idempotencyKey,
        });
        await writeStoreSnapshot(applied.snapshot);
        await flushSyncQueue(
          storeId,
          async () => ({ ok: true, statusCode: 200 }),
          idempotencyKey,
        );
        emitDemoSnapshotUpdated();
        await loadLocalContext();
      } else if (!isDemo) {
        await flushSyncQueue(
          storeId,
          async () => {
            const res = await fetch(
              `/api/stores/${storeId}/customers/${payload.customerId}/khata-entries`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  entryType: "PAYMENT_RECEIVED",
                  amount: payload.amount,
                  paymentMethod: payload.paymentMethod,
                  note: payload.note,
                  idempotencyKey,
                }),
              },
            );
            return { ok: res.ok, statusCode: res.status };
          },
          idempotencyKey,
        );
      }

      setActionToast(`Committed: ${action.summary}`);
    }
  }

  function stageActionWithCountdown(action: StagedSaathiAction) {
    if (timerRef.current) clearInterval(timerRef.current);
    setStagedAction(action);
    setActionToast(null);
    if (action.actionType === "CHECK_FEFO") {
      setCountdownSec(0);
      return;
    }
    setCountdownSec(4);
    let remaining = 4;
    timerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (timerRef.current) clearInterval(timerRef.current);
        timerRef.current = null;
        void commitStagedAction(action);
      } else {
        setCountdownSec(remaining);
      }
    }, 1000);
  }

  async function submitQuery(text: string, selectedProductId?: string) {
    const trimmed = text.trim();
    if (!trimmed) return;

    setErrorMessage(null);
    setActionToast(null);

    // First check structured bilingual actions (staged locally with 4s Undo toast)
    if (!selectedProductId && products.length > 0) {
      const parsedAction = parseBilingualSaathiAction(trimmed, {
        products,
        customers,
      });
      if (parsedAction.matched && parsedAction.action) {
        stageActionWithCountdown(parsedAction.action);
        return;
      }
      if (parsedAction.ambiguousReason) {
        setErrorMessage(parsedAction.ambiguousReason);
        return;
      }
    }

    // In Demo Mode / offline, answer read-only health/sales queries locally without network dependency
    if (isDemo || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const snap =
        (await readStoreSnapshot(storeId)) ??
        (isDemo ? await ensureJudgeDemoSnapshot() : null);
      if (snap) {
        const lower = trimmed.toLowerCase();
        if (/sale|bikri|vikri|विक्री|बिक्री/.test(lower)) {
          const total = snap.sales.reduce((s, r) => s + r.grand_total, 0);
          setResult({
            status: "ANSWERED",
            detectedLanguage: language,
            intent: "get_today_recorded_sales",
            toolName: "get_today_recorded_sales",
            answer: `GallaFlow-recorded sales total ${formatINR(total)} across ${snap.sales.length} bill(s).`,
            dateWindow: "Local Offline / Demo Window",
            dataTimestampIso: new Date().toISOString(),
            candidates: [],
            groundedData: { total, count: snap.sales.length },
          });
          return;
        }
        if (/expir|मुदत|एक्सपायर/.test(lower)) {
          const near = snap.products.flatMap((p) =>
            p.batches
              .filter((b) => b.expiry_date && b.quantity_on_hand > 0)
              .map((b) => `${p.name} (${b.quantity_on_hand} ${p.base_unit_label}, exp ${b.expiry_date})`),
          );
          setResult({
            status: "ANSWERED",
            detectedLanguage: language,
            intent: "get_near_expiry_batches",
            toolName: "get_near_expiry_batches",
            answer: `Tracked expiry batches: ${near.slice(0, 4).join(" · ")}.`,
            dateWindow: "Next 14 days",
            dataTimestampIso: new Date().toISOString(),
            candidates: [],
            groundedData: null,
          });
          return;
        }
        const low = snap.products.filter(
          (p) =>
            p.reorder_level !== null &&
            p.quantityAvailableBaseUnits <= p.reorder_level,
        );
        setResult({
          status: "ANSWERED",
          detectedLanguage: language,
          intent: "get_low_stock_products",
          toolName: "get_low_stock_products",
          answer:
            low.length > 0
              ? `Low stock alert: ${low.map((p) => `${p.name} (${p.quantityAvailableBaseUnits} ${p.base_unit_label})`).join(", ")}.`
              : "All priority SKUs are above reorder level.",
          dateWindow: "Live Local Cache",
          dataTimestampIso: new Date().toISOString(),
          candidates: [],
          groundedData: null,
        });
        return;
      }
    }

    setIsLoading(true);
    try {
      const res = await fetch(`/api/stores/${storeId}/copilot/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          languageHint: language,
          selectedProductId,
        }),
      });

      const json = (await res.json()) as {
        ok: boolean;
        data?: CopilotQueryResponse;
        error?: { message?: string };
      };

      if (!res.ok || !json.ok || !json.data) {
        setErrorMessage(
          json.error?.message ?? "Unable to reach Galla Saathi.",
        );
        return;
      }

      setResult(json.data);
    } catch {
      setErrorMessage("Network error while querying Galla Saathi.");
    } finally {
      setIsLoading(false);
    }
  }

  function handleVoiceCapture() {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      setErrorMessage(
        "Voice recognition unavailable in this browser — type your Marathi or English command below.",
      );
      return;
    }

    const recognition = new RecognitionCtor();
    recognition.lang = language === "mr" ? "mr-IN" : language === "hi" ? "hi-IN" : "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setIsListening(true);
    setErrorMessage(null);

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setQuery(transcript);
        void submitQuery(transcript);
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
      setErrorMessage("Voice capture cancelled or failed. Use text input.");
    };
    recognition.onend = () => {
      setIsListening(false);
    };
    recognition.start();
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuery(query);
  }

  function handleSelectCandidate(candidate: CopilotCandidate) {
    void submitQuery(query || candidate.productName, candidate.productId);
  }

  return (
    <div lang={language} className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
          Quick Read-Only &amp; Undoable Actions
        </p>
        <div className="flex flex-wrap gap-1.5">
          {[...ACTION_SAMPLES[language], ...dict.insights.saathiSamplePrompts].map(
            (sample) => (
              <button
                key={sample}
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setQuery(sample);
                  void submitQuery(sample);
                }}
                className="min-h-9 border border-border-warm bg-sandstone/70 px-3 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-border-strong hover:bg-sandstone-deep hover:text-foreground"
              >
                {sample}
              </button>
            ),
          )}
        </div>
      </div>

      <form onSubmit={handleFormSubmit} className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label={dict.insights.saathiTitle}
          placeholder={dict.insights.saathiPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="flex gap-2 shrink-0">
          <Button
            type="button"
            variant={isListening ? "danger" : "outline"}
            onClick={handleVoiceCapture}
            title="Speak Marathi or English command"
          >
            {isListening ? "Listening..." : "Mic"}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={isLoading || !query.trim()}
          >
            {isLoading ? "..." : dict.insights.saathiAskCta}
          </Button>
        </div>
      </form>

      {stagedAction ? (
        <div
          role="status"
          className="border-2 border-saffron bg-saffron-soft/45 p-3.5 text-sm space-y-2.5 animate-gf-enter"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="saffron">{stagedAction.actionType}</Badge>
              {countdownSec > 0 ? (
                <Badge variant="amber" className="tabular-inr">
                  Auto-confirm in {countdownSec}s
                </Badge>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="danger"
                onClick={cancelStagedAction}
              >
                Undo
              </Button>
              {stagedAction.actionType !== "CHECK_FEFO" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void commitStagedAction(stagedAction)}
                >
                  Confirm Now
                </Button>
              ) : null}
            </div>
          </div>

          <p className="font-semibold text-foreground">{stagedAction.summary}</p>

          {stagedAction.checkFefo ? (
            <div className="divide-y divide-border-warm border border-border-warm bg-surface text-xs">
              {stagedAction.checkFefo.batches.map((b, idx) => (
                <div
                  key={b.batchId}
                  className="flex items-center justify-between px-3 py-2"
                >
                  <span>
                    #{idx + 1} · {b.batchCode ?? b.batchKind}{" "}
                    {b.expiryDate ? `(exp ${b.expiryDate})` : "(no expiry)"}
                  </span>
                  <span className="tabular-inr font-semibold text-forest">
                    {formatBaseQuantity(
                      b.quantityOnHand,
                      stagedAction.checkFefo!.baseUnitLabel,
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {actionToast ? <Alert variant="success">{actionToast}</Alert> : null}
      {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

      {result ? (
        <div
          lang={result.detectedLanguage}
          className="border border-border-strong bg-sandstone/60 p-4 space-y-3 text-sm animate-gf-enter"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={
                  result.status === "ANSWERED"
                    ? "forest"
                    : result.status === "AMBIGUOUS"
                      ? "amber"
                      : "neutral"
                }
              >
                {result.status}
              </Badge>
              {result.toolName ? (
                <Badge variant="saffron">{result.toolName}</Badge>
              ) : null}
              <Badge variant="neutral">Read-Only</Badge>
            </div>
            <span className="text-xs text-ink-muted">{result.dateWindow}</span>
          </div>

          <p className="text-foreground leading-relaxed">{result.answer}</p>

          {result.status === "AMBIGUOUS" && result.candidates.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {result.candidates.map((candidate) => (
                <Button
                  key={candidate.productId}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleSelectCandidate(candidate)}
                >
                  {candidate.productName} (
                  {formatBaseQuantity(
                    candidate.quantityAvailableBaseUnits,
                    candidate.baseUnitLabel,
                  )}
                  )
                </Button>
              ))}
            </div>
          ) : null}

          <p className="tabular-inr text-[11px] text-ink-muted">
            Timestamp:{" "}
            {new Date(result.dataTimestampIso).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}
          </p>
        </div>
      ) : null}
    </div>
  );
}
