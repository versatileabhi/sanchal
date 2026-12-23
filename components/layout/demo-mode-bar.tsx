"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge, Button } from "@/components/ui";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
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

export const DEMO_UPDATED_EVENT = "gallaflow:demo-snapshot-updated";

export function emitDemoSnapshotUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(DEMO_UPDATED_EVENT));
  }
}

export function DemoModeBar({ storeId }: { storeId?: string }) {
  const router = useRouter();
  const activeStoreId = storeId || DEMO_STORE_ID;
  const [demoEnabled, setDemoEnabled] = useState(
    activeStoreId === DEMO_STORE_ID,
  );
  const [isOnline, setIsOnline] = useState(true);
  const [simOffline, setSimOffline] = useState(false);
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);
  const [diagOpen, setDiagOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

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
  const syncedCount = queueItems.filter((q) => q.status === "Synced").length;
  const conflictCount = queueItems.filter((q) => q.status === "Conflict").length;
  const syncBadgeText =
    conflictCount > 0
      ? `Conflict (${conflictCount})`
      : pendingCount > 0
        ? `Saved Offline (${pendingCount})`
        : syncedCount > 0
          ? `Synced (${syncedCount})`
          : effectiveOnline
            ? "Online · Ready"
            : simOffline
              ? "Simulated Offline"
              : "Offline Ready";

  async function handleToggleDemo() {
    const next = !demoEnabled;
    setDemoModeEnabled(next);
    setDemoEnabled(next);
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
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant={
            conflictCount > 0
              ? "danger"
              : pendingCount > 0 || simOffline
                ? "amber"
                : effectiveOnline
                  ? "forest"
                  : "neutral"
          }
          className="tabular-inr shrink-0"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              conflictCount > 0
                ? "bg-danger-status"
                : pendingCount > 0 || simOffline
                  ? "bg-amber-status"
                  : effectiveOnline
                    ? "bg-forest"
                    : "bg-ink-muted"
            }`}
          />
          {syncBadgeText}
        </Badge>

        <Button
          type="button"
          size="sm"
          variant={demoEnabled ? "secondary" : "outline"}
          onClick={() => void handleToggleDemo()}
          title="Toggle Judge Demo Mode (15 SKUs, 2 near-expiry batches, 3 Khata customers, 1 OCR bill)"
        >
          {demoEnabled ? "Judge Demo: ON" : "Judge Demo"}
        </Button>

        {demoEnabled ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isResetting}
            onClick={() => void handleResetDemo()}
          >
            {isResetting ? "Resetting..." : "Reset Demo"}
          </Button>
        ) : null}

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setDiagOpen(true)}
        >
          Diagnostics
        </Button>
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
    </>
  );
}
