"use client";

import { useEffect, useState } from "react";
import { DEMO_UPDATED_EVENT } from "@/components/layout/demo-mode-bar";
import { SALES_SUMMARY_UPDATED_EVENT } from "@/components/layout/today-summary-bar";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import type { CustomerRecord, KhataEntryRecord } from "@/features/khata/types";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import {
  ensureJudgeDemoSnapshot,
  readStoreSnapshot,
  selectCustomerKhataWithQueue,
  selectSalesWithQueue,
} from "@/lib/offline/store-cache";
import { readSyncQueue, subscribeSyncQueue } from "@/lib/offline/sync-queue";
import { formatINR } from "@/lib/utils/currency";

export function GallaOverviewStrip({
  storeId,
  initialSalesTotal,
  initialBillCount,
  initialKhataDue,
  initialSales,
  initialCustomers,
  initialKhataEntries,
}: {
  storeId: string;
  initialSalesTotal: number;
  initialBillCount: number;
  initialKhataDue: number;
  initialSales?: CounterSaleWithItems[];
  initialCustomers?: CustomerRecord[];
  initialKhataEntries?: KhataEntryRecord[];
}) {
  const demoActive = storeId === DEMO_STORE_ID;
  const [metrics, setMetrics] = useState({
    salesTotal: initialSalesTotal,
    billCount: initialBillCount,
    khataDue: initialKhataDue,
  });

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      const snap = demoActive
        ? await ensureJudgeDemoSnapshot()
        : await readStoreSnapshot(storeId);
      if (!active) return;

      const queueItems = readSyncQueue(storeId);
      const baseSales = snap?.sales ?? initialSales ?? [];
      const mergedSales = selectSalesWithQueue({ baseSales, queueItems });

      const customers = snap?.customers ?? initialCustomers ?? [];
      const khataEntries = snap?.khataEntries ?? initialKhataEntries ?? [];

      const salesTotal = Number(
        mergedSales.reduce((acc, s) => acc + s.grand_total, 0).toFixed(2),
      );
      const billCount = mergedSales.length;
      const khataDue =
        customers.length > 0
          ? Number(
              customers
                .reduce(
                  (acc, c) =>
                    acc +
                    selectCustomerKhataWithQueue({
                      customer: c,
                      baseEntries: khataEntries,
                      queueItems,
                    }).derivedBalance,
                  0,
                )
                .toFixed(2),
            )
          : initialKhataDue;

      if (snap || queueItems.length > 0) {
        setMetrics({ salesTotal, billCount, khataDue });
      }
    };

    void refresh();

    const unsubQueue = subscribeSyncQueue(storeId, () => {
      void refresh();
    });
    const onUpdated = () => {
      void refresh();
    };
    window.addEventListener(DEMO_UPDATED_EVENT, onUpdated);
    window.addEventListener(SALES_SUMMARY_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      unsubQueue();
      window.removeEventListener(DEMO_UPDATED_EVENT, onUpdated);
      window.removeEventListener(SALES_SUMMARY_UPDATED_EVENT, onUpdated);
    };
  }, [
    storeId,
    demoActive,
    initialSales,
    initialCustomers,
    initialKhataEntries,
    initialKhataDue,
  ]);

  return (
    <section aria-label="Galla Overview" className="animate-enter-2 space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#4A6964]">
          Galla Overview
        </h2>
        <span className="text-[11px] font-medium text-[#5E7E79]">Live Ledger</span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-teal-900/[0.06] bg-white p-2.5 text-center shadow-[0_4px_20px_rgba(10,56,50,0.04)]">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#4A6964]">
            <span className="h-2 w-2 rounded-full bg-[#0A3832]" aria-hidden="true" />
            <span>Sales</span>
          </div>
          <span className="tabular-inr mt-0.5 font-[family-name:var(--font-display)] text-base sm:text-lg font-extrabold tracking-tight text-[#07211D]">
            {formatINR(metrics.salesTotal)}
          </span>
        </div>

        <div className="flex flex-col items-center justify-center rounded-2xl border border-teal-900/[0.06] bg-white p-2.5 text-center shadow-[0_4px_20px_rgba(10,56,50,0.04)]">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#4A6964]">
            <span className="h-2 w-2 rounded-full bg-[#0D5C50]" aria-hidden="true" />
            <span>Bills</span>
          </div>
          <span className="tabular-inr mt-0.5 font-[family-name:var(--font-display)] text-base sm:text-lg font-extrabold tracking-tight text-[#07211D]">
            {metrics.billCount} Paid
          </span>
        </div>

        <div className="flex flex-col items-center justify-center rounded-2xl border border-teal-900/[0.06] bg-white p-2.5 text-center shadow-[0_4px_20px_rgba(10,56,50,0.04)]">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#4A6964]">
            <span className="h-2 w-2 rounded-full bg-[#D97706]" aria-hidden="true" />
            <span>Udhaar</span>
          </div>
          <span className="tabular-inr mt-0.5 font-[family-name:var(--font-display)] text-base sm:text-lg font-extrabold tracking-tight text-[#92400E]">
            {formatINR(metrics.khataDue)}
          </span>
        </div>
      </div>
    </section>
  );
}
