"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@/components/ui";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import {
  DEMO_UPDATED_EVENT,
  emitDemoSnapshotUpdated,
} from "@/components/layout/demo-mode-bar";
import { computeKhataSummary } from "@/features/khata/service";
import type {
  CustomerKhataSummary,
  CustomerRecord,
  KhataEntryRecord,
  KhataPaymentMethod,
} from "@/features/khata/types";
import { DEMO_STORE_ID, DEMO_UPI_VPA } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  applyDemoKhataPayment,
  deriveReceiptBreakdown,
  ensureJudgeDemoSnapshot,
  readStoreSnapshot,
  selectCustomerKhataWithQueue,
  writeStoreSnapshot,
  type ReceiptBreakdown,
} from "@/lib/offline/store-cache";
import {
  enqueueSyncMutation,
  flushSyncQueue,
  isDemoSimulatedOffline,
  readSyncQueue,
  subscribeSyncQueue,
  type SyncQueueItem,
  type SyncQueueStatus,
} from "@/lib/offline/sync-queue";
import { formatINR } from "@/lib/utils/currency";

const LazyUpiIntentQr = dynamic(
  () => import("@/components/khata/upi-intent-qr"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[120px] w-[120px] border border-border-warm bg-sandstone/40" />
    ),
  },
);

export interface KhataWorkspaceProps {
  storeId: string;
  language: SupportedLanguage;
  initialCustomers: CustomerRecord[];
  initialSelectedKhata: CustomerKhataSummary | null;
  isDemoMode?: boolean;
  upiVpa?: string;
  storeName?: string;
}

interface KhataSettlementReceipt {
  customerName: string;
  customerPhone: string | null;
  paymentMethod: KhataPaymentMethod;
  upiState: "INITIATED" | "MERCHANT_MARKED_RECEIVED" | "CASH_RECORDED";
  syncStatus: SyncQueueStatus;
  idempotencyKey: string;
  breakdown: ReceiptBreakdown;
}

