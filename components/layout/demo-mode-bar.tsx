"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  ensureJudgeDemoSnapshot,
  isDemoModeEnabled,
  resetJudgeDemoSnapshot,
  setDemoModeEnabled,
} from "@/lib/offline/store-cache";
import {
  clearSyncQueue,
  flushSyncQueue,
  isDemoSimulatedOffline,
  readSyncQueue,
  subscribeSyncQueue,
  type SyncQueueItem,
} from "@/lib/offline/sync-queue";

const LazyDiagnosticsDrawer = dynamic(
  () => import("@/components/layout/diagnostics-drawer"),
  { ssr: false },
);

const LazySaathiPanel = dynamic(
  () => import("@/components/copilot/saathi-panel"),
  {
    ssr: false,
    loading: () => (
      <div className="border border-border-warm bg-sandstone/40 p-4 text-xs text-ink-muted">
        Loading Galla Saathi bilingual engine...
      </div>
    ),
  },
);

export const DEMO_UPDATED_EVENT = "gallaflow:demo-snapshot-updated";

export function emitDemoSnapshotUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(DEMO_UPDATED_EVENT));
  }
}

function useDemoSyncState(storeId?: string) {
  const activeStoreId = storeId || DEMO_STORE_ID;
  const [demoEnabled, setDemoEnabled] = useState(
    activeStoreId === DEMO_STORE_ID,
  );
  const [isOnline, setIsOnline] = useState(true);
  const [simOffline, setSimOffline] = useState(false);
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);

  useEffect(() => {
    const syncInitial = () => {
      setDemoEnabled(activeStoreId === DEMO_STORE_ID || isDemoModeEnabled());
      setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
      setSimOffline(
        activeStoreId === DEMO_STORE_ID && isDemoSimulatedOffline(activeStoreId),
      );
      setQueueItems(readSyncQueue(activeStoreId));
    };
    queueMicrotask(syncInitial);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    const unsubQueue = subscribeSyncQueue(activeStoreId, () => {
      setQueueItems(readSyncQueue(activeStoreId));
      setSimOffline(
        activeStoreId === DEMO_STORE_ID && isDemoSimulatedOffline(activeStoreId),
      );
    });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      unsubQueue();
    };
  }, [activeStoreId]);

  const effectiveOnline = isOnline && !simOffline;
  const pendingCount = queueItems.filter(
    (q) => q.status !== "Synced" && q.status !== "Conflict",
  ).length;
  const conflictCount = queueItems.filter((q) => q.status === "Conflict").length;

  return {
    activeStoreId,
    demoEnabled,
    setDemoEnabled,
    simOffline,
    setSimOffline,
    effectiveOnline,
    pendingCount,
    conflictCount,
  };
}

export function SyncStatusPill({ storeId }: { storeId?: string }) {
  const { effectiveOnline, pendingCount, conflictCount, simOffline } =
    useDemoSyncState(storeId);

  const isWarning = pendingCount > 0 || simOffline || !effectiveOnline;
  const label =
    conflictCount > 0
      ? `Conflict (${conflictCount})`
      : pendingCount > 0
        ? `⚡ Offline (${pendingCount})`
        : !effectiveOnline
          ? "⚡ Offline"
          : "• Synced";

  return (
    <span
      data-testid="sync-status-pill"
      className={
        conflictCount > 0
          ? "tabular-inr inline-flex shrink-0 items-center rounded-full border border-[#B3261E]/25 bg-[#FCE8E6] px-1.5 py-0.5 text-[10px] font-bold text-[#B3261E] sm:px-2.5 sm:text-xs"
          : isWarning
            ? "tabular-inr inline-flex shrink-0 items-center rounded-full border border-[#FDE68A] bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-bold text-[#92400E] sm:px-2.5 sm:text-xs"
            : "tabular-inr inline-flex shrink-0 items-center rounded-full border border-[#C2E0D7] bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-semibold text-[#0A3832] sm:px-2.5 sm:text-xs"
      }
    >
      {label}
    </span>
  );
}

