export type WeatherSignalType =
  | "RAIN"
  | "HEAT"
  | "COLD"
  | "FESTIVAL"
  | "WEEKEND"
  | "NORMAL";

export interface WeatherForecastSnapshot {
  cityLabel: string;
  targetDateIso: string;
  precipProbabilityPct: number;
  maxTempC: number;
  minTempC: number;
  conditionSummary: string;
  source: "openweathermap" | "open-meteo" | "demo-fixture" | "unavailable";
  fetchedAtIso: string;
}

export interface FestivalEntry {
  name: string;
  dateIso: string;
  boostCategories: string[];
}

export interface ClassifiedWeatherSignal {
  signal: WeatherSignalType;
  confidencePct: number;
  headline: string;
  actionDeadlineLabel: string;
  festivalName: string | null;
}

export interface ProductDemandSignalStats {
  productId: string;
  productName: string;
  baseUnitLabel: string;
  sellingPrice: number;
  currentStock: number;
  normalDailyAvg: number;
  signalDailyAvg: number;
  correlationMultiplier: number;
  signalDayCount: number;
  insufficientData: boolean;
}

export interface StockGapRecommendation {
  productId: string;
  productName: string;
  baseUnitLabel: string;
  sellingPrice: number;
  currentStock: number;
  signalDailyAvg: number;
  normalDailyAvg: number;
  correlationMultiplier: number;
  suggestedOrderQty: number;
  estimatedRevenueUpliftInr: number;
}

export interface MausamMarginAnalysis {
  signal: ClassifiedWeatherSignal;
  forecast: WeatherForecastSnapshot;
  insufficientHistory: boolean;
  signalDayCount: number;
  recommendations: StockGapRecommendation[];
  totalEstimatedUpliftInr: number;
}
