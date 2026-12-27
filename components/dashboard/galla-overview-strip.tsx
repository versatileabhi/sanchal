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

  const [sparkPoints, setSparkPoints] = useState<number[]>(() =>
    buildSalesSparklinePoints(initialSales ?? []),
  );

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
        setSparkPoints(buildSalesSparklinePoints(mergedSales));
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

  const sparklineCoords = buildSparklineSvgPath(sparkPoints, 96, 32);

  return (
    <section aria-label="Galla Overview" className="animate-enter-2">
      <div className="mb-2 flex items-center justify-between px-0.5">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#5E7E79]">
          Galla Overview
        </h2>
        <span className="text-[11px] font-medium text-[#5E7E79]">
          Live Ledger
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-12">
        {/* HERO Sales Bento Card (Max ONE dark gradient hero per screen) */}
        <div className="col-span-2 lg:col-span-6 flex flex-col justify-between rounded-2xl bg-gradient-to-br from-[#062E28] via-[#0A3832] to-[#0D4E44] p-3 sm:p-4 text-white shadow-[0_10px_28px_rgba(6,46,40,0.18)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#CDE4DD]">
              Sales
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#E6F2EE]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />
              Live Ledger
            </span>
          </div>

          <div className="mt-2 flex items-end justify-between gap-3">
            <span className="tabular-inr font-[family-name:var(--font-display)] text-[32px] font-bold leading-none tracking-tight text-white">
              {formatINR(metrics.salesTotal)}
            </span>

            {sparklineCoords ? (
              <svg
                viewBox="0 0 96 32"
                className="h-8 w-24 shrink-0 overflow-visible"
                aria-hidden="true"
              >
                <polyline
                  fill="none"
                  stroke="#6EE7B7"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={sparklineCoords}
                />
              </svg>
            ) : null}
          </div>
        </div>

        {/* Mint-tinted Bills Tile */}
        <div className="col-span-1 lg:col-span-3 surface-tint-mint flex flex-col justify-between rounded-2xl border p-3 sm:p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#4A6964]">
            <span className="h-2 w-2 rounded-full bg-[#0D5C50]" aria-hidden="true" />
            <span>Bills</span>
          </div>
          <span className="tabular-inr mt-2 font-[family-name:var(--font-display)] text-[22px] font-bold leading-tight tracking-tight text-[#07211D] dark:text-foreground">
            {metrics.billCount} Paid
          </span>
        </div>

        {/* Amber-tinted Udhaar Tile */}
        <div className="col-span-1 lg:col-span-3 surface-tint-amber flex flex-col justify-between rounded-2xl border p-3 sm:p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#92400E]">
            <span className="h-2 w-2 rounded-full bg-[#D97706]" aria-hidden="true" />
            <span>Udhaar</span>
          </div>
          <span className="tabular-inr mt-2 font-[family-name:var(--font-display)] text-[22px] font-bold leading-tight tracking-tight text-[#92400E] dark:text-amber-ink">
            {formatINR(metrics.khataDue)}
          </span>
        </div>
      </div>
    </section>
  );
}

function buildSalesSparklinePoints(sales: CounterSaleWithItems[]): number[] {
  if (!sales || sales.length === 0) return [];
  const byDay = new Map<string, number>();
  for (const sale of sales) {
    const day = (sale.created_at ?? "").slice(0, 10);
    if (!day) continue;
    byDay.set(day, (byDay.get(day) ?? 0) + Number(sale.grand_total || 0));
  }
  const sortedDays = Array.from(byDay.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-7)
    .map(([, v]) => v);
  if (sortedDays.length === 0) return [];
  return sortedDays.length === 1 ? [0, sortedDays[0]!] : sortedDays;
}

function buildSparklineSvgPath(
  values: number[],
  width: number,
  height: number,
): string | null {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = Math.max(max - min, 1);
  return values
    .map((val, idx) => {
      const x = (idx / (values.length - 1)) * width;
      const y = height - 4 - ((val - min) / range) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}
