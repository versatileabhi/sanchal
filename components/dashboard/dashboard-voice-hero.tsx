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
      <div className="animate-enter-1 relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#062E28] via-[#0A3832] to-[#0D4E44] p-4 text-white shadow-[0_8px_28px_rgba(6,46,40,0.2)]">
        {/* Subtle ambient glow behind hero banner */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -right-10 h-36 w-36 rounded-full bg-[#34D399]/15 blur-2xl"
        />

        <div className="relative flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#E6F2EE] backdrop-blur-xs">
              <span aria-hidden="true">🎙️</span>
              <span>Active Counter</span>
            </span>
            <h2 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-extrabold tracking-tight text-white leading-snug">
              {dict.mobileUx.bolHeroTitle}
            </h2>
            <p className="truncate text-xs sm:text-sm text-[#CDE4DD]">
              Speak items in Marathi, Hindi, English
            </p>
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
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-lg font-bold text-[#0A3832] shadow-md transition-all duration-100 ease-out hover:scale-105 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6F2EE]"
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
