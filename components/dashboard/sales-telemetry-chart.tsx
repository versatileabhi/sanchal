"use client";

import { useMemo, useState } from "react";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import { formatINR } from "@/lib/utils/currency";
import { cn } from "@/lib/utils/cn";

function toIstDateKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function toShortIstLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(dt);
}

export function SalesTelemetryChart({
  sales,
  recordedSalesLabel,
}: {
  sales: CounterSaleWithItems[];
  recordedSalesLabel: string;
}) {
  const completedSales = useMemo(
    () => sales.filter((s) => s.status === "COMPLETED"),
    [sales],
  );

  const buckets = useMemo(() => {
    // Build 7-day IST trailing window ending today
    const now = new Date();
    const todayIst = toIstDateKey(now.toISOString());
    const [y, m, d] = todayIst.split("-").map(Number);
    const baseUtc = Date.UTC(y, (m ?? 1) - 1, d ?? 1);

    const dayKeys: string[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const dt = new Date(baseUtc - offset * 86_400_000);
      dayKeys.push(dt.toISOString().slice(0, 10));
    }

    const totals = new Map<string, { amount: number; count: number }>();
    for (const key of dayKeys) {
      totals.set(key, { amount: 0, count: 0 });
    }

    for (const sale of completedSales) {
      const key = toIstDateKey(sale.created_at);
      const entry = totals.get(key);
      if (entry) {
        entry.amount += sale.grand_total;
        entry.count += 1;
      }
    }

    return dayKeys.map((key) => ({
      dateKey: key,
      label: toShortIstLabel(key),
      amount: Math.round((totals.get(key)?.amount ?? 0) * 100) / 100,
      count: totals.get(key)?.count ?? 0,
    }));
  }, [completedSales]);

  const paymentMix = useMemo(() => {
    const totals = { CASH: 0, UPI: 0, KHATA: 0 };
    for (const sale of completedSales) {
      if (
        sale.payment_mode === "SPLIT" &&
        sale.payment_allocations &&
        sale.payment_allocations.length > 0
      ) {
        for (const alloc of sale.payment_allocations) {
          totals[alloc.paymentMode] += Number(alloc.amount);
        }
      } else if (sale.payment_mode !== "SPLIT") {
        totals[sale.payment_mode] += sale.grand_total;
      }
    }
    const grand = totals.CASH + totals.UPI + totals.KHATA;
    return [
      { mode: "CASH", label: "Cash", amount: totals.CASH, pct: grand > 0 ? Math.round((totals.CASH / grand) * 100) : 0, color: "bg-forest" },
      { mode: "UPI", label: "UPI", amount: totals.UPI, pct: grand > 0 ? Math.round((totals.UPI / grand) * 100) : 0, color: "bg-saffron" },
      { mode: "KHATA", label: "Khata", amount: totals.KHATA, pct: grand > 0 ? Math.round((totals.KHATA / grand) * 100) : 0, color: "bg-[#60A5FA]" },
    ];
  }, [completedSales]);

  const [activeIdx, setActiveIdx] = useState(6);
  const selectedBucket = buckets[activeIdx] ?? buckets[buckets.length - 1];
  const windowTotal = buckets.reduce((sum, b) => sum + b.amount, 0);
  const maxVal = Math.max(100, ...buckets.map((b) => b.amount));

  // SVG coordinates (width 640, height 180, padX 24, padTop 20, padBot 24)
  const width = 640;
  const height = 180;
  const padX = 24;
  const padTop = 20;
  const padBot = 24;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBot;

  const points = buckets.map((b, idx) => {
    const x = padX + (idx / Math.max(1, buckets.length - 1)) * plotW;
    const y = padTop + plotH - (b.amount / maxVal) * plotH;
    return { x, y, ...b };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    points.length > 0
      ? `${linePath} L${points[points.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L${points[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
      : "";
  const activePoint = points[activeIdx] ?? points[points.length - 1];

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <Card className="lg:col-span-8">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>7-Day Sales Telemetry</CardTitle>
              <CardDescription className="tabular-inr">
                {recordedSalesLabel} across trailing 7 IST days (hover or select day)
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={windowTotal > 0 ? "forest" : "neutral"} className="tabular-inr">
                {formatINR(windowTotal)}
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Interactive Crosshair Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-border-warm bg-sandstone/70 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-none bg-forest" />
              <span className="font-semibold text-foreground tabular-inr">
                {selectedBucket?.label}
              </span>
              <span className="text-ink-muted">·</span>
              <span className="tabular-inr text-ink-secondary">
                {selectedBucket?.count ?? 0} sale(s)
              </span>
            </div>
            <span className="tabular-inr font-[family-name:var(--font-display)] text-sm font-bold text-foreground">
              {formatINR(selectedBucket?.amount ?? 0)}
            </span>
          </div>

          <div className="relative w-full overflow-hidden rounded-none border border-border-warm bg-sandstone/50 p-3">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-44 w-full overflow-visible"
              role="img"
              aria-label="7-day GallaFlow recorded sales telemetry chart"
            >
              <defs>
                <linearGradient id="gfAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent-forest)" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="var(--accent-forest)" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Subtle horizontal grid hairlines */}
              {[0, 0.33, 0.66, 1].map((ratio) => {
                const y = padTop + plotH * (1 - ratio);
                return (
                  <line
                    key={ratio}
                    x1={padX}
                    y1={y}
                    x2={width - padX}
                    y2={y}
                    stroke="var(--chart-grid)"
                    strokeWidth="1"
                  />
                );
              })}

              {areaPath ? <path d={areaPath} fill="url(#gfAreaGrad)" /> : null}
              {linePath ? (
                <path
                  d={linePath}
                  fill="none"
                  stroke="var(--accent-forest)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}

              {activePoint ? (
                <>
                  <line
                    x1={activePoint.x}
                    y1={padTop}
                    x2={activePoint.x}
                    y2={padTop + plotH}
                    stroke="var(--chart-crosshair)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  <circle
                    cx={activePoint.x}
                    cy={activePoint.y}
                    r="5"
                    fill="var(--surface-card)"
                    stroke="var(--ink-primary)"
                    strokeWidth="2"
                  />
                </>
              ) : null}

              {points.map((pt, idx) => (
                <circle
                  key={pt.dateKey}
                  cx={pt.x}
                  cy={pt.y}
                  r="14"
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => setActiveIdx(idx)}
                />
              ))}
            </svg>

            {/* Day Pill Selector matching reference image */}
            <div className="mt-2 grid grid-cols-7 gap-1 text-center">
              {buckets.map((b, idx) => {
                const isSelected = idx === activeIdx;
                return (
                  <button
                    key={b.dateKey}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    className={cn(
                      "rounded-none py-1 text-[11px] font-medium transition-colors tabular-inr",
                      isSelected
                        ? "bg-foreground text-background font-semibold"
                        : "text-ink-muted hover:text-foreground",
                    )}
                  >
                    {b.label}
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-4">
        <CardHeader>
          <CardTitle>Payment Mode Mix</CardTitle>
          <CardDescription className="tabular-inr">
            Last {completedSales.length} completed counter sale(s)
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {completedSales.length === 0 ? (
            <p className="rounded-none border border-border-warm bg-sandstone/60 p-4 text-xs leading-relaxed text-ink-muted">
              No completed counter sales yet. Record a Quick Sale to see Cash,
              UPI, and Khata telemetry here.
            </p>
          ) : (
            <div className="space-y-3.5">
              {paymentMix.map((row) => (
                <div key={row.mode} className="space-y-1.5">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-medium text-foreground">
                      {row.label}
                    </span>
                    <span className="tabular-inr text-ink-secondary">
                      {formatINR(row.amount)} · {row.pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-none bg-sandstone">
                    <div
                      className={cn("h-full rounded-none transition-all duration-300", row.color)}
                      style={{ width: `${Math.max(0, Math.min(100, row.pct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-none border border-border-warm bg-sandstone/60 p-3 text-[11px] leading-relaxed text-ink-muted">
            UPI statuses remain strictly separated into <code>INITIATED</code>{" "}
            and <code>MERCHANT_MARKED_RECEIVED</code> unless provider-verified.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