export function DemoToolsMenu({
  storeId,
  language = "en",
  menuPlacement = "down",
}: {
  storeId?: string;
  language?: SupportedLanguage;
  menuPlacement?: "down" | "up";
}) {
  const router = useRouter();
  const dict = getDictionary(language);
  const {
    activeStoreId,
    demoEnabled,
    setDemoEnabled,
    setSimOffline,
    pendingCount,
    conflictCount,
  } = useDemoSyncState(storeId);

  const [menuOpen, setMenuOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [saathiOpen, setSaathiOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  async function handleToggleDemo() {
    const next = !demoEnabled;
    setDemoModeEnabled(next);
    setDemoEnabled(next);
    setMenuOpen(false);
    if (next) {
      await ensureJudgeDemoSnapshot();
      emitDemoSnapshotUpdated();
      router.push("/quick-sale?demo=1");
      router.refresh();
    } else {
      router.push("/dashboard");
      router.refresh();
    }
  }

  async function handleResetDemo() {
    setIsResetting(true);
    try {
      clearSyncQueue(DEMO_STORE_ID);
      await resetJudgeDemoSnapshot();
      setDemoModeEnabled(true);
      setDemoEnabled(true);
      setSimOffline(false);
      emitDemoSnapshotUpdated();
      setMenuOpen(false);
      router.refresh();
    } finally {
      setIsResetting(false);
    }
  }

  async function handleFlushSync() {
    await flushSyncQueue(activeStoreId, async (item) => {
      if (activeStoreId === DEMO_STORE_ID || demoEnabled) {
        return {
          ok: true,
          statusCode: 200,
          existingTransaction: {
            idempotency_key: item.idempotency_key,
            payloadFingerprint: item.payloadFingerprint,
          },
        };
      }
      return { ok: true, statusCode: 200 };
    });
  }

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          onMouseEnter={() => {
            void import("@/components/layout/diagnostics-drawer");
            void import("@/components/copilot/saathi-panel");
          }}
          aria-label="Demo & Tools"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          data-testid="demo-tools-trigger"
          className="relative inline-flex h-8 items-center gap-1.5 rounded-full px-1.5 text-[#0A3832] transition-colors hover:bg-[#E6F2EE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3832] sm:h-9 sm:px-2 dark:text-foreground dark:hover:bg-surface-hover"
        >
          <svg
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
            className="h-5 w-5 shrink-0"
          >
            <path
              d="M11.4 2.4l.4 1.6a5.8 5.8 0 011.5.9l1.5-.6 1.4 2.4-1.2 1a6 6 0 010 1.8l1.2 1-1.4 2.4-1.5-.6a5.8 5.8 0 01-1.5.9l-.4 1.6H8.6l-.4-1.6a5.8 5.8 0 01-1.5-.9l-1.5.6-1.4-2.4 1.2-1a6 6 0 010-1.8l-1.2-1 1.4-2.4 1.5.6a5.8 5.8 0 011.5-.9l.4-1.6h2.8z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <circle
              cx="10"
              cy="10"
              r="2.2"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>
          <span className="hidden xl:inline text-xs font-semibold">
            Demo &amp; Tools
          </span>
          {demoEnabled || pendingCount > 0 || conflictCount > 0 ? (
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                conflictCount > 0
                  ? "bg-[#B3261E]"
                  : demoEnabled
                    ? "bg-[#1E8E3E]"
                    : "bg-[#B06000]"
              }`}
            />
          ) : null}
        </button>

        {menuOpen ? (
          <div
            role="menu"
            aria-label="Demo & Tools menu"
            className={`absolute right-0 z-50 w-64 rounded-2xl border border-teal-900/12 bg-surface p-1.5 shadow-xl ${
              menuPlacement === "up" ? "bottom-full mb-2" : "top-full mt-2"
            }`}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleToggleDemo()}
              className="flex min-h-10 w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold text-foreground transition-colors hover:bg-[#E6F2EE]/70"
            >
              <span>Judge Demo Mode</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  demoEnabled
                    ? "bg-[#0A3832] text-white"
                    : "bg-sandstone text-ink-secondary"
                }`}
              >
                {demoEnabled ? "ON" : "OFF"}
              </span>
            </button>

            {demoEnabled ? (
              <button
                type="button"
                role="menuitem"
                disabled={isResetting}
                onClick={() => void handleResetDemo()}
                className="flex min-h-10 w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold text-foreground transition-colors hover:bg-[#E6F2EE]/70 disabled:opacity-50"
              >
                <span>{isResetting ? "Resetting..." : "Reset Demo"}</span>
                <span className="text-[11px] text-ink-muted">↺</span>
              </button>
            ) : null}

            <div className="my-1 h-px bg-teal-900/[0.08]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setSaathiOpen(true);
              }}
              className="flex min-h-10 w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold text-foreground transition-colors hover:bg-[#E6F2EE]/70"
            >
              <span>{dict.insights.saathiTitle}</span>
              <span className="text-[11px] text-[#1A73E8]">✨</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setDiagOpen(true);
              }}
              className="flex min-h-10 w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold text-foreground transition-colors hover:bg-[#E6F2EE]/70"
            >
              <span>Galla Twin Diagnostics</span>
              <span className="tabular-inr text-[11px] text-ink-muted">
                {pendingCount > 0 ? `${pendingCount} queued` : "Inspect"}
              </span>
            </button>
          </div>
        ) : null}
      </div>

      {diagOpen ? (
        <WorkspaceErrorBoundary fallbackTitle="Galla Twin diagnostics failed">
          <LazyDiagnosticsDrawer
            storeId={activeStoreId}
            open={diagOpen}
            onClose={() => setDiagOpen(false)}
            onFlushSync={handleFlushSync}
          />
        </WorkspaceErrorBoundary>
      ) : null}

      {saathiOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={dict.insights.saathiTitle}
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
              onClick={() => setSaathiOpen(false)}
            >
              <Card
                className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-t-3xl rounded-b-none border-black/[0.08] sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle>{dict.insights.saathiTitle}</CardTitle>
                    <button
                      type="button"
                      onClick={() => setSaathiOpen(false)}
                      className="min-h-9 rounded-full border border-teal-900/15 bg-white px-3 text-xs font-semibold text-[#07211D]"
                    >
                      Close
                    </button>
                  </div>
                </CardHeader>
                <CardContent>
                  <WorkspaceErrorBoundary fallbackTitle="Galla Saathi unavailable">
                    <LazySaathiPanel
                      storeId={activeStoreId}
                      language={language}
                    />
                  </WorkspaceErrorBoundary>
                </CardContent>
              </Card>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function DemoModeBar({
  storeId,
  language = "en",
  menuPlacement = "down",
}: {
  storeId?: string;
  language?: SupportedLanguage;
  menuPlacement?: "down" | "up";
}) {
  return (
    <div className="flex items-center gap-1.5">
      <SyncStatusPill storeId={storeId} />
      <DemoToolsMenu
        storeId={storeId}
        language={language}
        menuPlacement={menuPlacement}
      />
    </div>
  );
}
