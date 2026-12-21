export type SyncQueueStatus =
  | "Saved Offline"
  | "Syncing"
  | "Verified"
  | "Retry Needed";

export type SyncMutationKind =
  | "COUNTER_SALE"
  | "KHATA_PAYMENT"
  | "STOCK_ADJUSTMENT";

export interface SyncQueueItem {
  id: string;
  idempotency_key: string;
  storeId: string;
  kind: SyncMutationKind;
  payload: Record<string, unknown>;
  status: SyncQueueStatus;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAtMs: number;
  lastError: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  serverConfirmedAtIso: string | null;
}

export interface SyncExecutionResult {
  ok: boolean;
  statusCode?: number;
  idempotentReplay?: boolean;
  retryable?: boolean;
  errorMessage?: string;
}

export type SyncExecutor = (item: SyncQueueItem) => Promise<SyncExecutionResult>;

export interface DiagnosticsMetrics {
  queueDepth: number;
  savedOfflineCount: number;
  syncingCount: number;
  verifiedCount: number;
  retryNeededCount: number;
  needsReviewRatePct: number;
  needsReviewCount: number;
  totalInvoiceCount: number;
  p95CheckoutLatencyMs: number | null;
  sampleCount: number;
}

const QUEUE_STORAGE_PREFIX = "gallaflow_sync_queue_v1:";
const LATENCY_STORAGE_PREFIX = "gallaflow_checkout_latencies_v1:";
const SYNC_EVENT_NAME = "gallaflow:sync-queue-updated";
const MAX_LATENCY_SAMPLES = 50;
const BASE_BACKOFF_MS = 1_200;
const MAX_BACKOFF_MS = 30_000;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function emitQueueUpdate(storeId: string): void {
  if (!isBrowser()) return;
  window.dispatchEvent(new CustomEvent(SYNC_EVENT_NAME, { detail: { storeId } }));
}

export function subscribeSyncQueue(
  storeId: string,
  listener: () => void,
): () => void {
  if (!isBrowser()) return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<{ storeId?: string }>;
    if (!custom.detail?.storeId || custom.detail.storeId === storeId) {
      listener();
    }
  };
  window.addEventListener(SYNC_EVENT_NAME, handler);
  return () => window.removeEventListener(SYNC_EVENT_NAME, handler);
}

/**
 * Bounded exponential backoff with jitter:
 * base * 2^(attempt-1) * (0.75..1.25), capped at MAX_BACKOFF_MS.
 */
export function computeRetryDelayMs(
  attemptCount: number,
  randomFactor = Math.random(),
): number {
  const safeAttempt = Math.max(1, attemptCount);
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (safeAttempt - 1));
  const clampedRandom = Math.max(0, Math.min(1, randomFactor));
  const jitterMultiplier = 0.75 + clampedRandom * 0.5;
  return Math.round(Math.min(MAX_BACKOFF_MS, exp * jitterMultiplier));
}

