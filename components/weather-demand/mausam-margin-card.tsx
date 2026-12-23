"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { DEMO_UPDATED_EVENT } from "@/components/layout/demo-mode-bar";
import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import { analyzeDemandBySignal } from "@/features/weather-demand/demand-analyzer";
import { classifyWeatherSignal } from "@/features/weather-demand/signal-classifier";
import { calculateStockGaps } from "@/features/weather-demand/stock-gap-calculator";
import type { WeatherForecastSnapshot } from "@/features/weather-demand/types";
import {
  createDemoRainForecast,
  fetchTomorrowWeatherForecast,
} from "@/features/weather-demand/weather-api";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  ensureJudgeDemoSnapshot,
  readStoreSnapshot,
  selectProductsWithQueue,
  selectSalesWithQueue,
} from "@/lib/offline/store-cache";
import { readSyncQueue, subscribeSyncQueue } from "@/lib/offline/sync-queue";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

const DISMISS_STORAGE_PREFIX = "gallaflow_mausam_dismissed_v1:";
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface MausamMarginCardProps {
  storeId: string;
  storeName: string;
  language: SupportedLanguage;
  initialProducts: ProductCatalogItem[];
  initialSales: CounterSaleWithItems[];
}

export function MausamMarginCard({
  storeId,
  storeName,
  language,
  initialProducts,
  initialSales,
}: MausamMarginCardProps) {
  const dict = getDictionary(language);
  const demoActive = storeId === DEMO_STORE_ID;

  const [products, setProducts] = useState<ProductCatalogItem[]>(initialProducts);
  const [sales, setSales] = useState<CounterSaleWithItems[]>(initialSales);
  const [historicalSignals, setHistoricalSignals] = useState<
    Record<string, "RAIN" | "HEAT" | "COLD" | "FESTIVAL" | "WEEKEND" | "NORMAL">
  >({});
  const [forecast, setForecast] = useState<WeatherForecastSnapshot | null>(null);
  const [isLoadingWeather, setIsLoadingWeather] = useState(true);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      const rawDismiss = window.localStorage.getItem(
        `${DISMISS_STORAGE_PREFIX}${storeId}`,
      );
      if (rawDismiss) {
        const ts = Number(rawDismiss);
        return Number.isFinite(ts) && Date.now() - ts < TWENTY_FOUR_HOURS_MS;
      }
    } catch {
      // Ignore storage failures
    }
    return false;
  });

  useEffect(() => {
    let active = true;

    const loadWeatherAndData = async () => {
      const snap = demoActive
        ? await ensureJudgeDemoSnapshot()
        : await readStoreSnapshot(storeId);
      if (!active) return;

      if (snap) {
        const queue = readSyncQueue(storeId);
        setProducts(
          selectProductsWithQueue({
            baseProducts: snap.products,
            baseSales: snap.sales,
            queueItems: queue,
          }),
        );
        setSales(
          selectSalesWithQueue({
            baseSales: snap.sales,
            queueItems: queue,
          }),
        );
        setHistoricalSignals(snap.historicalWeatherSignals ?? {});
      }

      if (demoActive) {
        setForecast(createDemoRainForecast());
        setIsLoadingWeather(false);
        return;
      }

      // Live non-blocking weather fetch (uses browser geolocation if granted, else Pune coords)
      let lat: number | undefined;
      let lon: number | undefined;
      if (typeof navigator !== "undefined" && "geolocation" in navigator) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => resolve(), 1500);
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              clearTimeout(timer);
              lat = pos.coords.latitude;
              lon = pos.coords.longitude;
              resolve();
            },
            () => {
              clearTimeout(timer);
              resolve();
            },
            { timeout: 1500, maximumAge: 3600_000 },
          );
        });
      }

      const wx = await fetchTomorrowWeatherForecast({
        latitude: lat,
        longitude: lon,
      });
      if (active) {
        setForecast(wx);
        setIsLoadingWeather(false);
      }
    };

    void loadWeatherAndData();
    const unsub = subscribeSyncQueue(storeId, () => void loadWeatherAndData());
    const onDemoUpdate = () => void loadWeatherAndData();
    window.addEventListener(DEMO_UPDATED_EVENT, onDemoUpdate);
    return () => {
      active = false;
      unsub();
      window.removeEventListener(DEMO_UPDATED_EVENT, onDemoUpdate);
    };
  }, [storeId, demoActive]);

  const analysis = useMemo(() => {
    if (!forecast) return null;
    const signal = classifyWeatherSignal(forecast);
    const demand = analyzeDemandBySignal({
      products,
      sales,
      signalType: signal.signal,
      historicalSignalsByDate: historicalSignals,
    });
    const gaps = calculateStockGaps(demand.productStats, { maxItems: 5 });
    return {
      signal,
      forecast,
      insufficientHistory: demand.insufficientHistory,
      signalDayCount: demand.signalDayCount,
      recommendations: gaps.recommendations,
      totalEstimatedUpliftInr: gaps.totalEstimatedUpliftInr,
    };
  }, [forecast, products, sales, historicalSignals]);

  function handleDismiss() {
    try {
      window.localStorage.setItem(
        `${DISMISS_STORAGE_PREFIX}${storeId}`,
        String(Date.now()),
      );
    } catch {
      // Ignore
    }
    setDismissed(true);
  }

  function buildSupplierWhatsAppUrl(): string {
    if (!analysis) return "https://wa.me/";
    const lines = [
      `*${storeName} — Weather Stock-Up Order (${analysis.signal.signal})*`,
      analysis.signal.headline,
      "",
      ...analysis.recommendations.map(
        (r) =>
          `• ${r.productName}: Order ${r.suggestedOrderQty} ${r.baseUnitLabel} (Signal avg ${r.signalDailyAvg}/day, Current ${r.currentStock})`,
      ),
    ];
    return `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`;
  }

  if (dismissed) {
    return null;
  }

  return (
    <Card className="border-black/[0.05]">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>{dict.mausamMargin.title}</CardTitle>
            <CardDescription>{dict.mausamMargin.subtitle}</CardDescription>
          </div>
          {analysis ? (
            <Badge
              variant={
                analysis.forecast.source === "unavailable"
                  ? "neutral"
                  : analysis.signal.signal === "RAIN" ||
                      analysis.signal.signal === "HEAT"
                    ? "amber"
                    : "saffron"
              }
              className="tabular-inr"
            >
              {analysis.signal.signal} · {analysis.signal.confidencePct}%
            </Badge>
          ) : (
            <Badge variant="neutral">Loading Forecast...</Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoadingWeather || !analysis ? (
          <div className="space-y-2 rounded-2xl bg-sandstone/60 p-4 text-xs text-ink-muted">
            Fetching local weather forecast (6h cache)...
          </div>
        ) : analysis.forecast.source === "unavailable" ? (
          <Alert variant="info" title={dict.mausamMargin.insufficientDataTitle}>
            Weather API offline or quota exceeded. Forecasts will resume automatically once connectivity returns.
          </Alert>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#EDF7D9]/75 px-4 py-3.5 text-xs">
              <div>
                <p className="font-semibold text-zinc-900 text-sm">
                  {analysis.signal.headline}
                </p>
                <p className="mt-0.5 font-semibold text-[#3B6607] uppercase tracking-wide text-[11px]">
                  {analysis.signal.actionDeadlineLabel}
                </p>
              </div>
              <div className="text-right tabular-inr">
                <span className="block text-[10px] text-zinc-600">
                  Est. Revenue Uplift
                </span>
                <strong className="font-[family-name:var(--font-display)] text-lg font-bold text-zinc-900">
                  {formatINR(analysis.totalEstimatedUpliftInr)}
                </strong>
              </div>
            </div>

            {analysis.insufficientHistory ? (
              <Alert variant="warning" title="Insufficient Signal History">
                Only {analysis.signalDayCount} matching {analysis.signal.signal} day(s) recorded in the last 30 days (minimum 10 needed for confident spike multipliers).
              </Alert>
            ) : null}

            {analysis.recommendations.length === 0 ? (
              <p className="rounded-2xl bg-sandstone/50 p-3.5 text-xs text-ink-muted">
                Current stock covers projected {analysis.signal.signal.toLowerCase()} demand (no gaps &gt; 5 units).
              </p>
            ) : (
              <div className="divide-y divide-black/[0.05] rounded-2xl border border-black/[0.05] bg-surface">
                {analysis.recommendations.map((rec) => (
                  <div
                    key={rec.productId}
                    className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground text-sm">
                          {rec.productName}
                        </span>
                        <Badge variant="saffron" className="tabular-inr">
                          {rec.correlationMultiplier}× spike
                        </Badge>
                      </div>
                      <p className="tabular-inr text-ink-secondary">
                        {analysis.signal.signal}-day avg: {rec.signalDailyAvg}{" "}
                        {rec.baseUnitLabel}/day · Current:{" "}
                        <strong>
                          {formatBaseQuantity(
                            rec.currentStock,
                            rec.baseUnitLabel,
                          )}
                        </strong>
                      </p>
                    </div>
                    <div className="text-right tabular-inr">
                      <span className="block text-[10px] text-ink-muted">
                        Suggested Order
                      </span>
                      <strong className="text-sm font-bold text-forest-ink">
                        +{rec.suggestedOrderQty} {rec.baseUnitLabel}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-2">
                {analysis.recommendations.length > 0 ? (
                  <a
                    href={buildSupplierWhatsAppUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center justify-center rounded-full bg-[#88C62A] px-5 py-2 text-xs font-bold text-zinc-900 shadow-xs hover:bg-[#74B816]"
                  >
                    {dict.mausamMargin.shareOrderCta} →
                  </a>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleDismiss}
                >
                  {dict.mausamMargin.dismissCta}
                </Button>
              </div>
              <span className="text-[10px] text-ink-muted">
                Suggestions only · Deterministic local demand model
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
