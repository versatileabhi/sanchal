import type {
  ProductPriceInsight,
  SastaSupplierReport,
  SmartOrderSupplierGroup,
} from "./types";

/**
 * Computes estimated monthly savings per product:
 * `potentialSavings = (currentSupplierAvgPrice - bestSupplierAvgPrice) × monthlyVolume`
 * and groups a draft Smart Order List by each product's ★ BEST supplier.
 */
export function computeSupplierSavingsAndOrders(input: {
  insights: ReadonlyArray<ProductPriceInsight>;
  totalInvoicesAnalyzed: number;
  windowDays?: number;
  now?: Date;
}): SastaSupplierReport {
  const now = input.now ?? new Date();
  const windowDays = input.windowDays ?? 90;

  let totalEstimatedSavingsPaise = 0;
  let overpayingProductCount = 0;
  const orderGroupsMap = new Map<string, SmartOrderSupplierGroup>();

  const enrichedInsights: ProductPriceInsight[] = input.insights.map((item) => {
    const best = item.suppliers.find((s) => s.isBest);
    const current =
      item.suppliers.find((s) => s.normalizedSupplierKey === item.currentSupplierKey) ??
      [...item.suppliers].sort((a, b) => b.avgPricePaise - a.avgPricePaise)[0];

    let savingsPaise = 0;
    if (
      best &&
      current &&
      best.normalizedSupplierKey !== current.normalizedSupplierKey &&
      current.avgPricePaise > best.avgPricePaise
    ) {
      savingsPaise = Math.round(
        (current.avgPricePaise - best.avgPricePaise) * item.monthlyVolumeUnits,
      );
      if (savingsPaise > 0) {
        overpayingProductCount += 1;
        totalEstimatedSavingsPaise += savingsPaise;
      }
    }

    if (best && item.monthlyVolumeUnits > 0) {
      const qtyRounded = Math.max(1, Math.round(item.monthlyVolumeUnits));
      let group = orderGroupsMap.get(best.normalizedSupplierKey);
      if (!group) {
        group = {
          supplierKey: best.normalizedSupplierKey,
          supplierName: best.displaySupplierName,
          items: [],
          totalEstimatedSpendPaise: 0,
          totalEstimatedSavingsPaise: 0,
        };
        orderGroupsMap.set(best.normalizedSupplierKey, group);
      }
      const lineSpend = Math.round(best.lastPricePaise * qtyRounded);
      group.items.push({
        productId: item.productId,
        productName: item.productName,
        suggestedMonthlyQty: qtyRounded,
        bestUnitPricePaise: best.lastPricePaise,
        estimatedSavingsPaise: savingsPaise,
      });
      group.totalEstimatedSpendPaise += lineSpend;
      group.totalEstimatedSavingsPaise += savingsPaise;
    }

    return {
      ...item,
      estimatedMonthlySavingsPaise: savingsPaise,
    };
  });

  enrichedInsights.sort(
    (a, b) =>
      b.estimatedMonthlySavingsPaise - a.estimatedMonthlySavingsPaise ||
      b.invoiceCountTotal - a.invoiceCountTotal,
  );

  const smartOrderGroups = Array.from(orderGroupsMap.values()).sort(
    (a, b) => b.totalEstimatedSavingsPaise - a.totalEstimatedSavingsPaise,
  );

  return {
    hasEnoughData: enrichedInsights.some((i) => i.bestSupplierKey !== null),
    totalInvoicesAnalyzed: input.totalInvoicesAnalyzed,
    overpayingProductCount,
    estimatedMonthlySavingsPaise: totalEstimatedSavingsPaise,
    windowDays,
    insights: enrichedInsights,
    smartOrderGroups,
    generatedAtIso: now.toISOString(),
  };
}
