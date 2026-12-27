"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { VoiceCheckoutItemTransfer } from "@/components/voice-checkout/voice-checkout-sheet";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSalePaymentMode } from "@/features/counter-sales/types";
import type { CustomerRecord } from "@/features/khata/types";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { ensureJudgeDemoSnapshot, readStoreSnapshot } from "@/lib/offline/store-cache";

const LazyVoiceCheckoutSheet = dynamic(
  () => import("@/components/voice-checkout/voice-checkout-sheet"),
  { ssr: false },
);

export const PENDING_VOICE_DRAFT_PREFIX = "gallaflow_pending_voice_draft_v1:";

export interface PendingVoiceDraftPayload {
  items: VoiceCheckoutItemTransfer[];
  customerId: string | null;
  paymentMode: CounterSalePaymentMode | null;
  createdAtIso: string;
}

export function DashboardVoiceHero({
  storeId,
  language,
  initialProducts,
  initialCustomers,
}: {
  storeId: string;
  language: SupportedLanguage;
  initialProducts: ProductCatalogItem[];
  initialCustomers: CustomerRecord[];
}) {
  const router = useRouter();
  const dict = getDictionary(language);
  const demoActive = storeId === DEMO_STORE_ID;

  const [voiceOpen, setVoiceOpen] = useState(false);
  const [products, setProducts] = useState<ProductCatalogItem[]>(initialProducts);
  const [customers, setCustomers] = useState<CustomerRecord[]>(initialCustomers);

  useEffect(() => {
    let active = true;
    if (!voiceOpen) return;
    const syncLocal = async () => {
      const snap = demoActive
        ? await ensureJudgeDemoSnapshot()
        : await readStoreSnapshot(storeId);
      if (!active || !snap) return;
      setProducts(snap.products);
      setCustomers(snap.customers);
    };
    void syncLocal();
    return () => {
      active = false;
    };
  }, [voiceOpen, demoActive, storeId]);

  function routeToQuickSaleWithDraft(payload: PendingVoiceDraftPayload) {
    try {
      window.sessionStorage.setItem(
        `${PENDING_VOICE_DRAFT_PREFIX}${storeId}`,
        JSON.stringify(payload),
      );
    } catch {
      // Ignore storage failures
    }
    setVoiceOpen(false);
    router.push(
      demoActive ? "/quick-sale?demo=1&voiceDraft=1" : "/quick-sale?voiceDraft=1",
    );
  }

  return (
    <>
      <div className="animate-enter-1 surface-tint-mint relative overflow-hidden rounded-2xl border p-3 shadow-[0_2px_12px_rgba(10,56,50,0.04)] sm:p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0A3832] text-lg text-white shadow-xs">
              <span aria-hidden="true">🎙️</span>
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-[family-name:var(--font-display)] text-[20px] sm:text-[24px] font-semibold leading-tight text-[#07211D] dark:text-foreground">
                  {dict.mobileUx.bolHeroTitle}
                </h2>
                <span className="hidden sm:inline-flex items-center rounded-full bg-[#0A3832]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0A3832] dark:text-forest-ink">
                  Voice POS
                </span>
              </div>
              <p className="truncate text-[13px] text-[#4A6964] dark:text-ink-secondary">
                Speak items in Marathi, Hindi, English
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Start Voice Bill"
            onClick={() => setVoiceOpen(true)}
            onMouseEnter={() => {
              void import("@/components/voice-checkout/voice-checkout-sheet");
            }}
            onFocus={() => {
              void import("@/components/voice-checkout/voice-checkout-sheet");
            }}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0A3832] text-lg font-bold text-white shadow-sm transition-all duration-100 ease-out hover:bg-[#062E28] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832]"
          >
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      {voiceOpen ? (
        <WorkspaceErrorBoundary fallbackTitle="Voice Checkout unavailable">
          <LazyVoiceCheckoutSheet
            open={voiceOpen}
            onClose={() => setVoiceOpen(false)}
            language={language}
            products={products}
            customers={customers}
            defaultTranscript={
              demoActive
                ? "रमेशला दोन दूध, एक किलो साखर, आणि तीन पार्ले जी द्या"
                : ""
            }
            onConfirmToCheckout={({ items, customerId, paymentMode }) => {
              routeToQuickSaleWithDraft({
                items,
                customerId,
                paymentMode,
                createdAtIso: new Date().toISOString(),
              });
            }}
            onTransferToEdit={({ items, customerId }) => {
              routeToQuickSaleWithDraft({
                items,
                customerId,
                paymentMode: null,
                createdAtIso: new Date().toISOString(),
              });
            }}
          />
        </WorkspaceErrorBoundary>
      ) : null}
    </>
  );
}
