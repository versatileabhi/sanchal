import { findUpcomingFestival } from "./festival-calendar";
import type { ClassifiedWeatherSignal, WeatherForecastSnapshot } from "./types";

/**
 * Deterministic classifier mapping weather forecast + festival/weekend calendar
 * into an actionable demand signal (`RAIN`, `HEAT`, `COLD`, `FESTIVAL`, `WEEKEND`, `NORMAL`).
 */
export function classifyWeatherSignal(
  forecast: WeatherForecastSnapshot,
): ClassifiedWeatherSignal {
  if (forecast.source === "unavailable") {
    return {
      signal: "NORMAL",
      confidencePct: 0,
      headline: "Weather forecast unavailable (offline or quota limit)",
      actionDeadlineLabel: "Check local weather before ordering",
      festivalName: null,
    };
  }

  // 1. Rain trigger: precipitation probability > 60%
  if (forecast.precipProbabilityPct > 60) {
    return {
      signal: "RAIN",
      confidencePct: Math.min(98, Math.max(62, Math.round(forecast.precipProbabilityPct))),
      headline: `${forecast.cityLabel}: Heavy rain expected (${Math.round(forecast.precipProbabilityPct)}% confidence)`,
      actionDeadlineLabel: "STOCK UP BEFORE 6 PM TODAY",
      festivalName: null,
    };
  }

  // 2. Heatwave trigger: max temp > 35°C
  if (forecast.maxTempC > 35) {
    const conf = Math.min(95, Math.round(70 + (forecast.maxTempC - 35) * 3));
    return {
      signal: "HEAT",
      confidencePct: conf,
      headline: `${forecast.cityLabel}: High heat expected (${Math.round(forecast.maxTempC)}°C)`,
      actionDeadlineLabel: "STOCK COLD DRINKS & DAIRY EARLY",
      festivalName: null,
    };
  }

  // 3. Cold trigger: min temp < 14°C
  if (forecast.minTempC < 14) {
    const conf = Math.min(92, Math.round(70 + (14 - forecast.minTempC) * 3));
    return {
      signal: "COLD",
      confidencePct: conf,
      headline: `${forecast.cityLabel}: Chilly weather expected (${Math.round(forecast.minTempC)}°C min)`,
      actionDeadlineLabel: "STOCK TEA, COFFEE & NOODLES",
      festivalName: null,
    };
  }

  // 4. Festival calendar trigger (within 2 days)
  const festival = findUpcomingFestival(forecast.targetDateIso, 2);
  if (festival) {
    return {
      signal: "FESTIVAL",
      confidencePct: 85,
      headline: `${festival.name} approaching (${festival.dateIso})`,
      actionDeadlineLabel: "PREPARE FESTIVAL STAPLES & SWEETS",
      festivalName: festival.name,
    };
  }

  // 5. Weekend trigger (Saturday / Sunday)
  const dt = new Date(`${forecast.targetDateIso}T00:00:00Z`);
  const day = dt.getUTCDay();
  if (day === 0 || day === 6) {
    return {
      signal: "WEEKEND",
      confidencePct: 76,
      headline: `${forecast.cityLabel}: Weekend footfall spike expected`,
      actionDeadlineLabel: "REVIEW TOP-MOVING SNACKS & DAIRY",
      festivalName: null,
    };
  }

  return {
    signal: "NORMAL",
    confidencePct: 72,
    headline: `${forecast.cityLabel}: Normal weather expected (${Math.round(forecast.maxTempC)}°C)`,
    actionDeadlineLabel: "STANDARD REORDER SCHEDULE",
    festivalName: null,
  };
}
