"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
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
import type {
  CustomerKhataSummary,
  CustomerRecord,
  KhataPaymentMethod,
} from "@/features/khata/types";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { formatINR } from "@/lib/utils/currency";

export interface KhataWorkspaceProps {
  storeId: string;
  language: SupportedLanguage;
  initialCustomers: CustomerRecord[];
  initialSelectedKhata: CustomerKhataSummary | null;
}

export function KhataWorkspace({
  storeId,
  language,
  initialCustomers,
  initialSelectedKhata,
}: KhataWorkspaceProps) {
  const router = useRouter();
  const dict = getDictionary(language);

  const [customers, setCustomers] =
    useState<CustomerRecord[]>(initialCustomers);
  const [selectedKhata, setSelectedKhata] =
    useState<CustomerKhataSummary | null>(initialSelectedKhata);

  // Add customer state
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [consentRecorded, setConsentRecorded] = useState(true);
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);

  // Repayment state
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<KhataPaymentMethod>("CASH");
  const [payNote, setPayNote] = useState("");
  const [isRecordingPay, setIsRecordingPay] = useState(false);

  const [feedback, setFeedback] = useState<{
    variant: "success" | "danger";
    message: string;
  } | null>(null);

  async function selectCustomer(customerId: string) {
    setFeedback(null);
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
      setSelectedKhata(json.data);
    }
  }

  async function handleCreateCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setIsAddingCustomer(true);

    try {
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

    setIsRecordingPay(true);
    try {
      const res = await fetch(
        `/api/stores/${storeId}/customers/${selectedKhata.customer.id}/khata-entries`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entryType: "PAYMENT_RECEIVED",
            amount: amountNum,
            paymentMethod: payMethod,
            note: payNote,
            idempotencyKey: crypto.randomUUID(),
          }),
        },
      );

      const json = (await res.json()) as {
        ok: boolean;
        data?: { balanceAfter: number };
        error?: { message?: string };
      };

      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          variant: "danger",
          message: json.error?.message ?? "Could not record repayment.",
        });
        return;
      }

      setPayAmount("");
      setPayNote("");
      setFeedback({
        variant: "success",
        message: `Repayment recorded. Updated balance due: ${formatINR(json.data.balanceAfter)}`,
      });
      await selectCustomer(selectedKhata.customer.id);
      router.refresh();
    } finally {
      setIsRecordingPay(false);
    }
  }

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
            </CardHeader>
            <CardContent className="p-0">
              {customers.length === 0 ? (
                <p className="px-5 py-4 text-sm text-ink-muted">
                  {dict.khata.emptyCustomers}
                </p>
              ) : (
                <div className="max-h-72 divide-y divide-border-warm/70 overflow-y-auto">
                  {customers.map((customer) => {
                    const isSelected =
                      selectedKhata?.customer.id === customer.id;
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
                        <span className="text-foreground">
                          {customer.display_name}
                        </span>
                        <span className="tabular-inr text-xs text-ink-muted">
                          {customer.phone || "No phone"}
                        </span>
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
                          onChange={(e) => setPayAmount(e.target.value)}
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
                          onChange={(e) =>
                            setPayMethod(e.target.value as KhataPaymentMethod)
                          }
                          className="min-h-11 w-full rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                        >
                          <option value="CASH">Cash</option>
                          <option value="UPI">UPI</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </div>
                    </div>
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
                      {dict.khata.recordPaymentCta}
                    </Button>
                  </form>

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
                      {selectedKhata.entries.map((entry) => (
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
