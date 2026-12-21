export type SyncQueueStatus =
  | "Saved Offline"
  | "Syncing"
  | "Synced"
  | "Conflict"
  | "Retry Needed";

export type SyncMutationKind =
  | "COUNTER_SALE"
  | "KHATA_PAYMENT"
  | "STOCK_ADJUSTMENT";

export interface SyncQueueItem {
  id: string;
  idempotency_key: string;
  payloadFingerprint: string;
  storeId: string;
  kind: SyncMutationKind;
  payload: Record<string, unknown>;
  status: SyncQueueStatus;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAtMs: number;
  lastError: string | null;
  deduplicatedReplay?: boolean;
  createdAtIso: string;
  updatedAtIso: string;
  serverConfirmedAtIso: string | null;
}

export interface SyncTimelineEvent {
  id: string;
  timestampIso: string;
  phase:
    | "ENQUEUED"
    | "RETRY_SCHEDULED"
    | "DEDUPLICATED"
    | "SYNCED"
    | "CONFLICT"
    | "CONNECTIVITY";
  message: string;
  idempotencyKey?: string;
}

export interface SyncExecutionResult {
  ok: boolean;
  statusCode?: number;
  idempotentReplay?: boolean;
  /**
   * Returned by server or conflict check on HTTP 409 so Galla Twin can verify
   * the existing transaction matches this mutation's `idempotency_key` & fingerprint.
   */
  existingTransaction?: {
    idempotency_key?: string | null;
    payloadFingerprint?: string | null;
    grandTotalPaise?: number | null;
    customerId?: string | null;
    amountPaise?: number | null;
  } | null;
  retryable?: boolean;
  errorMessage?: string;
}

export type SyncExecutor = (item: SyncQueueItem) => Promise<SyncExecutionResult>;

export interface DiagnosticsMetrics {
  queueDepth: number;
  savedOfflineCount: number;
  syncingCount: number;
  syncedCount: number;
  retryCount: number;
  deduplicatedCount: number;
  unresolvedConflictsCount: number;
  retryNeededCount: number;
  lastSuccessfulSyncIso: string | null;
  needsReviewRatePct: number;
  needsReviewCount: number;
  totalInvoiceCount: number;
  p95CheckoutLatencyMs: number | null;
  sampleCount: number;
}

const DB_NAME = "gallaflow_offline_db";
const DB_VERSION = 2;
const QUEUE_OBJECT_STORE = "sync_queue";
const SNAPSHOT_STORE = "snapshots";

const QUEUE_STORAGE_PREFIX = "gallaflow_sync_queue_v2:";
const TIMELINE_STORAGE_PREFIX = "gallaflow_sync_timeline_v1:";
const LATENCY_STORAGE_PREFIX = "gallaflow_checkout_latencies_v1:";
const SIMULATED_OFFLINE_KEY = "gallaflow_demo_simulated_offline";
const SYNC_EVENT_NAME = "gallaflow:sync-queue-updated";
const MAX_LATENCY_SAMPLES = 50;
const MAX_TIMELINE_EVENTS = 40;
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
 * Deterministic payload fingerprint so HTTP 409 responses can be verified against
 * the local mutation before classifying a replay as deduplicated vs conflict.
 */
export function computeMutationFingerprint(input: {
  storeId: string;
  kind: SyncMutationKind;
  payload: Record<string, unknown>;
}): string {
  const p = input.payload;
  if (input.kind === "COUNTER_SALE") {
    const grandPaise =
      typeof p.grandTotalPaise === "number"
        ? Math.trunc(p.grandTotalPaise)
        : Math.round(
            Number(p.unitPrice ?? 0) * Number(p.quantityBaseUnits ?? 0) * 100,
          );
    const mode = String(p.paymentMode ?? "");
    const customerId = String(p.customerId ?? "");
    return `SALE|${input.storeId}|${mode}|${grandPaise}|${customerId}`;
  }
  if (input.kind === "KHATA_PAYMENT") {
    const amountPaise = Math.round(Number(p.amount ?? 0) * 100);
    const customerId = String(p.customerId ?? "");
    const method = String(p.paymentMethod ?? "");
    return `KHATA|${input.storeId}|${customerId}|${method}|${amountPaise}`;
  }
  const productId = String(p.productId ?? "");
  const batchId = String(p.batchId ?? "");
  const delta = Number(p.quantityDeltaBaseUnits ?? 0);
  return `ADJ|${input.storeId}|${productId}|${batchId}|${delta}`;
}

