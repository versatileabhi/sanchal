export type HealthScoreStatus = "COMPLETE" | "PROVISIONAL" | "INSUFFICIENT_DATA";

export interface LowStockProductSignal {
  productId: string;
  productName: string;
  baseUnitLabel: string;
  available: number;
  reorderLevel: number;
}

export interface NearExpiryBatchSignal {
  batchId: string;
  productId: string;
  productName: string;
  batchKind: "DEFAULT_MANUAL" | "PURCHASE";
  batchCode: string | null;
  expiryDate: string;
  daysRemaining: number;
  quantityOnHand: number;
  baseUnitLabel: string;
  estimatedValueInr: number;
}

export interface StoreHealthReport {
  status: HealthScoreStatus;
  isComplete: boolean;
  overallScore: number | null;
  expiryWindowDays: number;
  windowStartIso: string;
  windowEndIso: string;
  calculatedAtIso: string;
  disclaimer: string;
  reasons: string[];
  stockReadiness: {
    hasData: boolean;
    score: number | null;
    configuredPriorityCount: number;
    readyCount: number;
    unconfiguredProductCount: number;
    lowStockItems: LowStockProductSignal[];
  };
  expiryExposure: {
    hasData: boolean;
    score: number | null;
    trackedBatchCount: number;
    untrackedNoExpiryBatchCount: number;
    totalTrackedBaseUnits: number;
    nearExpiryBaseUnits: number;
    totalTrackedValueInr: number;
    nearExpiryValueInr: number;
    nearExpiryBatches: NearExpiryBatchSignal[];
  };
}
