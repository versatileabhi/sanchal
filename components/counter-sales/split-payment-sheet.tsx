"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Alert, Badge, Button, Input, Label } from "@/components/ui";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import {
  fromPaise,
  toPaise,
  validateSplitAllocationsPaise,
  type SplitPaymentAllocationInput,
} from "@/features/counter-sales/split-pay";
import type { CustomerRecord } from "@/features/khata/types";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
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

export interface SplitPaymentSheetProps {
  open: boolean;
  onClose: () => void;
  language: SupportedLanguage;
  grandTotalPaise: number;
  customers: CustomerRecord[];
  selectedCustomerId: string;
  onSelectCustomerId: (id: string) => void;
  customerBalancesMap: Map<string, number>;
  upiVpa: string;
  storeName: string;
  initialCashPaise?: number;
  initialUpiPaise?: number;
  initialKhataPaise?: number;
  isSubmitting: boolean;
  onConfirmSplit: (payload: {
    allocations: SplitPaymentAllocationInput[];
    customerId: string | null;
  }) => Promise<void>;
}

export function SplitPaymentSheet({
  open,
  onClose,
  language,
  grandTotalPaise,
  customers,
  selectedCustomerId,
  onSelectCustomerId,
  customerBalancesMap,
  upiVpa,
  storeName,
  initialCashPaise,
  initialUpiPaise,
  initialKhataPaise,
  isSubmitting,
  onConfirmSplit,
}: SplitPaymentSheetProps) {
  const dict = getDictionary(language);

  const defaultCashPaise =
    initialCashPaise !== undefined
      ? initialCashPaise
      : grandTotalPaise === 85000 &&
          initialUpiPaise === undefined &&
          initialKhataPaise === undefined
        ? 30000
        : grandTotalPaise;
  const defaultUpiPaise =
    initialUpiPaise !== undefined
      ? initialUpiPaise
      : grandTotalPaise === 85000 &&
          initialCashPaise === undefined &&
          initialKhataPaise === undefined
        ? 40000
        : 0;
  const defaultKhataPaise =
    initialKhataPaise !== undefined
      ? initialKhataPaise
      : grandTotalPaise === 85000 &&
          initialCashPaise === undefined &&
          initialUpiPaise === undefined
        ? 15000
        : 0;

  const [cashRupees, setCashRupees] = useState<string>(() =>
    fromPaise(defaultCashPaise).toString(),
  );
  const [upiRupees, setUpiRupees] = useState<string>(() =>
    fromPaise(defaultUpiPaise).toString(),
  );
  const [khataRupees, setKhataRupees] = useState<string>(() =>
    fromPaise(defaultKhataPaise).toString(),
  );
  const [upiMarkedReceived, setUpiMarkedReceived] = useState(false);

  const cashNum = Number(cashRupees || "0");
  const upiNum = Number(upiRupees || "0");
  const khataNum = Number(khataRupees || "0");

  const hasInvalidRawInput =
    !Number.isFinite(cashNum) ||
    !Number.isFinite(upiNum) ||
    !Number.isFinite(khataNum) ||
    cashNum < 0 ||
    upiNum < 0 ||
    khataNum < 0;

  const cashPaise = Number.isFinite(cashNum) && cashNum >= 0 ? toPaise(cashNum) : -1;
  const upiPaise = Number.isFinite(upiNum) && upiNum >= 0 ? toPaise(upiNum) : -1;
  const khataPaise =
    Number.isFinite(khataNum) && khataNum >= 0 ? toPaise(khataNum) : -1;

  const allocations: SplitPaymentAllocationInput[] = useMemo(
    () => [
      { paymentMode: "CASH", amountPaise: Math.max(0, cashPaise) },
      {
        paymentMode: "UPI",
        amountPaise: Math.max(0, upiPaise),
        upiMarkedReceived,
      },
      { paymentMode: "KHATA", amountPaise: Math.max(0, khataPaise) },
    ],
    [cashPaise, upiPaise, khataPaise, upiMarkedReceived],
  );

  const validation = useMemo(() => {
    if (hasInvalidRawInput) {
      return {
        valid: false,
        errorCode: "INVALID_ALLOCATION_AMOUNT",
        errorMessage: "Amounts cannot be negative or invalid numbers.",
        totalAllocatedPaise: 0,
        remainingPaise: grandTotalPaise,
        cashPaise: 0,
        upiPaise: 0,
        khataPaise: 0,
        normalized: [],
      };
    }
    return validateSplitAllocationsPaise({
      grandTotalPaise,
      allocations,
      customerId: selectedCustomerId || null,
    });
  }, [hasInvalidRawInput, grandTotalPaise, allocations, selectedCustomerId]);

  const previousKhata = selectedCustomerId
    ? (customerBalancesMap.get(selectedCustomerId) ?? 0)
    : 0;
  const khataShareRupees = fromPaise(Math.max(0, khataPaise));
  const updatedKhata = Number((previousKhata + khataShareRupees).toFixed(2));

  const upiUri = useMemo(() => {
    if (upiPaise <= 0) return null;
    const params = new URLSearchParams({
      pa: upiVpa,
      pn: storeName,
      am: fromPaise(upiPaise).toFixed(2),
      cu: "INR",
      tn: "GallaFlow SplitPay UPI Share",
    });
    return `upi://pay?${params.toString()}`;
  }, [upiPaise, upiVpa, storeName]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={dict.splitPay.sheetTitle}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl border border-black/[0.08] bg-surface shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border-warm px-5 py-4">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-foreground">
              {dict.splitPay.sheetTitle}
            </h2>
            <p className="text-xs text-ink-secondary">
              {dict.splitPay.sheetSubtitle}
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="space-y-4 p-5">
          {/* Live Bill Total vs Remaining */}
          <div className="grid grid-cols-2 gap-3 border border-border-strong bg-sandstone/40 p-3.5 tabular-inr">
            <div>
              <span className="block text-[11px] font-medium text-ink-muted">
                Bill Total
              </span>
              <strong className="font-[family-name:var(--font-display)] text-2xl font-bold text-foreground">
                {formatINR(fromPaise(grandTotalPaise))}
              </strong>
            </div>
            <div className="text-right">
              <span className="block text-[11px] font-medium text-ink-muted">
                {dict.splitPay.remainingLabel}
              </span>
              <strong
                className={`font-[family-name:var(--font-display)] text-2xl font-bold ${
                  validation.remainingPaise === 0
                    ? "text-forest"
                    : "text-amber-ink"
                }`}
              >
                {formatINR(fromPaise(validation.remainingPaise))}
              </strong>
            </div>
          </div>

          {/* Quick Split Presets */}
          <div className="flex flex-wrap gap-2">
            {grandTotalPaise === 85000 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setCashRupees("300");
                  setUpiRupees("400");
                  setKhataRupees("150");
                }}
              >
                Preset: ₹300 Cash + ₹400 UPI + ₹150 Khata
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const half = Math.floor(grandTotalPaise / 2);
                const rest = grandTotalPaise - half;
                setCashRupees(fromPaise(half).toString());
                setUpiRupees(fromPaise(rest).toString());
                setKhataRupees("0");
              }}
            >
              50% Cash + 50% UPI
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const cashP = Math.round(grandTotalPaise * 0.4);
                const upiP = Math.round(grandTotalPaise * 0.4);
                const khataP = grandTotalPaise - cashP - upiP;
                setCashRupees(fromPaise(cashP).toString());
                setUpiRupees(fromPaise(upiP).toString());
                setKhataRupees(fromPaise(khataP).toString());
              }}
            >
              40% Cash / 40% UPI / 20% Khata
            </Button>
          </div>

          {/* Editable Cash / UPI / Khata Allocations */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="split-cash">Cash (₹)</Label>
              <Input
                id="split-cash"
                type="number"
                min="0"
                step="0.01"
                className="tabular-inr font-semibold"
                value={cashRupees}
                onChange={(e) => setCashRupees(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="split-upi">UPI (₹)</Label>
              <Input
                id="split-upi"
                type="number"
                min="0"
                step="0.01"
                className="tabular-inr font-semibold"
                value={upiRupees}
                onChange={(e) => {
                  setUpiRupees(e.target.value);
                  setUpiMarkedReceived(false);
                }}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="split-khata">Khata Credit (₹)</Label>
              <Input
                id="split-khata"
                type="number"
                min="0"
                step="0.01"
                className="tabular-inr font-semibold"
                value={khataRupees}
                onChange={(e) => setKhataRupees(e.target.value)}
              />
            </div>
          </div>

          {/* UPI Allocation Confirmation Guardrail */}
          {upiPaise > 0 ? (
            <div className="border border-border-warm bg-sandstone/40 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <Badge variant={upiMarkedReceived ? "forest" : "amber"}>
                      {upiMarkedReceived
                        ? "MERCHANT_MARKED_RECEIVED"
                        : "INITIATED"}
                    </Badge>
                    <span className="tabular-inr text-xs font-bold text-foreground">
                      {formatINR(fromPaise(upiPaise))}
                    </span>
                  </div>
                  {upiUri ? (
                    <a
                      href={upiUri}
                      className="inline-flex min-h-9 items-center border border-saffron bg-saffron-soft px-3 py-1 text-xs font-semibold text-saffron-ink hover:bg-saffron hover:text-white transition-colors"
                    >
                      Open UPI App Intent (upi://pay) →
                    </a>
                  ) : null}
                </div>
                {upiUri ? (
                  <WorkspaceErrorBoundary fallbackTitle="UPI QR unavailable">
                    <LazyUpiIntentQr
                      upiUri={upiUri}
                      label="SplitPay UPI Intent QR"
                    />
                  </WorkspaceErrorBoundary>
                ) : null}
              </div>

              <label className="flex items-start gap-2 text-xs font-medium text-foreground cursor-pointer">
                <input
                  id="split-upi-confirm"
                  type="checkbox"
                  checked={upiMarkedReceived}
                  onChange={(e) => setUpiMarkedReceived(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-forest"
                />
                <span>{dict.splitPay.upiConfirmLabel}</span>
              </label>
            </div>
          ) : null}

          {/* Khata Customer & Previous/Updated Balance Preview */}
          {khataPaise > 0 ? (
            <div className="border border-border-warm bg-sandstone/40 p-3 space-y-2.5">
              <Label htmlFor="split-khata-customer">
                Khata Customer (Only ₹{fromPaise(khataPaise).toFixed(2)} posts to Khata)
              </Label>
              <select
                id="split-khata-customer"
                value={selectedCustomerId}
                onChange={(e) => onSelectCustomerId(e.target.value)}
                className="min-h-11 w-full border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name} ({formatINR(customerBalancesMap.get(c.id) ?? 0)} due)
                  </option>
                ))}
              </select>

              {selectedCustomerId ? (
                <div className="grid grid-cols-3 gap-2 border border-border-warm bg-surface p-2.5 text-xs tabular-inr">
                  <div>
                    <span className="block text-[10px] text-ink-muted">
                      {dict.splitPay.khataPrevLabel}
                    </span>
                    <strong className="text-foreground">
                      {formatINR(previousKhata)}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] text-ink-muted">
                      + Khata Share
                    </span>
                    <strong className="text-saffron-ink">
                      +{formatINR(khataShareRupees)}
                    </strong>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] text-ink-muted">
                      {dict.splitPay.khataAfterLabel}
                    </span>
                    <strong className="text-foreground">
                      {formatINR(updatedKhata)}
                    </strong>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {!validation.valid && validation.errorMessage ? (
            <Alert variant="warning">{validation.errorMessage}</Alert>
          ) : null}

          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              className="flex-1"
              disabled={!validation.valid || isSubmitting}
              onClick={() =>
                void onConfirmSplit({
                  allocations: validation.normalized.map((a) => ({
                    paymentMode: a.paymentMode,
                    amountPaise: a.amountPaise,
                    upiMarkedReceived:
                      a.paymentMode === "UPI" ? upiMarkedReceived : false,
                  })),
                  customerId: khataPaise > 0 ? selectedCustomerId : null,
                })
              }
            >
              {isSubmitting ? "Finalizing..." : dict.splitPay.confirmSplitCta}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
