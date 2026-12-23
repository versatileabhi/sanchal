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
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#A3D139] via-[#88C62A] to-[#74B816] p-6 text-zinc-900 shadow-[0_8px_30px_rgba(136,198,42,0.22)]">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-1 text-xs font-semibold text-white backdrop-blur-xs">
              <span aria-hidden="true">🎙️</span>
              <span>Voice Billing · {dict.mobileUx.bolHeroTitle}</span>
            </span>
            <div className="space-y-1">
              <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                Create Bill in Seconds using Voice
              </h2>
              <p className="devanagari-plus2 text-sm font-medium text-zinc-900/85">
                {dict.mobileUx.bolHeroSubtitle}
              </p>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setVoiceOpen(true)}
                onMouseEnter={() => {
                  void import("@/components/voice-checkout/voice-checkout-sheet");
                }}
                onFocus={() => {
                  void import("@/components/voice-checkout/voice-checkout-sheet");
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#181A20] px-5 py-2.5 text-sm font-semibold text-white shadow-md transition-transform hover:bg-[#111827] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2"
              >
                <span>Start Voice Bill</span>
                <span aria-hidden="true">↗</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            aria-label="Open Bol Ke Bill Voice Checkout"
            onClick={() => setVoiceOpen(true)}
            className="hidden sm:flex h-24 w-24 shrink-0 items-center justify-center rounded-full border border-white/40 bg-white/30 text-zinc-900 shadow-inner backdrop-blur-xs transition-transform hover:scale-105 active:scale-95"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-10 w-10"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10a7 7 0 0 0 14 0" />
              <line x1="12" y1="19" x2="12" y2="22" />
              <line x1="8" y1="22" x2="16" y2="22" />
            </svg>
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
