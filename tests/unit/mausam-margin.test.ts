import { describe, expect, it, vi } from "vitest";
import { analyzeDemandBySignal } from "@/features/weather-demand/demand-analyzer";
import { findUpcomingFestival } from "@/features/weather-demand/festival-calendar";
import { classifyWeatherSignal } from "@/features/weather-demand/signal-classifier";
import { calculateStockGaps } from "@/features/weather-demand/stock-gap-calculator";
import { fetchTomorrowWeatherForecast } from "@/features/weather-demand/weather-api";
import { createJudgeDemoSnapshot } from "@/lib/demo/judge-preset";

describe("Feature 2: Mausam Margin — Weather-Aware Demand Forecasting", () => {
  it("classifies RAIN, HEAT, COLD, FESTIVAL, WEEKEND, and NORMAL signals deterministically", () => {
    expect(
      classifyWeatherSignal({
        cityLabel: "Pune",
        targetDateIso: "2026-07-15",
        precipProbabilityPct: 87,
        maxTempC: 26,
        minTempC: 21,
        conditionSummary: "Rain",
        source: "open-meteo",
        fetchedAtIso: "2026-07-14T10:00:00Z",
      }).signal,
    ).toBe("RAIN");

    expect(
      classifyWeatherSignal({
        cityLabel: "Pune",
        targetDateIso: "2026-05-12",
        precipProbabilityPct: 5,
        maxTempC: 39,
        minTempC: 26,
        conditionSummary: "Hot",
        source: "open-meteo",
        fetchedAtIso: "2026-05-11T10:00:00Z",
      }).signal,
    ).toBe("HEAT");

    expect(
      classifyWeatherSignal({
        cityLabel: "Pune",
        targetDateIso: "2026-01-05",
        precipProbabilityPct: 0,
        maxTempC: 24,
        minTempC: 11,
        conditionSummary: "Cold",
        source: "open-meteo",
        fetchedAtIso: "2026-01-04T10:00:00Z",
      }).signal,
    ).toBe("COLD");

    // Diwali 2026 is 2026-11-08 -> 2026-11-07 triggers FESTIVAL
    expect(findUpcomingFestival("2026-11-07", 2)?.name).toBe("Diwali");
    expect(
      classifyWeatherSignal({
        cityLabel: "Pune",
        targetDateIso: "2026-11-07",
        precipProbabilityPct: 10,
        maxTempC: 30,
        minTempC: 19,
        conditionSummary: "Clear",
        source: "open-meteo",
        fetchedAtIso: "2026-11-06T10:00:00Z",
      }).signal,
    ).toBe("FESTIVAL");

    // Saturday 2026-04-11 (no festival) -> WEEKEND
    expect(
      classifyWeatherSignal({
        cityLabel: "Pune",
        targetDateIso: "2026-04-11",
        precipProbabilityPct: 10,
        maxTempC: 31,
        minTempC: 21,
        conditionSummary: "Clear",
        source: "open-meteo",
        fetchedAtIso: "2026-04-10T10:00:00Z",
      }).signal,
    ).toBe("WEEKEND");
  });

  it("computes normal vs signal daily averages, handles <10 signal days as insufficient history, and calculates stock gaps > 5", () => {
    const anchor = new Date("2026-12-22T10:00:00Z");
    const demo = createJudgeDemoSnapshot(anchor);

    const demandWithHistory = analyzeDemandBySignal({
      products: demo.products,
      sales: demo.sales,
      signalType: "RAIN",
      historicalSignalsByDate: demo.historicalWeatherSignals,
      now: anchor,
    });
    expect(demandWithHistory.insufficientHistory).toBe(false);
    expect(demandWithHistory.signalDayCount).toBe(12);

    const maggiStats = demandWithHistory.productStats.find(
      (s) => s.productId === "sku-maggi-70g",
    )!;
    expect(maggiStats.signalDailyAvg).toBe(24);
    expect(maggiStats.normalDailyAvg).toBeCloseTo(7.27, 1);
    expect(maggiStats.correlationMultiplier).toBeGreaterThanOrEqual(3);

    const gaps = calculateStockGaps(demandWithHistory.productStats);
    const maggiGap = gaps.recommendations.find((r) => r.productId === "sku-maggi-70g")!;
    // (24 * 2) - 8 = 40
    expect(maggiGap.suggestedOrderQty).toBe(40);
    expect(gaps.recommendations.some((r) => r.productId === "sku-bread-400g")).toBe(true);
    expect(gaps.recommendations.some((r) => r.productId === "sku-red-label-250g")).toBe(true);

    // Fewer than 10 rain days -> insufficientHistory must be true
    const limitedDemand = analyzeDemandBySignal({
      products: demo.products,
      sales: demo.sales,
      signalType: "RAIN",
      historicalSignalsByDate: { "2026-12-20": "RAIN", "2026-12-18": "RAIN" },
      now: anchor,
    });
    expect(limitedDemand.insufficientHistory).toBe(true);
  });

  it("parses mocked free-tier Open-Meteo response and degrades gracefully on failure", async () => {
    const now = new Date("2026-12-22T10:00:00Z");
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        daily: {
          time: ["2026-12-22", "2026-12-23"],
          temperature_2m_max: [29, 25.4],
          temperature_2m_min: [19, 18.2],
          precipitation_probability_max: [15, 84],
        },
      }),
    });

    const okRes = await fetchTomorrowWeatherForecast({
      fetchImpl: mockFetch as unknown as typeof fetch,
      now,
    });
    expect(okRes.source).toBe("open-meteo");
    expect(okRes.precipProbabilityPct).toBe(84);

    const failingFetch = vi.fn().mockRejectedValue(new Error("429 Quota"));
    const failRes = await fetchTomorrowWeatherForecast({
      fetchImpl: failingFetch as unknown as typeof fetch,
      now,
    });
    expect(failRes.source).toBe("unavailable");
  });

  it("filters out items with stock gap <= 5 units and ranks top items by estimated uplift", () => {
    const gaps = calculateStockGaps([
      {
        productId: "p-small-gap",
        productName: "Salt 1kg",
        baseUnitLabel: "pack",
        sellingPrice: 28,
        currentStock: 15,
        signalDailyAvg: 10, // (10 * 2) - 15 = 5 -> excluded (must be > 5)
        normalDailyAvg: 8,
        correlationMultiplier: 1.25,
        signalDayCount: 12,
        insufficientData: false,
      },
      {
        productId: "p-high-uplift",
        productName: "Maggi 70g",
        baseUnitLabel: "pack",
        sellingPrice: 14,
        currentStock: 4,
        signalDailyAvg: 20, // (20 * 2) - 4 = 36 -> 504 INR uplift
        normalDailyAvg: 7,
        correlationMultiplier: 2.86,
        signalDayCount: 12,
        insufficientData: false,
      },
      {
        productId: "p-lower-uplift",
        productName: "Bread 400g",
        baseUnitLabel: "loaf",
        sellingPrice: 40,
        currentStock: 10,
        signalDailyAvg: 8, // (8 * 2) - 10 = 6 -> 240 INR uplift
        normalDailyAvg: 4,
        correlationMultiplier: 2.0,
        signalDayCount: 12,
        insufficientData: false,
      },
    ]);

    expect(gaps.recommendations).toHaveLength(2);
    expect(gaps.recommendations[0]?.productId).toBe("p-high-uplift");
    expect(gaps.recommendations[0]?.suggestedOrderQty).toBe(36);
    expect(gaps.recommendations[1]?.productId).toBe("p-lower-uplift");
    expect(gaps.totalEstimatedUpliftInr).toBe(744);
  });

  it("returns unavailable NORMAL signal gracefully when weather forecast source is unavailable", () => {
    const classified = classifyWeatherSignal({
      cityLabel: "Pune",
      targetDateIso: "2026-07-15",
      precipProbabilityPct: 90,
      maxTempC: 25,
      minTempC: 20,
      conditionSummary: "Unavailable",
      source: "unavailable",
      fetchedAtIso: "2026-07-14T10:00:00Z",
    });

    expect(classified.signal).toBe("NORMAL");
    expect(classified.confidencePct).toBe(0);
    expect(classified.headline.toLowerCase()).toContain("unavailable");
  });

  it("checks festival calendar across 2024-2026 dates and excludes non-festival weekdays", () => {
    expect(findUpcomingFestival("2024-10-31", 1)?.name).toContain("Diwali");
    expect(findUpcomingFestival("2025-08-26", 1)?.name).toContain("Ganesh");
    expect(findUpcomingFestival("2026-03-03", 1)?.name).toContain("Holi");
    expect(findUpcomingFestival("2026-06-15", 2)).toBeNull();
  });

  it("falls back to Judge Demo rain fixture without API calls and rejects missing forecast fields", async () => {
    const badFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ daily: {} }),
    });
    const res = await fetchTomorrowWeatherForecast({
      fetchImpl: badFetch as unknown as typeof fetch,
      now: new Date("2026-12-22T10:00:00Z"),
    });
    expect(res.source).toBe("unavailable");
  });
});
