"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  PENDING_VOICE_DRAFT_PREFIX,
  type PendingVoiceDraftPayload,
} from "@/components/dashboard/dashboard-voice-hero";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CustomerRecord } from "@/features/khata/types";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import type { SupportedLanguage } from "@/lib/i18n/types";

const LazyVoiceCheckoutSheet = dynamic(
  () => import("@/components/voice-checkout/voice-checkout-sheet"),
  { ssr: false },
);

const LazyDiagnosticsDrawer = dynamic(
  () => import("@/components/layout/diagnostics-drawer"),
  { ssr: false },
);

export function QuickAccessGrid({
  storeId,
  language,
  products,
  customers,
}: {
  storeId: string;
  language: SupportedLanguage;
  products: ProductCatalogItem[];
  customers: CustomerRecord[];
}) {
  const router = useRouter();
  const demoActive = storeId === DEMO_STORE_ID;
  const suffix = demoActive ? "?demo=1" : "";

  const [voiceOpen, setVoiceOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);

  function routeToQuickSaleWithDraft(payload: PendingVoiceDraftPayload) {
    try {
      window.sessionStorage.setItem(
        `${PENDING_VOICE_DRAFT_PREFIX}${storeId}`,
        JSON.stringify(payload),
      );
    } catch {
      // Ignore
    }
    setVoiceOpen(false);
    router.push(
      demoActive ? "/quick-sale?demo=1&voiceDraft=1" : "/quick-sale?voiceDraft=1",
    );
  }

  return (
    <section aria-label="Quick Access" className="animate-enter-3 space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#4A6964]">
          Quick Access
        </h2>
        <Link
          href={`/quick-sale${suffix}`}
          className="text-[11px] font-semibold text-[#0A3832] hover:underline"
        >
          Open POS →
        </Link>
      </div>

      <div className="grid grid-cols-4 gap-2 rounded-2xl border border-teal-900/[0.06] bg-white px-2 py-2.5 shadow-[0_4px_20px_rgba(10,56,50,0.04)]">
        <button
          type="button"
          onClick={() => setVoiceOpen(true)}
          className="flex flex-col items-center gap-1.5 transition-transform duration-100 ease-out active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832]"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E6F2EE] text-[#0A3832]">
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10a7 7 0 0 0 14 0" />
              <line x1="12" y1="19" x2="12" y2="22" />
              <line x1="8" y1="22" x2="16" y2="22" />
            </svg>
          </span>
          <span className="text-[11px] font-semibold text-[#07211D]">Voice</span>
        </button>

        <Link
          href={`/purchases${suffix}`}
          className="flex flex-col items-center gap-1.5 transition-transform duration-100 ease-out active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832]"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E6F2EE] text-[#0A3832]">
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7V5a2 2 0 012-2h2M16 3h2a2 2 0 012 2v2M20 17v2a2 2 0 01-2 2h-2M8 21H6a2 2 0 01-2-2v-2" />
              <rect x="8" y="8" width="8" height="8" rx="1" />
            </svg>
          </span>
          <span className="text-[11px] font-semibold text-[#07211D]">Scan</span>
        </Link>

        <Link
          href={`/khata${suffix}`}
          className="flex flex-col items-center gap-1.5 transition-transform duration-100 ease-out active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832]"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EEF2FF] text-[#4338CA]">
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
            </svg>
          </span>
          <span className="text-[11px] font-semibold text-[#07211D]">Khata</span>
        </Link>

        <button
          type="button"
          onClick={() => setDiagOpen(true)}
          className="flex flex-col items-center gap-1.5 transition-transform duration-100 ease-out active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832]"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF3C7] text-[#92400E]">
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="6" width="20" height="12" rx="2" />
              <circle cx="12" cy="12" r="2.5" />
            </svg>
          </span>
          <span className="text-[11px] font-semibold text-[#07211D]">Close Day</span>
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

      {diagOpen ? (
        <WorkspaceErrorBoundary fallbackTitle="Galla Twin unavailable">
          <LazyDiagnosticsDrawer
            storeId={storeId}
            open={diagOpen}
            onClose={() => setDiagOpen(false)}
            onFlushSync={async () => {}}
          />
        </WorkspaceErrorBoundary>
      ) : null}
    </section>
  );
}