export function does409MatchMutation(
  item: SyncQueueItem,
  result: SyncExecutionResult,
): boolean {
  if (result.idempotentReplay && !result.existingTransaction) {
    return true;
  }
  const existing = result.existingTransaction;
  if (!existing) {
    // Never blindly mark an unverified 409 as Synced when no matching transaction proof is provided
    return false;
  }
  if (
    existing.idempotency_key &&
    existing.idempotency_key !== item.idempotency_key
  ) {
    return false;
  }
  if (
    existing.payloadFingerprint &&
    existing.payloadFingerprint !== item.payloadFingerprint
  ) {
    return false;
  }
  if (item.kind === "COUNTER_SALE" && existing.grandTotalPaise != null) {
    const expectedPaise =
      typeof item.payload.grandTotalPaise === "number"
        ? Math.trunc(item.payload.grandTotalPaise)
        : Math.round(
            Number(item.payload.unitPrice ?? 0) *
              Number(item.payload.quantityBaseUnits ?? 0) *
              100,
          );
    if (Math.trunc(existing.grandTotalPaise) !== expectedPaise) {
      return false;
    }
  }
  if (item.kind === "KHATA_PAYMENT" && existing.amountPaise != null) {
    const expectedPaise = Math.round(Number(item.payload.amount ?? 0) * 100);
    if (Math.trunc(existing.amountPaise) !== expectedPaise) {
      return false;
    }
  }
  return existing.idempotency_key === item.idempotency_key || Boolean(existing.payloadFingerprint);
}

function normalizeLegacyStatus(raw: string): SyncQueueStatus {
  if (raw === "Verified") return "Synced";
  if (
    raw === "Saved Offline" ||
    raw === "Syncing" ||
    raw === "Synced" ||
    raw === "Conflict" ||
    raw === "Retry Needed"
  ) {
    return raw;
  }
  return "Saved Offline";
}

