"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Badge, Button } from "@/components/ui";
import { readStoreSnapshot } from "@/lib/offline/store-cache";
import {
  computeDiagnosticsMetrics,
  readCheckoutLatencySamples,
  readSyncQueue,
  subscribeSyncQueue,
  type DiagnosticsMetrics,
  type SyncQueueItem,
} from "@/lib/offline/sync-queue";

export interface DiagnosticsDrawerProps {
  storeId: string;
  open: boolean;
  onClose: () => void;
  onFlushSync?: () => Promise<void>;
}

export default function DiagnosticsDrawer({
  storeId,
  open,
  onClose,
  onFlushSync,
}: DiagnosticsDrawerProps) {
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);
  const [metrics, setMetrics] = useState<DiagnosticsMetrics>({
    queueDepth: 0,
    savedOfflineCount: 0,
    syncingCount: 0,
    verifiedCount: 0,
    retryNeededCount: 0,
    needsReviewRatePct: 0,
    needsReviewCount: 0,
    totalInvoiceCount: 0,
    p95CheckoutLatencyMs: null,
    sampleCount: 0,
  });
  const [isFlushing, setIsFlushing] = useState(false);

  async function refresh() {
    const snapshot = await readStoreSnapshot(storeId);
    const items = readSyncQueue(storeId);
    const samples = readCheckoutLatencySamples(storeId);
    const invoiceStatuses = (snapshot?.invoices ?? []).map((inv) => inv.status);
    setQueueItems(items);
    setMetrics(
      computeDiagnosticsMetrics({
        queueItems: items,
        invoiceStatuses,
        latencySamplesMs: samples,
      }),
    );
  }

  useEffect(() => {
    if (!open) return;
    let active = true;
    void readStoreSnapshot(storeId).then((snapshot) => {
      if (!active) return;
      const items = readSyncQueue(storeId);
      const samples = readCheckoutLatencySamples(storeId);
      const invoiceStatuses = (snapshot?.invoices ?? []).map((inv) => inv.status);
      setQueueItems(items);
      setMetrics(
        computeDiagnosticsMetrics({
          queueItems: items,
          invoiceStatuses,
          latencySamplesMs: samples,
        }),
      );
    });
    const unsub = subscribeSyncQueue(storeId, () => {
      void refresh();
    });
    return () => {
      active = false;
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, storeId]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sync & Telemetry Diagnostics"
      className="fixed inset-0 z-50 flex justify-end bg-black/65"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-border-strong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border-warm px-5 py-4">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-foreground">
              Sync &amp; Performance Diagnostics
            </h2>
            <p className="text-xs text-ink-muted">
              Idempotent offline queue, OCR review gate &amp; INP checkout telemetry
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="border border-border-warm bg-sandstone/40 p-3">
              <span className="block text-[11px] font-medium text-ink-muted">
                Queue Depth
              </span>
              <span className="tabular-inr mt-1 block font-[family-name:var(--font-display)] text-xl font-bold text-foreground">
                {metrics.queueDepth}
              </span>
              <span className="text-[10px] text-ink-secondary">
                {metrics.verifiedCount} verified
              </span>
            </div>

            <div className="border border-border-warm bg-sandstone/40 p-3">
              <span className="block text-[11px] font-medium text-ink-muted">
                NEEDS_REVIEW
              </span>
              <span className="tabular-inr mt-1 block font-[family-name:var(--font-display)] text-xl font-bold text-amber-ink">
                {metrics.needsReviewRatePct}%
              </span>
              <span className="tabular-inr text-[10px] text-ink-secondary">
                {metrics.needsReviewCount}/{metrics.totalInvoiceCount} bills
              </span>
            </div>

            <div className="border border-border-warm bg-sandstone/40 p-3">
              <span className="block text-[11px] font-medium text-ink-muted">
                p95 Checkout
              </span>
              <span className="tabular-inr mt-1 block font-[family-name:var(--font-display)] text-xl font-bold text-forest">
                {metrics.p95CheckoutLatencyMs !== null
                  ? `${metrics.p95CheckoutLatencyMs}ms`
                  : "—"}
              </span>
              <span className="tabular-inr text-[10px] text-ink-secondary">
                {metrics.sampleCount} tap(s)
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between border border-border-warm bg-sandstone/25 px-3.5 py-2.5 text-xs">
            <span className="font-medium text-ink-secondary">
              Offline Queue Operations ({queueItems.length})
            </span>
            {onFlushSync ? (
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={isFlushing || metrics.queueDepth === 0}
                onClick={async () => {
                  setIsFlushing(true);
                  try {
                    await onFlushSync();
                    await refresh();
                  } finally {
                    setIsFlushing(false);
                  }
                }}
              >
                {isFlushing ? "Syncing..." : "Sync Queue Now"}
              </Button>
            ) : null}
          </div>

          {queueItems.length === 0 ? (
            <p className="border border-border-warm bg-sandstone/20 p-4 text-xs text-ink-muted">
              No queued offline mutations yet. Confirm a Counter Sale or Khata
              repayment to inspect idempotency keys and sync transitions.
            </p>
          ) : (
            <div className="divide-y divide-border-warm border border-border-warm">
              {queueItems.slice(0, 20).map((item) => (
                <div key={item.id} className="space-y-1 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {item.kind}
                    </span>
                    <Badge
                      variant={
                        item.status === "Verified"
                          ? "forest"
                          : item.status === "Syncing"
                            ? "saffron"
                            : item.status === "Retry Needed"
                              ? "danger"
                              : "amber"
                      }
                    >
                      {item.status}
                    </Badge>
                  </div>
                  <p className="font-mono text-[10px] text-ink-muted truncate">
                    key: {item.idempotency_key} · attempts: {item.attemptCount}/
                    {item.maxAttempts}
                  </p>
                  {item.lastError ? (
                    <p className="text-[11px] text-danger-ink">
                      {item.lastError}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
