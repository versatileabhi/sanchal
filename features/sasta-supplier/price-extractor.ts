import type {
  InvoiceDetailResponse,
  PurchaseInvoiceLineRecord,
  PurchaseInvoiceRecord,
} from "@/features/purchases/types";
import { groupSupplierNames } from "./supplier-matcher";
import type { SupplierPricePoint } from "./types";

const MIN_OCR_CONFIDENCE = 0.8;

/**
 * Extracts verified supplier price points from confirmed/verified OCR invoices.
 * Strictly excludes unconfirmed invoices (`status !== "CONFIRMED"`) and
 * low-confidence OCR lines (`confidence < 0.8`).
 */
export function extractSupplierPricePoints(input: {
  invoices: ReadonlyArray<PurchaseInvoiceRecord>;
  detailsByInvoiceId: Record<string, InvoiceDetailResponse>;
  productNamesById?: Record<string, string>;
}): SupplierPricePoint[] {
  const rawNames: string[] = [];
  for (const inv of input.invoices) {
    if (inv.supplier_name_extracted?.trim()) {
      rawNames.push(inv.supplier_name_extracted.trim());
    }
  }
  const supplierGroups = groupSupplierNames(rawNames);
  const points: SupplierPricePoint[] = [];

  for (const invoice of input.invoices) {
    // Accept only merchant-confirmed invoices
    if (invoice.status !== "CONFIRMED") continue;

    const detail = input.detailsByInvoiceId[invoice.id];
    const lines: ReadonlyArray<PurchaseInvoiceLineRecord> = detail?.lines ?? [];
    const rawSupplier =
      invoice.supplier_name_extracted?.trim() || "Unknown Supplier";
    const grouped = supplierGroups.get(rawSupplier);
    const normalizedSupplierKey =
      grouped?.canonicalKey ?? rawSupplier.toLowerCase();
    const displaySupplier = grouped?.displayName ?? rawSupplier;
    const invoiceDate =
      invoice.invoice_date || invoice.created_at.slice(0, 10);

    for (const line of lines) {
      if (line.review_status === "REJECTED") continue;
      const conf = line.confidence;
      if (conf === null || conf < MIN_OCR_CONFIDENCE) continue;

      const qty =
        line.quantity_base_units && line.quantity_base_units > 0
          ? Number(line.quantity_base_units)
          : line.quantity_purchased && line.quantity_purchased > 0
            ? Number(line.quantity_purchased)
            : 0;
      if (qty <= 0) continue;

      let unitPriceRupees = 0;
      if (
        line.inventory_cost_per_base_unit !== null &&
        line.inventory_cost_per_base_unit > 0
      ) {
        unitPriceRupees = Number(line.inventory_cost_per_base_unit);
      } else if (line.line_total_payable !== null && line.line_total_payable > 0) {
        unitPriceRupees = Number(line.line_total_payable) / qty;
      } else if (line.unit_rate_ex_tax !== null && line.unit_rate_ex_tax > 0) {
        unitPriceRupees = Number(line.unit_rate_ex_tax);
      }

      const unitPricePaise = Math.round(unitPriceRupees * 100);
      if (!Number.isSafeInteger(unitPricePaise) || unitPricePaise <= 0) continue;

      const productName =
        (line.matched_product_id &&
          input.productNamesById?.[line.matched_product_id]) ||
        line.proposed_product_name?.trim() ||
        line.raw_description.trim();

      points.push({
        id: `${invoice.id}:${line.id}`,
        storeId: invoice.store_id,
        supplierName: displaySupplier,
        normalizedSupplierKey,
        productName,
        productId: line.matched_product_id,
        unitPricePaise,
        quantity: qty,
        invoiceDate,
        invoiceNumber: invoice.invoice_number,
        ocrConfidence: conf,
        sourceInvoiceId: invoice.id,
      });
    }
  }

  return points;
}
