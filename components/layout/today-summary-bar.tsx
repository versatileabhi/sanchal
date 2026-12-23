"use client";

import { useEffect, useState } from "react";
import { DEMO_UPDATED_EVENT } from "@/components/layout/demo-mode-bar";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  ensureJudgeDemoSnapshot,
  readStoreSnapshot,
  selectSalesWithQueue,
} from "@/lib/offline/store-cache";
import { readSyncQueue, subscribeSyncQueue } from "@/lib/offline/sync-queue";
import { formatINR } from "@/lib/utils/currency";

export const SALES_SUMMARY_UPDATED_EVENT = "gallaflow:sales-summary-updated";
const TODAY_CACHE_PREFIX = "gallaflow_today_summary_v1:";

export function emitSalesSummaryUpdated(
  storeId: string,
  summary?: { totalAmount: number; billCount: number },
) {
  if (typeof window === "undefined") return;
  if (summary) {
    try {
      const todayIso = getTodayIstIso();
      window.localStorage.setItem(
        `${TODAY_CACHE_PREFIX}${storeId}`,
        JSON.stringify({ dateIso: todayIso, ...summary }),
      );
    } catch {
      // Ignore storage quota issues
    }
  }
  window.dispatchEvent(new CustomEvent(SALES_SUMMARY_UPDATED_EVENT));
}

function getTodayIstIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function toIstDateIso(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return getTodayIstIso(dt);
}

export function TodaySummaryBar({
  storeId,
  language,
  initialSummary,
}: {
  storeId?: string;
  language: SupportedLanguage;
  initialSummary?: { totalAmount: number; billCount: number };
}) {
  const dict = getDictionary(language);
  const activeStoreId = storeId || DEMO_STORE_ID;
  const demoActive = activeStoreId === DEMO_STORE_ID;

  const [summary, setSummary] = useState<{
    totalAmount: number;
    billCount: number;
  }>(() => initialSummary ?? { totalAmount: 0, billCount: 0 });

  useEffect(() => {
    let active = true;

    const refreshSummary = async () => {
      const todayIso = getTodayIstIso();
      if (!initialSummary) {
        try {
          const raw = window.localStorage.getItem(
            `${TODAY_CACHE_PREFIX}${activeStoreId}`,
          );
          if (raw) {
            const parsed = JSON.parse(raw) as {
              dateIso?: string;
              totalAmount?: number;
              billCount?: number;
            };
            if (
              parsed.dateIso === todayIso &&
              typeof parsed.totalAmount === "number" &&
              typeof parsed.billCount === "number"
            ) {
              setSummary({
                totalAmount: parsed.totalAmount,
                billCount: parsed.billCount,
              });
            }
          }
        } catch {
          // Ignore storage error
        }
      }
      const snap = demoActive
        ? await ensureJudgeDemoSnapshot()
        : await readStoreSnapshot(activeStoreId);
      if (!active) return;

      const queueItems = readSyncQueue(activeStoreId);
      if (snap) {
        const mergedSales = selectSalesWithQueue({
          baseSales: snap.sales,
          queueItems,
        });
        const todaySales = mergedSales.filter(
          (sale) => toIstDateIso(sale.created_at) === todayIso,
        );
        const totalAmount = Number(
          todaySales.reduce((acc, s) => acc + s.grand_total, 0).toFixed(2),
        );
        const next = { totalAmount, billCount: todaySales.length };
        setSummary(next);
        try {
          window.localStorage.setItem(
            `${TODAY_CACHE_PREFIX}${activeStoreId}`,
            JSON.stringify({ dateIso: todayIso, ...next }),
          );
        } catch {
          // Ignore
        }
        return;
      }

      if (!demoActive && !initialSummary) {
        try {
          const res = await fetch(
            `/api/stores/${activeStoreId}/counter-sales?limit=40`,
            { method: "GET" },
          );
          if (!active || !res.ok) return;
          const json = (await res.json()) as {
            ok?: boolean;
            data?: { sales?: Array<{ created_at: string; grand_total: number }> };
          };
          const list = json.data?.sales ?? [];
          const todayList = list.filter(
            (s) => toIstDateIso(s.created_at) === todayIso,
          );
          const totalAmount = Number(
            todayList
              .reduce((acc, s) => acc + Number(s.grand_total ?? 0), 0)
              .toFixed(2),
          );
          setSummary({ totalAmount, billCount: todayList.length });
        } catch {
          // Offline / ignore safely
        }
      }
    };

    void refreshSummary();

    const unsubQueue = subscribeSyncQueue(activeStoreId, () => {
      void refreshSummary();
    });
    const onRefresh = () => {
      void refreshSummary();
    };
    window.addEventListener(DEMO_UPDATED_EVENT, onRefresh);
    window.addEventListener(SALES_SUMMARY_UPDATED_EVENT, onRefresh);

    return () => {
      active = false;
      unsubQueue();
      window.removeEventListener(DEMO_UPDATED_EVENT, onRefresh);
      window.removeEventListener(SALES_SUMMARY_UPDATED_EVENT, onRefresh);
    };
  }, [activeStoreId, demoActive, initialSummary]);

  return (
    <div
      data-testid="today-summary-bar"
      className="border-t border-black/[0.04] bg-[#F8F9FA]/90 px-4 py-2 sm:px-6 dark:border-white/[0.06] dark:bg-surface"
    >
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 rounded-full bg-[#EDF7D9] px-3 py-0.5 text-xs sm:text-sm font-medium text-[#3B6607]">
          <span>{dict.mobileUx.todayLabel}:</span>
          <span className="tabular-inr text-sm sm:text-base font-extrabold text-zinc-900">
            {formatINR(summary.totalAmount)}
          </span>
        </div>
        <div className="tabular-inr inline-flex items-center gap-1 rounded-full bg-[#F1F3F5] px-3 py-0.5 text-xs sm:text-sm text-zinc-700 dark:bg-sandstone dark:text-foreground">
          <span className="font-bold text-zinc-900 dark:text-foreground">{summary.billCount}</span>{" "}
          <span>{dict.mobileUx.billsLabel}</span>
        </div>
      </div>
    </div>
  );
}