export function readSyncQueue(storeId: string): SyncQueueItem[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(`${QUEUE_STORAGE_PREFIX}${storeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SyncQueueItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeSyncQueue(
  storeId: string,
  items: ReadonlyArray<SyncQueueItem>,
): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(
      `${QUEUE_STORAGE_PREFIX}${storeId}`,
      JSON.stringify(items),
    );
    emitQueueUpdate(storeId);
  } catch {
    // Ignore storage quota failures
  }
}

export function clearSyncQueue(storeId: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(`${QUEUE_STORAGE_PREFIX}${storeId}`);
    window.localStorage.removeItem(`${LATENCY_STORAGE_PREFIX}${storeId}`);
    emitQueueUpdate(storeId);
  } catch {
    // Ignore
  }
}

/**
 * Pure helper to enqueue a mutation idempotently by `idempotency_key`.
 * Never creates duplicate queue entries for repeated taps or retries.
 */
export function enqueueQueueItemPure(
  currentQueue: ReadonlyArray<SyncQueueItem>,
  input: {
    storeId: string;
    kind: SyncMutationKind;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    nowMs?: number;
    maxAttempts?: number;
  },
): { queue: SyncQueueItem[]; item: SyncQueueItem; deduplicated: boolean } {
  const existing = currentQueue.find(
    (q) => q.idempotency_key === input.idempotencyKey,
  );
  if (existing) {
    return {
      queue: [...currentQueue],
      item: existing,
      deduplicated: true,
    };
  }

  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const item: SyncQueueItem = {
    id: `sq-${input.idempotencyKey}`,
    idempotency_key: input.idempotencyKey,
    storeId: input.storeId,
    kind: input.kind,
    payload: input.payload,
    status: "Saved Offline",
    attemptCount: 0,
    maxAttempts: input.maxAttempts ?? 5,
    nextRetryAtMs: nowMs,
    lastError: null,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    serverConfirmedAtIso: null,
  };

  return {
    queue: [item, ...currentQueue],
    item,
    deduplicated: false,
  };
}

export function enqueueSyncMutation(input: {
  storeId: string;
  kind: SyncMutationKind;
  payload: Record<string, unknown>;
  idempotencyKey: string;
}): { item: SyncQueueItem; deduplicated: boolean } {
  const current = readSyncQueue(input.storeId);
  const { queue, item, deduplicated } = enqueueQueueItemPure(current, input);
  if (!deduplicated) {
    writeSyncQueue(input.storeId, queue);
  }
  return { item, deduplicated };
}

/**
 * Pure queue transition engine:
 * - Treats HTTP 409 idempotent replay (`idempotentReplay: true` or `statusCode === 409`) as `Verified`
 *   when the mutation was already applied under the same `idempotency_key`.
 * - Retries transient failures / timeouts with bounded exponential backoff + jitter.
 */
export async function processQueueItemsPure(
  currentQueue: ReadonlyArray<SyncQueueItem>,
  executor: SyncExecutor,
  options?: { nowMs?: number; randomFactor?: number; targetIdempotencyKey?: string },
): Promise<SyncQueueItem[]> {
  const nowMs = options?.nowMs ?? Date.now();
  const nextQueue = currentQueue.map((item) => ({ ...item }));

  for (let i = 0; i < nextQueue.length; i += 1) {
    const item = nextQueue[i];
    if (options?.targetIdempotencyKey && item.idempotency_key !== options.targetIdempotencyKey) {
      continue;
    }
    if (item.status === "Verified") continue;
    if (item.attemptCount >= item.maxAttempts) continue;
    if (item.nextRetryAtMs > nowMs && !options?.targetIdempotencyKey) continue;

    item.status = "Syncing";
    item.attemptCount += 1;
    item.updatedAtIso = new Date(nowMs).toISOString();

    let result: SyncExecutionResult;
    try {
      result = await executor(item);
    } catch (err) {
      result = {
        ok: false,
        retryable: true,
        errorMessage: err instanceof Error ? err.message : "Network timeout",
      };
    }

    const doneMs = options?.nowMs ?? Date.now();
    const doneIso = new Date(doneMs).toISOString();

    // Idempotent replay (200 replay or 409 already-processed same idempotency_key) -> Verified cleanly
    if (result.ok || result.idempotentReplay || result.statusCode === 409) {
      item.status = "Verified";
      item.lastError = null;
      item.updatedAtIso = doneIso;
      item.serverConfirmedAtIso = doneIso;
      continue;
    }

    const retryable =
      result.retryable ??
      (result.statusCode === undefined ||
        result.statusCode === 408 ||
        result.statusCode === 429 ||
        result.statusCode >= 500);

    if (retryable && item.attemptCount < item.maxAttempts) {
      const delayMs = computeRetryDelayMs(item.attemptCount, options?.randomFactor);
      item.status = "Saved Offline";
      item.nextRetryAtMs = doneMs + delayMs;
      item.lastError = result.errorMessage ?? "Transient sync failure; retry scheduled.";
      item.updatedAtIso = doneIso;
    } else {
      item.status = "Retry Needed";
      item.lastError = result.errorMessage ?? "Sync failed after retries.";
      item.updatedAtIso = doneIso;
    }
  }

  return nextQueue;
}

export async function flushSyncQueue(
  storeId: string,
  executor: SyncExecutor,
  targetIdempotencyKey?: string,
): Promise<SyncQueueItem[]> {
  const current = readSyncQueue(storeId);
  if (current.length === 0) return current;

  const markingSyncing = current.map((item) =>
    item.status !== "Verified" &&
    (!targetIdempotencyKey || item.idempotency_key === targetIdempotencyKey)
      ? { ...item, status: "Syncing" as const }
      : item,
  );
  writeSyncQueue(storeId, markingSyncing);

  const processed = await processQueueItemsPure(markingSyncing, executor, {
    targetIdempotencyKey,
  });
  writeSyncQueue(storeId, processed);
  return processed;
}

export function recordCheckoutLatencySample(
  storeId: string,
  durationMs: number,
): void {
  if (!isBrowser() || !Number.isFinite(durationMs) || durationMs < 0) return;
  try {
    const existing = readCheckoutLatencySamples(storeId);
    const next = [...existing, Math.round(durationMs * 10) / 10].slice(
      -MAX_LATENCY_SAMPLES,
    );
    window.localStorage.setItem(
      `${LATENCY_STORAGE_PREFIX}${storeId}`,
      JSON.stringify(next),
    );
    emitQueueUpdate(storeId);
  } catch {
    // Ignore
  }
}

export function readCheckoutLatencySamples(storeId: string): number[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(`${LATENCY_STORAGE_PREFIX}${storeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as number[];
    return Array.isArray(parsed) ? parsed.filter((n) => Number.isFinite(n)) : [];
  } catch {
    return [];
  }
}

export function computeP95LatencyMs(samples: ReadonlyArray<number>): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[idx] * 10) / 10;
}

export function computeDiagnosticsMetrics(input: {
  queueItems: ReadonlyArray<SyncQueueItem>;
  invoiceStatuses: ReadonlyArray<string>;
  latencySamplesMs: ReadonlyArray<number>;
}): DiagnosticsMetrics {
  const savedOfflineCount = input.queueItems.filter(
    (q) => q.status === "Saved Offline",
  ).length;
  const syncingCount = input.queueItems.filter(
    (q) => q.status === "Syncing",
  ).length;
  const verifiedCount = input.queueItems.filter(
    (q) => q.status === "Verified",
  ).length;
  const retryNeededCount = input.queueItems.filter(
    (q) => q.status === "Retry Needed",
  ).length;

  const totalInvoiceCount = input.invoiceStatuses.length;
  const needsReviewCount = input.invoiceStatuses.filter(
    (s) => s === "NEEDS_REVIEW",
  ).length;
  const needsReviewRatePct =
    totalInvoiceCount > 0
      ? Math.round((needsReviewCount / totalInvoiceCount) * 100)
      : 0;

  return {
    queueDepth: savedOfflineCount + syncingCount + retryNeededCount,
    savedOfflineCount,
    syncingCount,
    verifiedCount,
    retryNeededCount,
    needsReviewRatePct,
    needsReviewCount,
    totalInvoiceCount,
    p95CheckoutLatencyMs: computeP95LatencyMs(input.latencySamplesMs),
    sampleCount: input.latencySamplesMs.length,
  };
}
