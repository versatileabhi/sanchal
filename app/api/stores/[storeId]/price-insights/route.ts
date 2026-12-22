import { getCurrentMerchantContext } from "@/features/auth/service";
import { analyzeSupplierPrices } from "@/features/sasta-supplier/price-analyzer";
import { extractSupplierPricePoints } from "@/features/sasta-supplier/price-extractor";
import { computeSupplierSavingsAndOrders } from "@/features/sasta-supplier/savings-calculator";
import { groupSupplierNames } from "@/features/sasta-supplier/supplier-matcher";
import type { SupplierPricePoint } from "@/features/sasta-supplier/types";
import type {
  InvoiceDetailResponse,
  PurchaseInvoiceLineRecord,
  PurchaseInvoiceRecord,
} from "@/features/purchases/types";
import { errorResponse, okResponse } from "@/lib/api/response";
import { handleStoreRouteError, isValidUuid } from "@/lib/api/store-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

interface RawPriceHistoryRow {
  id: string;
  store_id: string;
  supplier_name: string;
  product_name: string;
  product_id: string | null;
  unit_price_paise: number;
  quantity: number;
  invoice_date: string;
  invoice_number: string | null;
  ocr_confidence: number | null;
  source_invoice_id: string | null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ storeId: string }> },
) {
  try {
    const { storeId } = await context.params;
    if (!isValidUuid(storeId)) {
      return errorResponse("INVALID_STORE_ID", "Invalid store ID.", 400);
    }

    const supabase = await createSupabaseServerClient();
    const merchant = await getCurrentMerchantContext(supabase);
    if (!merchant) {
      return errorResponse("UNAUTHENTICATED", "Sign in required.", 401);
    }

    // 1. Prefer append-only supplier_price_history rows
    const { data: historyRows, error: histErr } = await supabase
      .from("supplier_price_history")
      .select("*")
      .eq("store_id", storeId)
      .order("invoice_date", { ascending: false })
      .limit(500)
      .returns<RawPriceHistoryRow[]>();

    let points: SupplierPricePoint[] = [];

    if (!histErr && historyRows && historyRows.length > 0) {
      const grouped = groupSupplierNames(historyRows.map((r) => r.supplier_name));
      points = historyRows
        .filter((r) => (r.ocr_confidence ?? 0) >= 0.8)
        .map((r) => ({
          id: r.id,
          storeId: r.store_id,
          supplierName: grouped.get(r.supplier_name)?.displayName ?? r.supplier_name,
          normalizedSupplierKey:
            grouped.get(r.supplier_name)?.canonicalKey ??
            r.supplier_name.toLowerCase(),
          productName: r.product_name,
          productId: r.product_id,
          unitPricePaise: Number(r.unit_price_paise),
          quantity: Number(r.quantity),
          invoiceDate: r.invoice_date,
          invoiceNumber: r.invoice_number,
          ocrConfidence: Number(r.ocr_confidence ?? 0.8),
          sourceInvoiceId: r.source_invoice_id,
        }));
    } else {
      // 2. Fallback: extract from confirmed purchase_invoices + purchase_invoice_lines
      const [invRes, lineRes] = await Promise.all([
        supabase
          .from("purchase_invoices")
          .select("*")
          .eq("store_id", storeId)
          .eq("status", "CONFIRMED")
          .order("created_at", { ascending: false })
          .limit(100)
          .returns<PurchaseInvoiceRecord[]>(),
        supabase
          .from("purchase_invoice_lines")
          .select("*")
          .eq("store_id", storeId)
          .gte("confidence", 0.8)
          .limit(500)
          .returns<PurchaseInvoiceLineRecord[]>(),
      ]);

      const invoices = invRes.data ?? [];
      const lines = lineRes.data ?? [];
      const detailsByInvoiceId: Record<string, InvoiceDetailResponse> = {};
      for (const inv of invoices) {
        detailsByInvoiceId[inv.id] = {
          invoice: inv,
          latestJob: null,
          lines: lines.filter((l) => l.invoice_id === inv.id),
        };
      }
      points = extractSupplierPricePoints({
        invoices,
        detailsByInvoiceId,
      });
    }

    const analyzed = analyzeSupplierPrices({ points, windowDays: 90 });
    const report = computeSupplierSavingsAndOrders({
      insights: analyzed.insights,
      totalInvoicesAnalyzed: analyzed.totalInvoicesAnalyzed,
      windowDays: 90,
    });

    return okResponse({ report }, 200);
  } catch (error) {
    return handleStoreRouteError(error, "Unable to compute supplier price insights.");
  }
}