function openQueueDb(): Promise<IDBDatabase | null> {
  if (!isBrowser() || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
          db.createObjectStore(SNAPSHOT_STORE, { keyPath: "storeId" });
        }
        if (!db.objectStoreNames.contains(QUEUE_OBJECT_STORE)) {
          const qs = db.createObjectStore(QUEUE_OBJECT_STORE, { keyPath: "id" });
          qs.createIndex("by_store", "storeId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistQueueToIndexedDb(
  storeId: string,
  items: ReadonlyArray<SyncQueueItem>,
): Promise<void> {
  const db = await openQueueDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(QUEUE_OBJECT_STORE, "readwrite");
      const store = tx.objectStore(QUEUE_OBJECT_STORE);
      const idx = store.index("by_store");
      const cursorReq = idx.openCursor(IDBKeyRange.only(storeId));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        } else {
          for (const item of items) {
            store.put(item);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export async function readSyncQueueFromIndexedDb(
  storeId: string,
): Promise<SyncQueueItem[]> {
  if (!isBrowser()) return [];
  const db = await openQueueDb();
  if (!db) return readSyncQueue(storeId);

  const items = await new Promise<SyncQueueItem[]>((resolve) => {
    try {
      const tx = db.transaction(QUEUE_OBJECT_STORE, "readonly");
      const store = tx.objectStore(QUEUE_OBJECT_STORE);
      const idx = store.index("by_store");
      const req = idx.getAll(IDBKeyRange.only(storeId));
      req.onsuccess = () => {
        const rows = (req.result as SyncQueueItem[] | undefined) ?? [];
        resolve(
          rows
            .map((r) => ({ ...r, status: normalizeLegacyStatus(r.status) }))
            .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
        );
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  db.close();
  if (items.length > 0) {
    try {
      window.localStorage.setItem(
        `${QUEUE_STORAGE_PREFIX}${storeId}`,
        JSON.stringify(items),
      );
    } catch {
      // Ignore
    }
    return items;
  }
  return readSyncQueue(storeId);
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
    return Array.isArray(parsed)
      ? parsed.map((r) => ({ ...r, status: normalizeLegacyStatus(r.status) }))
      : [];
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
  } catch {
    // Ignore storage quota failures
  }
  void persistQueueToIndexedDb(storeId, items);
  emitQueueUpdate(storeId);
}

export function readSyncTimeline(storeId: string): SyncTimelineEvent[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(`${TIMELINE_STORAGE_PREFIX}${storeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SyncTimelineEvent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendSyncTimelineEvent(
  storeId: string,
  event: Omit<SyncTimelineEvent, "id" | "timestampIso">,
): void {
  if (!isBrowser()) return;
  try {
    const current = readSyncTimeline(storeId);
    const next: SyncTimelineEvent[] = [
      {
        id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestampIso: new Date().toISOString(),
        ...event,
      },
      ...current,
    ].slice(0, MAX_TIMELINE_EVENTS);
    window.localStorage.setItem(
      `${TIMELINE_STORAGE_PREFIX}${storeId}`,
      JSON.stringify(next),
    );
    emitQueueUpdate(storeId);
  } catch {
    // Ignore
  }
}

export function isDemoSimulatedOffline(storeId: string): boolean {
  if (!isBrowser() || !storeId.startsWith("demo-")) return false;
  try {
    return window.localStorage.getItem(SIMULATED_OFFLINE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDemoSimulatedOffline(
  storeId: string,
  offline: boolean,
): void {
  if (!isBrowser() || !storeId.startsWith("demo-")) return;
  try {
    window.localStorage.setItem(SIMULATED_OFFLINE_KEY, offline ? "1" : "0");
    appendSyncTimelineEvent(storeId, {
      phase: "CONNECTIVITY",
      message: offline
        ? "Demo simulated connectivity switched to OFFLINE (IndexedDB queue holding mutations)."
        : "Demo simulated connectivity restored to ONLINE (ready to sync IndexedDB queue).",
    });
  } catch {
    // Ignore
  }
}

export function clearSyncQueue(storeId: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(`${QUEUE_STORAGE_PREFIX}${storeId}`);
    window.localStorage.removeItem(`${LATENCY_STORAGE_PREFIX}${storeId}`);
    window.localStorage.removeItem(`${TIMELINE_STORAGE_PREFIX}${storeId}`);
    if (storeId.startsWith("demo-")) {
      window.localStorage.removeItem(SIMULATED_OFFLINE_KEY);
    }
  } catch {
    // Ignore
  }
  void persistQueueToIndexedDb(storeId, []);
  emitQueueUpdate(storeId);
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
  const payloadFingerprint = computeMutationFingerprint({
    storeId: input.storeId,
    kind: input.kind,
    payload: input.payload,
  });

  const item: SyncQueueItem = {
    id: `sq-${input.idempotencyKey}`,
    idempotency_key: input.idempotencyKey,
    payloadFingerprint,
    storeId: input.storeId,
    kind: input.kind,
    payload: input.payload,
    status: "Saved Offline",
    attemptCount: 0,
    maxAttempts: input.maxAttempts ?? 5,
    nextRetryAtMs: nowMs,
    lastError: null,
    deduplicatedReplay: false,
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
    appendSyncTimelineEvent(input.storeId, {
      phase: "ENQUEUED",
      idempotencyKey: item.idempotency_key,
      message: `${item.kind} saved offline to IndexedDB queue (${item.idempotency_key.slice(0, 8)}).`,
    });
  } else {
    appendSyncTimelineEvent(input.storeId, {
      phase: "DEDUPLICATED",
      idempotencyKey: item.idempotency_key,
      message: `Duplicate ${item.kind} suppressed locally (${item.idempotency_key.slice(0, 8)}).`,
    });
  }
  return { item, deduplicated };
}

/**
 * Pure queue transition engine:
 * - Validates HTTP 409 responses against matching `idempotency_key` + `payloadFingerprint`
 *   before treating the replay as deduplicated -> `Synced`. Mismatched/unverified 409 -> `Conflict`.
 * - Retries transient failures / timeouts with bounded exponential backoff + jitter.
 */
export async function processQueueItemsPure(
  currentQueue: ReadonlyArray<SyncQueueItem>,
  executor: SyncExecutor,
  options?: {
    nowMs?: number;
    randomFactor?: number;
    targetIdempotencyKey?: string;
    onEvent?: (event: Omit<SyncTimelineEvent, "id" | "timestampIso">) => void;
  },
): Promise<SyncQueueItem[]> {
  const nowMs = options?.nowMs ?? Date.now();
  const nextQueue = currentQueue.map((item) => ({
    ...item,
    status: normalizeLegacyStatus(item.status),
  }));

  for (let i = 0; i < nextQueue.length; i += 1) {
    const item = nextQueue[i];
    if (
      options?.targetIdempotencyKey &&
      item.idempotency_key !== options.targetIdempotencyKey
    ) {
      continue;
    }
    if (item.status === "Synced" || item.status === "Conflict") continue;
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

    if (result.statusCode === 409) {
      if (does409MatchMutation(item, result)) {
        item.status = "Synced";
        item.deduplicatedReplay = true;
        item.lastError = null;
        item.updatedAtIso = doneIso;
        item.serverConfirmedAtIso = doneIso;
        options?.onEvent?.({
          phase: "DEDUPLICATED",
          idempotencyKey: item.idempotency_key,
          message: `HTTP 409 verified against matching transaction (${item.idempotency_key.slice(0, 8)}) → Synced without duplicate write.`,
        });
      } else {
        item.status = "Conflict";
        item.lastError =
          result.errorMessage ??
          "HTTP 409 conflict: server record did not match local idempotency payload.";
        item.updatedAtIso = doneIso;
        options?.onEvent?.({
          phase: "CONFLICT",
          idempotencyKey: item.idempotency_key,
          message: `Unresolved conflict on ${item.kind} (${item.idempotency_key.slice(0, 8)}): ${item.lastError}`,
        });
      }
      continue;
    }

    if (result.ok || result.idempotentReplay) {
      item.status = "Synced";
      item.deduplicatedReplay = Boolean(result.idempotentReplay);
      item.lastError = null;
      item.updatedAtIso = doneIso;
      item.serverConfirmedAtIso = doneIso;
      options?.onEvent?.({
        phase: result.idempotentReplay ? "DEDUPLICATED" : "SYNCED",
        idempotencyKey: item.idempotency_key,
        message: result.idempotentReplay
          ? `${item.kind} replayed idempotently (${item.idempotency_key.slice(0, 8)}) → Synced.`
          : `${item.kind} acknowledged by server (${item.idempotency_key.slice(0, 8)}) → Synced.`,
      });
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
      item.lastError =
        result.errorMessage ?? "Transient sync failure; retry scheduled.";
      item.updatedAtIso = doneIso;
      options?.onEvent?.({
        phase: "RETRY_SCHEDULED",
        idempotencyKey: item.idempotency_key,
        message: `Retry #${item.attemptCount} scheduled in ${delayMs}ms (${item.lastError}).`,
      });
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
  options?: { forceImmediateRetry?: boolean },
): Promise<SyncQueueItem[]> {
  const current = readSyncQueue(storeId);
  if (current.length === 0) return current;

  const markingSyncing = current.map((item) =>
    item.status !== "Synced" &&
    item.status !== "Conflict" &&
    (!targetIdempotencyKey || item.idempotency_key === targetIdempotencyKey)
      ? {
          ...item,
          status: "Syncing" as const,
          nextRetryAtMs: options?.forceImmediateRetry ? 0 : item.nextRetryAtMs,
        }
      : item,
  );
  writeSyncQueue(storeId, markingSyncing);

  const processed = await processQueueItemsPure(markingSyncing, executor, {
    targetIdempotencyKey,
    nowMs: options?.forceImmediateRetry ? Date.now() + 60_000 : Date.now(),
    onEvent: (evt) => appendSyncTimelineEvent(storeId, evt),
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
  const normalized = input.queueItems.map((q) => ({
    ...q,
    status: normalizeLegacyStatus(q.status),
  }));
  const savedOfflineCount = normalized.filter(
    (q) => q.status === "Saved Offline",
  ).length;
  const syncingCount = normalized.filter((q) => q.status === "Syncing").length;
  const syncedCount = normalized.filter((q) => q.status === "Synced").length;
  const retryNeededCount = normalized.filter(
    (q) => q.status === "Retry Needed",
  ).length;
  const unresolvedConflictsCount = normalized.filter(
    (q) => q.status === "Conflict",
  ).length;
  const deduplicatedCount = normalized.filter(
    (q) => q.deduplicatedReplay === true,
  ).length;
  const retryCount = normalized.reduce(
    (sum, q) => sum + Math.max(0, q.attemptCount - 1),
    0,
  );

  let lastSuccessfulSyncIso: string | null = null;
  for (const q of normalized) {
    if (q.status === "Synced" && q.serverConfirmedAtIso) {
      if (
        !lastSuccessfulSyncIso ||
        q.serverConfirmedAtIso > lastSuccessfulSyncIso
      ) {
        lastSuccessfulSyncIso = q.serverConfirmedAtIso;
      }
    }
  }

  const totalInvoiceCount = input.invoiceStatuses.length;
  const needsReviewCount = input.invoiceStatuses.filter(
    (s) => s === "NEEDS_REVIEW",
  ).length;
  const needsReviewRatePct =
    totalInvoiceCount > 0
      ? Math.round((needsReviewCount / totalInvoiceCount) * 100)
      : 0;

  return {
    queueDepth:
      savedOfflineCount +
      syncingCount +
      retryNeededCount +
      unresolvedConflictsCount,
    savedOfflineCount,
    syncingCount,
    syncedCount,
    retryCount,
    deduplicatedCount,
    unresolvedConflictsCount,
    retryNeededCount,
    lastSuccessfulSyncIso,
    needsReviewRatePct,
    needsReviewCount,
    totalInvoiceCount,
    p95CheckoutLatencyMs: computeP95LatencyMs(input.latencySamplesMs),
    sampleCount: input.latencySamplesMs.length,
  };
}
