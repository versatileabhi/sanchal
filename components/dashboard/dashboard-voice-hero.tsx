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
      <div>
        <button
          type="button"
          onClick={() => setVoiceOpen(true)}
          onMouseEnter={() => {
            void import("@/components/voice-checkout/voice-checkout-sheet");
          }}
          onFocus={() => {
            void import("@/components/voice-checkout/voice-checkout-sheet");
          }}
          className="flex min-h-20 w-full items-center justify-center gap-4 rounded-none border-2 border-saffron bg-saffron px-6 py-5 text-white shadow-[var(--card-shadow)] transition-colors hover:bg-saffron-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron focus-visible:ring-offset-2"
        >
          <span
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center border border-white/30 bg-white/10 text-2xl"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-7 w-7"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10a7 7 0 0 0 14 0" />
              <line x1="12" y1="19" x2="12" y2="22" />
              <line x1="8" y1="22" x2="16" y2="22" />
            </svg>
          </span>
          <span className="text-left">
            <span className="block font-[family-name:var(--font-display)] text-2xl font-bold uppercase tracking-tight">
              🎙️ {dict.mobileUx.bolHeroTitle}
            </span>
            <span className="devanagari-plus2 block text-sm font-medium text-white/95">
              {dict.mobileUx.bolHeroSubtitle}
            </span>
          </span>
        </button>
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
