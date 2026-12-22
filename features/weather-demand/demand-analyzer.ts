import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSaleWithItems } from "@/features/counter-sales/types";
import type { ProductDemandSignalStats, WeatherSignalType } from "./types";

const MIN_SIGNAL_DAYS_REQUIRED = 10;

function toIstDateKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function isWeekendDateKey(dateKey: string): boolean {
  const dt = new Date(`${dateKey}T00:00:00Z`);
  const day = dt.getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Computes per-product `normalDailyAvg` (excluding signal days over last 30 days)
 * and `signalDailyAvg` (on historical days matching `signalType`), plus correlation multiplier.
 * Requires >= 10 historical signal days for confident correlation; otherwise marks `insufficientData: true`.
 */
export function analyzeDemandBySignal(input: {
  products: ReadonlyArray<ProductCatalogItem>;
  sales: ReadonlyArray<CounterSaleWithItems>;
  signalType: WeatherSignalType;
  /** Optional map of IST date (`YYYY-MM-DD`) -> historical WeatherSignalType. */
  historicalSignalsByDate?: Record<string, WeatherSignalType>;
  now?: Date;
}): {
  insufficientHistory: boolean;
  signalDayCount: number;
  productStats: ProductDemandSignalStats[];
} {
  const now = input.now ?? new Date();
  const cutoffMs = now.getTime() - 30 * 86_400_000;
  const completedSales = input.sales.filter((s) => {
    if (s.status !== "COMPLETED") return false;
    const ms = Date.parse(s.created_at);
    return Number.isFinite(ms) && ms >= cutoffMs;
  });

  // Group sales quantities by (productId -> dateKey -> qty)
  const qtyByProductDate = new Map<string, Map<string, number>>();
  const activeDates = new Set<string>();

  for (const sale of completedSales) {
    const dateKey = toIstDateKey(sale.created_at);
    activeDates.add(dateKey);
    for (const item of sale.items) {
      let byDate = qtyByProductDate.get(item.product_id);
      if (!byDate) {
        byDate = new Map<string, number>();
        qtyByProductDate.set(item.product_id, byDate);
      }
      byDate.set(
        dateKey,
        (byDate.get(dateKey) ?? 0) + Number(item.quantity_base_units),
      );
    }
  }

  // Classify historical dates
  const signalDates = new Set<string>();
  const normalDates = new Set<string>();

  for (const dateKey of activeDates) {
    const mapped = input.historicalSignalsByDate?.[dateKey];
    const inferredSignal: WeatherSignalType =
      mapped ??
      (isWeekendDateKey(dateKey) ? "WEEKEND" : "NORMAL");

    if (input.signalType !== "NORMAL" && inferredSignal === input.signalType) {
      signalDates.add(dateKey);
    } else {
      normalDates.add(dateKey);
    }
  }

  // Also count explicitly mapped signal dates even if zero sales occurred on one of them
  if (input.historicalSignalsByDate) {
    for (const [dateKey, sig] of Object.entries(input.historicalSignalsByDate)) {
      if (sig === input.signalType) {
        signalDates.add(dateKey);
      }
    }
  }

  const signalDayCount = signalDates.size;
  const normalDayDenominator = Math.max(1, normalDates.size || 20);
  const insufficientHistory =
    input.signalType !== "NORMAL" && signalDayCount < MIN_SIGNAL_DAYS_REQUIRED;

  const productStats: ProductDemandSignalStats[] = [];

  for (const product of input.products) {
    if (!product.is_active) continue;
    const byDate = qtyByProductDate.get(product.id);

    let normalQtySum = 0;
    let signalQtySum = 0;

    if (byDate) {
      for (const [dateKey, qty] of byDate.entries()) {
        if (signalDates.has(dateKey)) {
          signalQtySum += qty;
        } else {
          normalQtySum += qty;
        }
      }
    }

    const normalDailyAvg = Number((normalQtySum / normalDayDenominator).toFixed(2));
    const signalDailyAvg =
      signalDayCount > 0
        ? Number((signalQtySum / signalDayCount).toFixed(2))
        : normalDailyAvg;
    const correlationMultiplier =
      normalDailyAvg > 0
        ? Number((signalDailyAvg / normalDailyAvg).toFixed(2))
        : signalDailyAvg > 0
          ? 2
          : 1;

    productStats.push({
      productId: product.id,
      productName: product.name,
      baseUnitLabel: product.base_unit_label,
      sellingPrice: product.selling_price,
      currentStock: product.quantityAvailableBaseUnits,
      normalDailyAvg,
      signalDailyAvg,
      correlationMultiplier,
      signalDayCount,
      insufficientData: insufficientHistory,
    });
  }

  return {
    insufficientHistory,
    signalDayCount,
    productStats,
  };
}
