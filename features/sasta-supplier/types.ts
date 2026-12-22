export interface SupplierPricePoint {
  id: string;
  storeId: string;
  supplierName: string;
  normalizedSupplierKey: string;
  productName: string;
  productId: string | null;
  unitPricePaise: number;
  quantity: number;
  invoiceDate: string;
  invoiceNumber: string | null;
  ocrConfidence: number;
  sourceInvoiceId: string | null;
}

export interface SupplierPriceComparisonRow {
  normalizedSupplierKey: string;
  displaySupplierName: string;
  invoiceCount: number;
  lastPricePaise: number;
  avgPricePaise: number;
  minPricePaise: number;
  maxPricePaise: number;
  trendDirection: "up" | "down" | "stable";
  trendPercent: number;
  isBest: boolean;
  eligibleForBestComparison: boolean;
}

export interface ProductPriceInsight {
  productKey: string;
  productId: string | null;
  productName: string;
  invoiceCountTotal: number;
  monthlyVolumeUnits: number;
  currentSupplierKey: string | null;
  bestSupplierKey: string | null;
  estimatedMonthlySavingsPaise: number;
  suppliers: SupplierPriceComparisonRow[];
}

export interface SmartOrderSupplierGroup {
  supplierKey: string;
  supplierName: string;
  items: Array<{
    productId: string | null;
    productName: string;
    suggestedMonthlyQty: number;
    bestUnitPricePaise: number;
    estimatedSavingsPaise: number;
  }>;
  totalEstimatedSpendPaise: number;
  totalEstimatedSavingsPaise: number;
}

export interface SastaSupplierReport {
  hasEnoughData: boolean;
  totalInvoicesAnalyzed: number;
  overpayingProductCount: number;
  estimatedMonthlySavingsPaise: number;
  windowDays: number;
  insights: ProductPriceInsight[];
  smartOrderGroups: SmartOrderSupplierGroup[];
  generatedAtIso: string;
}
