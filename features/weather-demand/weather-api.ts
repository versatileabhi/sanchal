import type { WeatherForecastSnapshot } from "./types";

const WEATHER_CACHE_PREFIX = "gallaflow_weather_cache_v1:";
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_PUNE_COORDS = { latitude: 18.5204, longitude: 73.8567, cityLabel: "Pune" };

function getTomorrowIsoIst(now = new Date()): string {
  const tomorrow = new Date(now.getTime() + 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(tomorrow);
}

export function readCachedWeather(
  cacheKey: string,
  nowMs = Date.now(),
): WeatherForecastSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${WEATHER_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeatherForecastSnapshot;
    const fetchedMs = Date.parse(parsed.fetchedAtIso);
    if (!Number.isFinite(fetchedMs) || nowMs - fetchedMs > SIX_HOURS_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedWeather(
  cacheKey: string,
  snapshot: WeatherForecastSnapshot,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${WEATHER_CACHE_PREFIX}${cacheKey}`,
      JSON.stringify(snapshot),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function createDemoRainForecast(now = new Date()): WeatherForecastSnapshot {
  return {
    cityLabel: "Pune",
    targetDateIso: getTomorrowIsoIst(now),
    precipProbabilityPct: 87,
    maxTempC: 25,
    minTempC: 20,
    conditionSummary: "Heavy monsoon shower expected tomorrow",
    source: "demo-fixture",
    fetchedAtIso: now.toISOString(),
  };
}

/**
 * Client-side free-tier forecast fetcher:
 * 1. Checks 6-hour localStorage cache.
 * 2. Uses OpenWeatherMap free 5-day/3h forecast if `NEXT_PUBLIC_OPENWEATHER_API_KEY` is configured,
 *    otherwise uses free Open-Meteo API (no key required).
 * 3. Never throws on network/quota failure — degrades cleanly to `source: "unavailable"`.
 */
export async function fetchTomorrowWeatherForecast(options?: {
  latitude?: number;
  longitude?: number;
  cityLabel?: string;
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<WeatherForecastSnapshot> {
  const lat = options?.latitude ?? DEFAULT_PUNE_COORDS.latitude;
  const lon = options?.longitude ?? DEFAULT_PUNE_COORDS.longitude;
  const cityLabel = options?.cityLabel ?? DEFAULT_PUNE_COORDS.cityLabel;
  const now = options?.now ?? new Date();
  const targetDateIso = getTomorrowIsoIst(now);
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;

  const cached = readCachedWeather(cacheKey, now.getTime());
  if (cached && cached.targetDateIso === targetDateIso) {
    return cached;
  }

  const doFetch = options?.fetchImpl ?? (typeof fetch !== "undefined" ? fetch : null);
  if (!doFetch) {
    return {
      cityLabel,
      targetDateIso,
      precipProbabilityPct: 0,
      maxTempC: 28,
      minTempC: 21,
      conditionSummary: "Unavailable",
      source: "unavailable",
      fetchedAtIso: now.toISOString(),
    };
  }

  const owmKey =
    typeof process !== "undefined"
      ? process.env.NEXT_PUBLIC_OPENWEATHER_API_KEY?.trim()
      : undefined;

  if (owmKey) {
    try {
      const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&units=metric&appid=${encodeURIComponent(owmKey)}`;
      const res = await doFetch(url);
      if (res.ok) {
        const json = (await res.json()) as {
          city?: { name?: string };
          list?: Array<{
            dt_txt?: string;
            pop?: number;
            main?: { temp_max?: number; temp_min?: number };
            weather?: Array<{ description?: string }>;
          }>;
        };
        const tomorrowSlots = (json.list ?? []).filter((entry) =>
          entry.dt_txt?.startsWith(targetDateIso),
        );
        const slots = tomorrowSlots.length > 0 ? tomorrowSlots : (json.list ?? []).slice(0, 8);
        if (slots.length > 0) {
          const maxPop = Math.max(...slots.map((s) => Math.round((s.pop ?? 0) * 100)));
          const maxTemp = Math.max(...slots.map((s) => s.main?.temp_max ?? 28));
          const minTemp = Math.min(...slots.map((s) => s.main?.temp_min ?? 21));
          const snapshot: WeatherForecastSnapshot = {
            cityLabel: json.city?.name || cityLabel,
            targetDateIso,
            precipProbabilityPct: maxPop,
            maxTempC: Number(maxTemp.toFixed(1)),
            minTempC: Number(minTemp.toFixed(1)),
            conditionSummary: slots[0]?.weather?.[0]?.description ?? "Forecast",
            source: "openweathermap",
            fetchedAtIso: now.toISOString(),
          };
          writeCachedWeather(cacheKey, snapshot);
          return snapshot;
        }
      }
    } catch {
      // Fall through to free Open-Meteo or unavailable
    }
  }

  // Free Open-Meteo forecast fallback (no API key, CORS-enabled)
  try {
    const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata`;
    const res = await doFetch(meteoUrl);
    if (res.ok) {
      const json = (await res.json()) as {
        daily?: {
          time?: string[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: number[];
        };
      };
      const idx = (json.daily?.time ?? []).findIndex((t) => t === targetDateIso);
      const useIdx = idx >= 0 ? idx : 1;
      const maxTemp = json.daily?.temperature_2m_max?.[useIdx];
      const minTemp = json.daily?.temperature_2m_min?.[useIdx];
      const pop = json.daily?.precipitation_probability_max?.[useIdx];
      if (maxTemp !== undefined && minTemp !== undefined && pop !== undefined) {
        const snapshot: WeatherForecastSnapshot = {
          cityLabel,
          targetDateIso,
          precipProbabilityPct: Math.round(pop),
          maxTempC: Number(maxTemp.toFixed(1)),
          minTempC: Number(minTemp.toFixed(1)),
          conditionSummary: pop > 60 ? "Rain expected" : "Clear / mild",
          source: "open-meteo",
          fetchedAtIso: now.toISOString(),
        };
        writeCachedWeather(cacheKey, snapshot);
        return snapshot;
      }
    }
  } catch {
    // Graceful degradation below
  }

  return {
    cityLabel,
    targetDateIso,
    precipProbabilityPct: 0,
    maxTempC: 28,
    minTempC: 21,
    conditionSummary: "Unavailable",
    source: "unavailable",
    fetchedAtIso: now.toISOString(),
  };
}