export function KhataWorkspace({
  storeId,
  language,
  initialCustomers,
  initialSelectedKhata,
  isDemoMode = false,
  upiVpa = DEMO_UPI_VPA,
  storeName = "GallaFlow Kirana",
}: KhataWorkspaceProps) {
  const router = useRouter();
  const dict = getDictionary(language);
  const demoActive = isDemoMode || storeId === DEMO_STORE_ID;

  const [customers, setCustomers] =
    useState<CustomerRecord[]>(initialCustomers);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    initialSelectedKhata?.customer.id ?? initialCustomers[0]?.id ?? "",
  );
  const [baseEntriesByCustomer, setBaseEntriesByCustomer] = useState<
    Record<string, KhataEntryRecord[]>
  >(() =>
    initialSelectedKhata
      ? { [initialSelectedKhata.customer.id]: initialSelectedKhata.entries }
      : {},
  );
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);

  const [customerSearch, setCustomerSearch] = useState("");
  const deferredSearch = useDeferredValue(customerSearch);
  const [entriesVisibleLimit, setEntriesVisibleLimit] = useState(15);

  // Add customer state
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [consentRecorded, setConsentRecorded] = useState(true);
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);

  // Repayment state + idempotency key preventing duplicate settlements
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<KhataPaymentMethod>("CASH");
  const [upiMarkedReceived, setUpiMarkedReceived] = useState(false);
  const [payNote, setPayNote] = useState("");
  const [isRecordingPay, setIsRecordingPay] = useState(false);
  const payIdempotencyKeyRef = useRef<string | null>(null);
  const inFlightPayKeyRef = useRef<string | null>(null);

  const [receipt, setReceipt] = useState<KhataSettlementReceipt | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: "success" | "danger";
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const syncCache = async () => {
      const snap = demoActive
        ? await ensureJudgeDemoSnapshot()
        : await readStoreSnapshot(storeId);
      if (!active) return;
      setQueueItems(readSyncQueue(storeId));
      if (snap) {
        setCustomers(snap.customers);
        const grouped: Record<string, KhataEntryRecord[]> = {};
        for (const entry of snap.khataEntries) {
          if (!grouped[entry.customer_id]) grouped[entry.customer_id] = [];
          grouped[entry.customer_id].push(entry);
        }
        if (Object.keys(grouped).length > 0) {
          setBaseEntriesByCustomer(grouped);
        }
        setSelectedCustomerId((prev) =>
          snap.customers.some((c) => c.id === prev)
            ? prev
            : (snap.customers[0]?.id ?? ""),
        );
      }
    };

    void syncCache();
    const unsubQueue = subscribeSyncQueue(storeId, () => {
      setQueueItems(readSyncQueue(storeId));
    });
    const onDemoUpdated = () => {
      void syncCache();
    };
    window.addEventListener(DEMO_UPDATED_EVENT, onDemoUpdated);
    return () => {
      active = false;
      unsubQueue();
      window.removeEventListener(DEMO_UPDATED_EVENT, onDemoUpdated);
    };
  }, [storeId, demoActive]);

  const filteredCustomers = useMemo(() => {
    const needle = deferredSearch.trim().toLowerCase();
    if (!needle) return customers;
    return customers.filter(
      (c) =>
        c.display_name.toLowerCase().includes(needle) ||
        (c.phone?.toLowerCase().includes(needle) ?? false),
    );
  }, [customers, deferredSearch]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  // Single-source selector over (baseEntries + queued deltas), deduplicated by idempotency_key
  const selectedKhata = useMemo<CustomerKhataSummary | null>(() => {
    if (!selectedCustomer) return null;
    const baseEntries = baseEntriesByCustomer[selectedCustomer.id] ?? [];
    return selectCustomerKhataWithQueue({
      customer: selectedCustomer,
      baseEntries,
      queueItems,
    });
  }, [selectedCustomer, baseEntriesByCustomer, queueItems]);

  const visibleEntries = useMemo(
    () => (selectedKhata?.entries ?? []).slice(0, entriesVisibleLimit),
    [selectedKhata, entriesVisibleLimit],
  );

  const parsedPayAmount = Number(payAmount);
  const upiUri = useMemo(() => {
    if (
      payMethod !== "UPI" ||
      !selectedCustomer ||
      !Number.isFinite(parsedPayAmount) ||
      parsedPayAmount <= 0
    ) {
      return null;
    }
    const params = new URLSearchParams({
      pa: upiVpa,
      pn: storeName,
      am: parsedPayAmount.toFixed(2),
      cu: "INR",
      tn: `Khata settlement ${selectedCustomer.display_name}`,
    });
    return `upi://pay?${params.toString()}`;
  }, [payMethod, selectedCustomer, parsedPayAmount, upiVpa, storeName]);

  function resetPayKey() {
    payIdempotencyKeyRef.current = crypto.randomUUID();
  }

  async function selectCustomer(customerId: string) {
    setSelectedCustomerId(customerId);
    setFeedback(null);
    setReceipt(null);
    resetPayKey();

    if (demoActive || (typeof navigator !== "undefined" && !navigator.onLine)) {
      return;
    }
    const res = await fetch(
      `/api/stores/${storeId}/customers/${customerId}/khata`,
      { method: "GET" },
    );
    if (!res.ok) return;
    const json = (await res.json()) as {
      ok: boolean;
      data?: CustomerKhataSummary;
    };
    if (json.ok && json.data) {
      setBaseEntriesByCustomer((prev) => ({
        ...prev,
        [customerId]: json.data!.entries,
      }));
    }
  }

  async function handleCreateCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setIsAddingCustomer(true);

    try {
      if (demoActive) {
        const nowIso = new Date().toISOString();
        const created: CustomerRecord = {
          id: `cust-demo-${Date.now()}`,
          store_id: storeId,
          display_name: newName.trim(),
          phone: newPhone.trim() || null,
          consent_recorded: consentRecorded,
          consent_recorded_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
        };
        const snap = await ensureJudgeDemoSnapshot();
        const nextSnap = {
          ...snap,
          customers: [...snap.customers, created].sort((a, b) =>
            a.display_name.localeCompare(b.display_name),
          ),
          updatedAtIso: nowIso,
        };
        await writeStoreSnapshot(nextSnap);
        setCustomers(nextSnap.customers);
        setNewName("");
        setNewPhone("");
        setSelectedCustomerId(created.id);
        emitDemoSnapshotUpdated();
        setFeedback({
          variant: "success",
          message: `Added customer ${created.display_name} to Demo Khata.`,
        });
        return;
      }

      const res = await fetch(`/api/stores/${storeId}/customers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: newName,
          phone: newPhone,
          consentRecorded,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { customer: CustomerRecord };
        error?: { message?: string };
      };

      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          variant: "danger",
          message: json.error?.message ?? "Unable to add customer.",
        });
        return;
      }

      const created = json.data.customer;
      setCustomers((prev) =>
        [...prev, created].sort((a, b) =>
          a.display_name.localeCompare(b.display_name),
        ),
      );
      setNewName("");
      setNewPhone("");
      setFeedback({
        variant: "success",
        message: `Added customer ${created.display_name}.`,
      });
      await selectCustomer(created.id);
      router.refresh();
    } finally {
      setIsAddingCustomer(false);
    }
  }

  async function handleRecordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedKhata) return;
    setFeedback(null);

    const amountNum = Number(payAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setFeedback({
        variant: "danger",
        message: "Enter a positive repayment amount.",
      });
      return;
    }

    if (payMethod === "UPI" && !upiMarkedReceived) {
      setFeedback({
        variant: "danger",
        message:
          "Confirm 'Merchant marked UPI received' after checking the customer's payment confirmation (UPI Intent stays INITIATED until confirmed).",
      });
      return;
    }

    const activeKey =
      payIdempotencyKeyRef.current ??
      (payIdempotencyKeyRef.current = crypto.randomUUID());

    if (inFlightPayKeyRef.current === activeKey || isRecordingPay) {
      return;
    }
    inFlightPayKeyRef.current = activeKey;
    setIsRecordingPay(true);

    try {
      const previousBalance = selectedKhata.derivedBalance;
      const breakdown = deriveReceiptBreakdown({
        previousBalance,
        deltaAmount: amountNum,
        entryType: "PAYMENT_RECEIVED",
      });

      const payload = {
        customerId: selectedKhata.customer.id,
        customerName: selectedKhata.customer.display_name,
        amount: amountNum,
        paymentMethod: payMethod,
        note: payNote.trim() || `${payMethod} settlement`,
      };

      enqueueSyncMutation({
        storeId,
        kind: "KHATA_PAYMENT",
        payload,
        idempotencyKey: activeKey,
      });

      if (demoActive) {
        const snap = await ensureJudgeDemoSnapshot();
        const applied = applyDemoKhataPayment(snap, {
          ...payload,
          idempotencyKey: activeKey,
        });
        await writeStoreSnapshot(applied.snapshot);

        const simulatedOffline = isDemoSimulatedOffline(storeId);
        const browserOffline =
          typeof navigator !== "undefined" && !navigator.onLine;
        let syncStatus: SyncQueueStatus = "Saved Offline";
        if (!simulatedOffline && !browserOffline) {
          const flushed = await flushSyncQueue(
            storeId,
            async () => ({ ok: true, statusCode: 200 }),
            activeKey,
          );
          const syncedItem = flushed.find((i) => i.idempotency_key === activeKey);
          syncStatus = syncedItem?.status ?? "Synced";
        }
        setBaseEntriesByCustomer((prev) => ({
          ...prev,
          [selectedKhata.customer.id]: applied.summary.entries,
        }));
        emitDemoSnapshotUpdated();

        setReceipt({
          customerName: selectedKhata.customer.display_name,
          customerPhone: selectedKhata.customer.phone,
          paymentMethod: payMethod,
          upiState:
            payMethod === "UPI" ? "MERCHANT_MARKED_RECEIVED" : "CASH_RECORDED",
          syncStatus,
          idempotencyKey: activeKey,
          breakdown,
        });
        setPayAmount("");
        setPayNote("");
        setUpiMarkedReceived(false);
        resetPayKey();
        setFeedback({
          variant: "success",
          message: `Repayment recorded. Running balance due: ${formatINR(
            breakdown.runningTotal,
          )}`,
        });
        return;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setReceipt({
          customerName: selectedKhata.customer.display_name,
          customerPhone: selectedKhata.customer.phone,
          paymentMethod: payMethod,
          upiState:
            payMethod === "UPI" ? "MERCHANT_MARKED_RECEIVED" : "CASH_RECORDED",
          syncStatus: "Saved Offline",
          idempotencyKey: activeKey,
          breakdown,
        });
        setPayAmount("");
        setPayNote("");
        setUpiMarkedReceived(false);
        resetPayKey();
        setFeedback({
          variant: "success",
          message: `Saved Offline. Running balance due: ${formatINR(
            breakdown.runningTotal,
          )}`,
        });
        return;
      }

      const flushed = await flushSyncQueue(
        storeId,
        async () => {
          const res = await fetch(
            `/api/stores/${storeId}/customers/${selectedKhata.customer.id}/khata-entries`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                entryType: "PAYMENT_RECEIVED",
                amount: amountNum,
                paymentMethod: payMethod,
                note: payload.note,
                idempotencyKey: activeKey,
              }),
            },
          );
          const json = (await res.json().catch(() => null)) as {
            ok?: boolean;
            error?: { message?: string };
          } | null;
          if (res.ok && json?.ok) {
            return { ok: true, statusCode: res.status };
          }
          return {
            ok: false,
            statusCode: res.status,
            retryable: res.status >= 500 || res.status === 429,
            errorMessage: json?.error?.message ?? "Pending sync",
          };
        },
        activeKey,
      );

      const finalItem = flushed.find((i) => i.idempotency_key === activeKey);
      setReceipt({
        customerName: selectedKhata.customer.display_name,
        customerPhone: selectedKhata.customer.phone,
        paymentMethod: payMethod,
        upiState:
          payMethod === "UPI" ? "MERCHANT_MARKED_RECEIVED" : "CASH_RECORDED",
        syncStatus: finalItem?.status ?? "Synced",
        idempotencyKey: activeKey,
        breakdown,
      });

      setPayAmount("");
      setPayNote("");
      setUpiMarkedReceived(false);
      resetPayKey();
      setFeedback({
        variant: "success",
        message: `Repayment recorded. Updated balance due: ${formatINR(
          breakdown.runningTotal,
        )}`,
      });
      await selectCustomer(selectedKhata.customer.id);
      router.refresh();
    } finally {
      inFlightPayKeyRef.current = null;
      setIsRecordingPay(false);
    }
  }

  function buildWhatsAppText(rec: KhataSettlementReceipt): string {
    return [
      `*${storeName} — Khata Receipt*`,
      `Customer: ${rec.customerName}`,
      `Previous Balance: ${formatINR(rec.breakdown.previousBalance)}`,
      `Repayment (${rec.paymentMethod}): -${formatINR(rec.breakdown.deltaAmount)}`,
      `Running Total Due: *${formatINR(rec.breakdown.runningTotal)}*`,
      `Ref: ${rec.idempotencyKey.slice(0, 8)}`,
    ].join("\n");
  }

  function buildWhatsAppShareUrl(rec: KhataSettlementReceipt): string {
    const text = encodeURIComponent(buildWhatsAppText(rec));
    const digits = rec.customerPhone?.replace(/\D/g, "") ?? "";
    if (digits.length >= 10) {
      const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
      return `https://wa.me/${normalizedPhone}?text=${text}`;
    }
    return `https://wa.me/?text=${text}`;
  }

  const customerSummaryBalance = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of customers) {
      const base = baseEntriesByCustomer[c.id] ?? [];
      if (base.length > 0 || queueItems.length > 0) {
        map.set(
          c.id,
          selectCustomerKhataWithQueue({
            customer: c,
            baseEntries: base,
            queueItems,
          }).derivedBalance,
        );
      } else {
        const s = computeKhataSummary([]);
        map.set(c.id, s.derivedBalance);
      }
    }
    return map;
  }, [customers, baseEntriesByCustomer, queueItems]);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-foreground">
          {dict.khata.title}
        </h1>
        <p className="text-sm text-ink-secondary">{dict.khata.subtitle}</p>
      </div>

      {feedback ? (
        <Alert variant={feedback.variant}>{feedback.message}</Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Customer selector + Add customer */}
        <div className="space-y-5 lg:col-span-5">
          <Card>
            <CardHeader>
              <div className="flex items-baseline justify-between gap-2">
                <CardTitle>Store Customers</CardTitle>
                <span className="tabular-inr text-xs font-medium text-ink-muted">
                  {customers.length} total
                </span>
              </div>
              <Input
                aria-label="Filter customers"
                placeholder="Search customer name or phone..."
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                className="mt-2"
              />
            </CardHeader>
            <CardContent className="p-0">
              {filteredCustomers.length === 0 ? (
                <p className="px-5 py-4 text-sm text-ink-muted">
                  {dict.khata.emptyCustomers}
                </p>
              ) : (
                <div className="max-h-72 divide-y divide-border-warm/70 overflow-y-auto">
                  {filteredCustomers.map((customer) => {
                    const isSelected =
                      selectedKhata?.customer.id === customer.id;
                    const bal = customerSummaryBalance.get(customer.id);
                    return (
                      <button
                        key={customer.id}
                        type="button"
                        onClick={() => void selectCustomer(customer.id)}
                        className={[
                          "w-full flex items-center justify-between border-l-4 px-5 py-3 text-left text-sm transition-colors",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-saffron",
                          isSelected
                            ? "border-l-saffron bg-saffron-soft/50 font-semibold"
                            : "border-l-transparent bg-surface hover:bg-sandstone/25",
                        ].join(" ")}
                      >
                        <div>
                          <span className="block text-foreground">
                            {customer.display_name}
                          </span>
                          <span className="tabular-inr text-[11px] text-ink-muted">
                            {customer.phone || "No phone"}
                          </span>
                        </div>
                        {bal !== undefined ? (
                          <span className="tabular-inr text-xs font-bold text-saffron-ink">
                            {formatINR(bal)}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{dict.khata.addCustomerTitle}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateCustomer} className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="cust-name">
                    {dict.khata.customerNameLabel}
                  </Label>
                  <Input
                    id="cust-name"
                    placeholder="e.g. Ramesh Patil"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cust-phone">
                    {dict.khata.customerPhoneLabel}
                  </Label>
                  <Input
                    id="cust-phone"
                    placeholder="+91 98XXXXXX10"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentRecorded}
                    onChange={(e) => setConsentRecorded(e.target.checked)}
                    className="h-4 w-4 accent-forest"
                  />
                  <span>{dict.khata.consentLabel}</span>
                </label>
                <Button
                  type="submit"
                  variant="secondary"
                  className="w-full"
                  disabled={isAddingCustomer}
                >
                  {dict.khata.addCustomerCta}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Selected customer balance, repayment & ledger */}
        <div className="space-y-5 lg:col-span-7">
          {selectedKhata ? (
            <>
              <Card className="border-border-strong">
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <CardTitle>{selectedKhata.customer.display_name}</CardTitle>
                      <CardDescription className="tabular-inr">
                        {selectedKhata.customer.phone || "No phone recorded"}
                      </CardDescription>
                    </div>
                    <div className="text-right">
                      <span className="block text-xs font-medium text-ink-muted">
                        {dict.khata.balanceDueLabel}
                      </span>
                      <span className="tabular-inr font-[family-name:var(--font-display)] text-3xl font-bold text-saffron-hover">
                        {formatINR(selectedKhata.derivedBalance)}
                      </span>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 text-sm">
                    <div className="rounded-none border border-border-warm bg-sandstone/25 px-4 py-3">
                      <span className="text-xs text-ink-muted">
                        {dict.khata.totalCreditsLabel}
                      </span>
                      <p className="tabular-inr mt-0.5 text-lg font-bold text-foreground">
                        {formatINR(selectedKhata.totalCredits)}
                      </p>
                    </div>
                    <div className="rounded-none border border-border-warm bg-sandstone/25 px-4 py-3">
                      <span className="text-xs text-ink-muted">
                        {dict.khata.totalRepaymentsLabel}
                      </span>
                      <p className="tabular-inr mt-0.5 text-lg font-bold text-forest">
                        {formatINR(selectedKhata.totalRepayments)}
                      </p>
                    </div>
                  </div>

                  <form
                    onSubmit={handleRecordPayment}
                    className="rounded-none border border-border-warm bg-surface p-4 space-y-3"
                  >
                    <p className="font-semibold text-sm text-foreground">
                      {dict.khata.recordPaymentTitle}
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="khata-pay-amt">
                          {dict.khata.paymentAmountLabel}
                        </Label>
                        <Input
                          id="khata-pay-amt"
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={
                            selectedKhata.derivedBalance > 0
                              ? selectedKhata.derivedBalance
                              : undefined
                          }
                          placeholder="100.00"
                          value={payAmount}
                          onChange={(e) => {
                            setPayAmount(e.target.value);
                            resetPayKey();
                          }}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="khata-pay-method">
                          {dict.khata.paymentMethodLabel}
                        </Label>
                        <select
                          id="khata-pay-method"
                          value={payMethod}
                          onChange={(e) => {
                            setPayMethod(e.target.value as KhataPaymentMethod);
                            setUpiMarkedReceived(false);
                            resetPayKey();
                          }}
                          className="min-h-11 w-full rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                        >
                          <option value="CASH">Cash</option>
                          <option value="UPI">UPI</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </div>
                    </div>

                    {payMethod === "UPI" ? (
                      <div className="border border-border-warm bg-sandstone/40 p-3 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <Badge variant="amber">INITIATED</Badge>
                              <span className="text-xs font-medium text-foreground">
                                UPI Intent (Unverified until marked)
                              </span>
                            </div>
                            {upiUri ? (
                              <a
                                href={upiUri}
                                className="inline-flex min-h-9 items-center border border-saffron bg-saffron-soft px-3 py-1 text-xs font-semibold text-saffron-ink hover:bg-saffron hover:text-white transition-colors"
                              >
                                Launch UPI App (upi://pay) →
                              </a>
                            ) : (
                              <p className="text-xs text-ink-muted">
                                Enter repayment amount above to generate UPI intent QR.
                              </p>
                            )}
                          </div>
                          {upiUri ? (
                            <WorkspaceErrorBoundary fallbackTitle="UPI QR unavailable">
                              <LazyUpiIntentQr
                                upiUri={upiUri}
                                label={`UPI QR for ${selectedKhata.customer.display_name}`}
                              />
                            </WorkspaceErrorBoundary>
                          ) : null}
                        </div>

                        <label className="flex items-start gap-2 text-xs font-medium text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={upiMarkedReceived}
                            onChange={(e) =>
                              setUpiMarkedReceived(e.target.checked)
                            }
                            className="mt-0.5 h-4 w-4 accent-forest"
                          />
                          <span>
                            Merchant marked UPI received (stays{" "}
                            <code>MERCHANT_MARKED_RECEIVED</code>; never
                            auto-marked provider <code>VERIFIED</code>)
                          </span>
                        </label>
                      </div>
                    ) : null}

                    <div className="space-y-1">
                      <Label htmlFor="khata-pay-note">
                        {dict.khata.paymentNoteLabel}
                      </Label>
                      <Input
                        id="khata-pay-note"
                        placeholder="e.g. Evening cash settlement"
                        value={payNote}
                        onChange={(e) => setPayNote(e.target.value)}
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={
                        isRecordingPay || selectedKhata.derivedBalance <= 0
                      }
                    >
                      {isRecordingPay ? "Recording..." : dict.khata.recordPaymentCta}
                    </Button>
                  </form>

                  {receipt ? (
                    <div className="border-2 border-forest bg-forest-soft/30 p-4 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-[family-name:var(--font-display)] text-sm font-bold text-foreground">
                          Receipt — {receipt.customerName}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="neutral">{receipt.upiState}</Badge>
                          <Badge
                            variant={
                              receipt.syncStatus === "Synced"
                                ? "forest"
                                : "amber"
                            }
                          >
                            {receipt.syncStatus}
                          </Badge>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 border border-border-warm bg-surface p-2.5 tabular-inr">
                        <div>
                          <span className="block text-[10px] text-ink-muted">
                            Previous Balance
                          </span>
                          <strong className="text-sm text-foreground">
                            {formatINR(receipt.breakdown.previousBalance)}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-[10px] text-ink-muted">
                            Paid ({receipt.paymentMethod})
                          </span>
                          <strong className="text-sm text-forest">
                            -{formatINR(receipt.breakdown.deltaAmount)}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-[10px] text-ink-muted">
                            Running Total
                          </span>
                          <strong className="text-sm text-saffron-ink">
                            {formatINR(receipt.breakdown.runningTotal)}
                          </strong>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <a
                          href={buildWhatsAppShareUrl(receipt)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-9 items-center justify-center bg-forest px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-hover"
                        >
                          Share Receipt on WhatsApp →
                        </a>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(
                              buildWhatsAppText(receipt),
                            );
                            setCopiedReceipt(true);
                            setTimeout(() => setCopiedReceipt(false), 2000);
                          }}
                        >
                          {copiedReceipt ? "Copied!" : "Copy Receipt Text"}
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  <p className="text-xs text-ink-muted">
                    {dict.khata.immutableRuleNote}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>{dict.khata.historyTitle}</CardTitle>
                    <span className="tabular-inr text-xs font-medium text-ink-muted">
                      {selectedKhata.entries.length} entries
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  {selectedKhata.entries.length === 0 ? (
                    <p className="px-5 py-4 text-sm text-ink-muted">
                      {dict.khata.emptyEntries}
                    </p>
                  ) : (
                    <div className="divide-y divide-border-warm/70">
                      {visibleEntries.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm transition-colors hover:bg-sandstone/20"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <Badge
                                variant={
                                  entry.entry_type === "CREDIT_GIVEN"
                                    ? "saffron"
                                    : "forest"
                                }
                              >
                                {entry.entry_type}
                              </Badge>
                              {entry.payment_method ? (
                                <Badge variant="neutral">
                                  {entry.payment_method}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-xs text-ink-secondary mt-1">
                              {entry.note ?? "—"}
                            </p>
                          </div>
                          <div className="text-right">
                            <span
                              className={
                                entry.entry_type === "CREDIT_GIVEN"
                                  ? "tabular-inr font-[family-name:var(--font-display)] text-base font-bold text-saffron-hover"
                                  : "tabular-inr font-[family-name:var(--font-display)] text-base font-bold text-forest"
                              }
                            >
                              {entry.entry_type === "CREDIT_GIVEN" ? "+" : "-"}
                              {formatINR(entry.amount)}
                            </span>
                            <p className="tabular-inr text-[11px] text-ink-muted">
                              {new Date(entry.created_at).toLocaleString(
                                "en-IN",
                                { timeZone: "Asia/Kolkata" },
                              )}
                            </p>
                          </div>
                        </div>
                      ))}
                      {selectedKhata.entries.length > entriesVisibleLimit ? (
                        <div className="p-3">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="w-full"
                            onClick={() =>
                              setEntriesVisibleLimit((prev) => prev + 15)
                            }
                          >
                            Show older entries (
                            {selectedKhata.entries.length - entriesVisibleLimit}{" "}
                            remaining)
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          ) : (
            <Alert variant="info">{dict.khata.emptyCustomers}</Alert>
          )}
        </div>
      </div>
    </div>
  );
}
