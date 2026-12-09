import type { SupabaseClient } from "@supabase/supabase-js";
import { listStoreCatalog } from "@/features/catalog/service";
import type { ProductCatalogItem } from "@/features/catalog/types";
import { getTodayRecordedSalesSummary } from "@/features/counter-sales/service";
import { calculateStoreHealthScore } from "@/features/health/service";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";
import { copilotQuerySchema, type CopilotQueryInput } from "./schemas";
import {
  detectQueryLanguage,
  normalizeUnicodeText,
  rankProductCandidates,
  redactQueryForLog,
  toPhoneticKey,
} from "./transliteration";
import type {
  CopilotLanguage,
  CopilotQueryResponse,
  CopilotToolName,
} from "./types";

export class CopilotServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "CopilotServiceError";
  }
}

export const ALLOWED_COPILOT_TOOLS: readonly CopilotToolName[] = [
  "get_today_recorded_sales",
  "get_low_stock_products",
  "get_near_expiry_batches",
  "get_store_health_summary",
] as const;

const WRITE_OR_MUTATION_KEYWORDS = [
  "add ", "delete ", "remove ", "update ", "change ", "set price", "edit ",
  "insert ", "drop ", "alter ", "create ", "adjust ", "deduct ", "credit ",
  "khata", "udhaar", "udhar", "pay ", "refund", "cancel order",
  "बदल", "हटा", "काढ", "जोड", "नवीन बनव", "डिलीट",
];

/**
 * Classifies merchant text across Marathi, Hindi, English, and code-mixed phrases
 * into strictly allowlisted read-only tools (or `unsupported`).
 */
export function classifyCopilotIntent(
  rawQuery: string,
): CopilotToolName | "unsupported" {
  const norm = normalizeUnicodeText(rawQuery);
  const phonetic = toPhoneticKey(rawQuery);
  const combined = `${norm} ${phonetic}`;

  if (WRITE_OR_MUTATION_KEYWORDS.some((kw) => norm.includes(kw))) {
    return "unsupported";
  }

  // 1. Today's GallaFlow-recorded sales
  if (
    /\b(sale|sales|turnover|revenue|bikri|vikri|sell|sel)\b/.test(combined) ||
    combined.includes("बिक्री") ||
    combined.includes("विक्री") ||
    combined.includes("सेल")
  ) {
    return "get_today_recorded_sales";
  }

  // 2. Near-expiry batches
  if (
    /\b(expir|expiry|expire|expiring|mudat|kharab|spoil)\b/.test(combined) ||
    combined.includes("एक्सपायर") ||
    combined.includes("एक्सपायरी") ||
    combined.includes("मुदत") ||
    combined.includes("खराब")
  ) {
    return "get_near_expiry_batches";
  }

  // 3. Store Health Score summary
  if (
    /\b(health|score|readiness|tabyet|swasthya)\b/.test(combined) ||
    combined.includes("हेल्थ") ||
    combined.includes("तब्येत") ||
    combined.includes("स्वास्थ्य")
  ) {
    return "get_store_health_summary";
  }

  // 4. Low-stock / product stock check
  if (
    /\b(low|kami|kam|reorder|shortage|stock|stok|inventory|available|bacha|baki|out of stock)\b/.test(
      combined,
    ) ||
    combined.includes("कमी") ||
    combined.includes("कम") ||
    combined.includes("स्टॉक")
  ) {
    return "get_low_stock_products";
  }

  return "unsupported";
}

function unsupportedMessage(lang: CopilotLanguage): string {
  if (lang === "mr") {
    return "Galla Saathi सध्या फक्त वाचनीय (read-only) प्रश्नांची उत्तरे देते आणि स्टॉक/किंमत/उधार बदलत नाही. तुम्ही विचारू शकता: 'आज किती विक्री झाली?', 'कोणत्या वस्तूंचा स्टॉक कमी आहे?', 'कोणत्या वस्तू एक्सपायरीच्या जवळ आहेत?', किंवा 'Store health कशी आहे?'";
  }
  if (lang === "hi") {
    return "Galla Saathi अभी केवल जानकारी पढ़ने (read-only) वाले प्रश्नों के उत्तर देती है और स्टॉक, कीमत या उधार में बदलाव नहीं करती। आप पूछ सकते हैं: 'आज कितनी बिक्री हुई?', 'कौनसे सामान का स्टॉक कम है?', 'कौनसे सामान एक्सपायरी के पास हैं?', या 'Store health कैसी है?'";
  }
  return "Galla Saathi is read-only for this release and cannot change stock, prices, orders, or Khata. Supported questions: 'Aaj kitni sale hui?', 'Kontya items cha stock kami aahe?', 'Kaunse items expiry ke paas hain?', or 'Show store health summary'.";
}

function ambiguousMessage(
  lang: CopilotLanguage,
  count: number,
): string {
  if (lang === "mr") {
    return `या नावाशी मिळत्याजुळत्या ${count} वस्तू सापडल्या. कृपया खालीलपैकी नेमकी वस्तू निवडा:`;
  }
  if (lang === "hi") {
    return `इस नाम से मिलते-जुलते ${count} सामान मिले हैं। कृपया नीचे से सही सामान चुनें:`;
  }
  return `Found ${count} matching products for your query. Please select one below instead of guessing:`;
}

async function safeInsertCopilotLog(
  supabase: SupabaseClient,
  params: {
    storeId: string;
    actorProfileId: string;
    detectedLanguage: CopilotLanguage;
    intentName: string;
    redactedQuery: string;
    toolName: CopilotToolName | null;
    status: CopilotQueryResponse["status"];
  },
) {
  await supabase.from("copilot_query_logs").insert({
    store_id: params.storeId,
    actor_profile_id: params.actorProfileId,
    detected_language: params.detectedLanguage,
    intent_name: params.intentName,
    redacted_query: params.redactedQuery,
    tool_name: params.toolName,
    status: params.status,
  });
}

/**
 * Executes a single allowlisted, store-scoped read-only Copilot query using the
 * authenticated user's Supabase client (subject to RLS). Never mutates store data.
 */
export async function runReadOnlyCopilotQuery(
  supabase: SupabaseClient,
  storeId: string,
  rawInput: CopilotQueryInput,
  options: { now?: Date; skipLogging?: boolean } = {},
): Promise<CopilotQueryResponse> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new CopilotServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }

  // Verify active store membership explicitly through RLS-protected store_members
  const { data: membership, error: memberError } = await supabase
    .from("store_members")
    .select("id")
    .eq("store_id", storeId)
    .eq("profile_id", user.id)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (memberError || !membership) {
    throw new CopilotServiceError(
      "FORBIDDEN",
      "Active store membership is required to query Galla Saathi.",
      403,
    );
  }

  const parsed = copilotQuerySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CopilotServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid Copilot query.",
      400,
    );
  }

  const input = parsed.data;
  const now = options.now ?? new Date();
  const detectedLanguage = detectQueryLanguage(input.query, input.languageHint);
  const redactedQuery = redactQueryForLog(input.query);
  const intent = classifyCopilotIntent(input.query);

  if (intent === "unsupported") {
    // Even if intent keyword wasn't obvious, check if the merchant typed an item/alias name
    const { products } = await listStoreCatalog(supabase, storeId);
    const candidates = rankProductCandidates(input.query, products);
    if (candidates.length > 1 && !input.selectedProductId) {
      const response: CopilotQueryResponse = {
        status: "AMBIGUOUS",
        detectedLanguage,
        intent: "get_low_stock_products",
        toolName: null,
        answer: ambiguousMessage(detectedLanguage, candidates.length),
        dateWindow: now.toISOString().slice(0, 10),
        dataTimestampIso: now.toISOString(),
        candidates,
        groundedData: null,
      };
      if (!options.skipLogging) {
        await safeInsertCopilotLog(supabase, {
          storeId,
          actorProfileId: user.id,
          detectedLanguage,
          intentName: "product_disambiguation",
          redactedQuery,
          toolName: null,
          status: "AMBIGUOUS",
        });
      }
      return response;
    }

    const unsupported: CopilotQueryResponse = {
      status: "UNSUPPORTED",
      detectedLanguage,
      intent: "unsupported",
      toolName: null,
      answer: unsupportedMessage(detectedLanguage),
      dateWindow: now.toISOString().slice(0, 10),
      dataTimestampIso: now.toISOString(),
      candidates: [],
      groundedData: null,
    };

    if (!options.skipLogging) {
      await safeInsertCopilotLog(supabase, {
        storeId,
        actorProfileId: user.id,
        detectedLanguage,
        intentName: "unsupported",
        redactedQuery,
        toolName: null,
        status: "UNSUPPORTED",
      });
    }
    return unsupported;
  }

  // Tool 1: get_today_recorded_sales
  if (intent === "get_today_recorded_sales") {
    const summary = await getTodayRecordedSalesSummary(supabase, storeId, now);
    const answer =
      detectedLanguage === "mr"
        ? `आज (${summary.dateWindowLabel}) GallaFlow मध्ये नोंदलेली विक्री ${formatINR(
            summary.totalAmount,
          )} आहे (${summary.saleCount} व्यवहार). टीप: ही फक्त GallaFlow मध्ये नोंदलेली विक्री आहे.`
        : detectedLanguage === "hi"
          ? `आज (${summary.dateWindowLabel}) GallaFlow में दर्ज बिक्री ${formatINR(
              summary.totalAmount,
            )} है (${summary.saleCount} लेन-देन)। नोट: यह केवल GallaFlow में दर्ज बिक्री है।`
          : `Today (${summary.dateWindowLabel}) GallaFlow-recorded sales total ${formatINR(
              summary.totalAmount,
            )} across ${summary.saleCount} counter sale(s). Note: includes only sales recorded in GallaFlow.`;

    const response: CopilotQueryResponse = {
      status: "ANSWERED",
      detectedLanguage,
      intent,
      toolName: intent,
      answer,
      dateWindow: summary.dateWindowLabel,
      dataTimestampIso: summary.lastUpdatedIso,
      candidates: [],
      groundedData: { ...summary },
    };

    if (!options.skipLogging) {
      await safeInsertCopilotLog(supabase, {
        storeId,
        actorProfileId: user.id,
        detectedLanguage,
        intentName: intent,
        redactedQuery,
        toolName: intent,
        status: "ANSWERED",
      });
    }
    return response;
  }

  // Load live catalogue for Tools 2, 3, and 4
  const { products } = await listStoreCatalog(supabase, storeId);

  // Ambiguity check for item-specific stock or expiry queries
  if (
    (intent === "get_low_stock_products" || intent === "get_near_expiry_batches") &&
    !input.selectedProductId
  ) {
    const candidates = rankProductCandidates(input.query, products);
    if (candidates.length > 1) {
      const response: CopilotQueryResponse = {
        status: "AMBIGUOUS",
        detectedLanguage,
        intent,
        toolName: null,
        answer: ambiguousMessage(detectedLanguage, candidates.length),
        dateWindow: now.toISOString().slice(0, 10),
        dataTimestampIso: now.toISOString(),
        candidates,
        groundedData: null,
      };
      if (!options.skipLogging) {
        await safeInsertCopilotLog(supabase, {
          storeId,
          actorProfileId: user.id,
          detectedLanguage,
          intentName: intent,
          redactedQuery,
          toolName: null,
          status: "AMBIGUOUS",
        });
      }
      return response;
    }
  }

  const scopedProducts: ProductCatalogItem[] = input.selectedProductId
    ? products.filter((p) => p.id === input.selectedProductId)
    : (() => {
        const candidates = rankProductCandidates(input.query, products);
        return candidates.length === 1
          ? products.filter((p) => p.id === candidates[0]!.productId)
          : products;
      })();

  const health = calculateStoreHealthScore(scopedProducts, {
    expiryWindowDays: input.expiryWindowDays,
    now,
  });

  // Tool 2: get_low_stock_products
  if (intent === "get_low_stock_products") {
    const lowItems = health.stockReadiness.lowStockItems;
    const singleSelected =
      scopedProducts.length === 1 ? scopedProducts[0]! : null;

    let answer: string;
    if (singleSelected) {
      const availText = formatBaseQuantity(
        singleSelected.quantityAvailableBaseUnits,
        singleSelected.base_unit_label,
      );
      const reorderText =
        singleSelected.reorder_level !== null
          ? ` (reorder threshold: ${formatBaseQuantity(
              singleSelected.reorder_level,
              singleSelected.base_unit_label,
            )})`
          : " (no reorder threshold configured)";
      answer = `${singleSelected.name}: ${availText} available${reorderText}.`;
    } else if (health.stockReadiness.configuredPriorityCount === 0) {
      answer =
        detectedLanguage === "mr"
          ? "कोणत्याही वस्तूसाठी reorder पातळी सेट केलेली नाही; काल्पनिक मर्यादा वापरली जात नाही."
          : detectedLanguage === "hi"
            ? "किसी भी सामान के लिए reorder स्तर सेट नहीं है; कोई काल्पनिक सीमा नहीं मानी जाती।"
            : "No products have a merchant-configured reorder threshold yet; thresholds are never invented.";
    } else if (lowItems.length === 0) {
      answer =
        detectedLanguage === "mr"
          ? `सर्व ${health.stockReadiness.configuredPriorityCount} प्राधान्य वस्तूंचा स्टॉक पुरेसा आहे.`
          : detectedLanguage === "hi"
            ? `सभी ${health.stockReadiness.configuredPriorityCount} प्राथमिकता वाले सामान का स्टॉक पर्याप्त है।`
            : `All ${health.stockReadiness.configuredPriorityCount} configured priority product(s) are at or above their reorder threshold.`;
    } else {
      const summaryList = lowItems
        .slice(0, 5)
        .map(
          (i) =>
            `${i.productName} (${formatBaseQuantity(i.available, i.baseUnitLabel)} / min ${i.reorderLevel})`,
        )
        .join(", ");
      answer =
        detectedLanguage === "mr"
          ? `${lowItems.length} वस्तूंचा स्टॉक कमी आहे: ${summaryList}.`
          : detectedLanguage === "hi"
            ? `${lowItems.length} सामान का स्टॉक कम है: ${summaryList}।`
            : `${lowItems.length} product(s) are below reorder threshold: ${summaryList}.`;
    }

    const response: CopilotQueryResponse = {
      status: "ANSWERED",
      detectedLanguage,
      intent,
      toolName: intent,
      answer,
      dateWindow: `As of ${health.windowStartIso} (Asia/Kolkata)`,
      dataTimestampIso: health.calculatedAtIso,
      candidates: [],
      groundedData: {
        configuredPriorityCount: health.stockReadiness.configuredPriorityCount,
        lowStockItems: lowItems,
      },
    };

    if (!options.skipLogging) {
      await safeInsertCopilotLog(supabase, {
        storeId,
        actorProfileId: user.id,
        detectedLanguage,
        intentName: intent,
        redactedQuery,
        toolName: intent,
        status: "ANSWERED",
      });
    }
    return response;
  }

  // Tool 3: get_near_expiry_batches
  if (intent === "get_near_expiry_batches") {
    const nearBatches = health.expiryExposure.nearExpiryBatches;
    const windowStr = `${health.windowStartIso} to ${health.windowEndIso} (${health.expiryWindowDays}d)`;

    let answer: string;
    if (health.expiryExposure.trackedBatchCount === 0) {
      answer =
        detectedLanguage === "mr"
          ? "कोणत्याही सक्रिय बॅचवर एक्सपायरी तारीख नोंदलेली नाही (अज्ञात एक्सपायरी बॅचेस वगळल्या आहेत)."
          : detectedLanguage === "hi"
            ? "किसी भी सक्रिय बैच पर एक्सपायरी तारीख दर्ज नहीं है (अज्ञात एक्सपायरी वाले बैच बाहर रखे गए हैं)।"
            : "No active stock batches carry a printed expiry date; batches with unknown expiry are excluded.";
    } else if (nearBatches.length === 0) {
      answer =
        detectedLanguage === "mr"
          ? `पुढील ${health.expiryWindowDays} दिवसांत (${windowStr}) कोणतीही बॅच एक्सपायर होत नाही.`
          : detectedLanguage === "hi"
            ? `अगले ${health.expiryWindowDays} दिनों (${windowStr}) में कोई बैच एक्सपायर नहीं हो रहा है।`
            : `No tracked batches expire within the next ${health.expiryWindowDays} days (${windowStr}).`;
    } else {
      const list = nearBatches
        .slice(0, 5)
        .map(
          (b) =>
            `${b.productName} (${formatBaseQuantity(b.quantityOnHand, b.baseUnitLabel)}, exp ${b.expiryDate})`,
        )
        .join(", ");
      answer =
        detectedLanguage === "mr"
          ? `पुढील ${health.expiryWindowDays} दिवसांत ${nearBatches.length} बॅच एक्सपायर होत आहेत: ${list}.`
          : detectedLanguage === "hi"
            ? `अगले ${health.expiryWindowDays} दिनों में ${nearBatches.length} बैच एक्सपायरी के पास हैं: ${list}।`
            : `${nearBatches.length} tracked batch(es) expire on or before ${health.windowEndIso}: ${list}.`;
    }

    const response: CopilotQueryResponse = {
      status: "ANSWERED",
      detectedLanguage,
      intent,
      toolName: intent,
      answer,
      dateWindow: windowStr,
      dataTimestampIso: health.calculatedAtIso,
      candidates: [],
      groundedData: {
        trackedBatchCount: health.expiryExposure.trackedBatchCount,
        untrackedNoExpiryBatchCount:
          health.expiryExposure.untrackedNoExpiryBatchCount,
        nearExpiryBatches: nearBatches,
      },
    };

    if (!options.skipLogging) {
      await safeInsertCopilotLog(supabase, {
        storeId,
        actorProfileId: user.id,
        detectedLanguage,
        intentName: intent,
        redactedQuery,
        toolName: intent,
        status: "ANSWERED",
      });
    }
    return response;
  }

  // Tool 4: get_store_health_summary
  const healthLabel =
    health.overallScore !== null
      ? `${health.overallScore}/100 (${health.isComplete ? "Complete 50/50" : "Provisional / Incomplete"})`
      : "Incomplete (insufficient configured thresholds or expiry data)";

  const answer = `Store Health Score: ${healthLabel}. ${health.reasons.join(" ")}`;

  const response: CopilotQueryResponse = {
    status: "ANSWERED",
    detectedLanguage,
    intent: "get_store_health_summary",
    toolName: "get_store_health_summary",
    answer,
    dateWindow: `${health.windowStartIso} to ${health.windowEndIso}`,
    dataTimestampIso: health.calculatedAtIso,
    candidates: [],
    groundedData: { ...health },
  };

  if (!options.skipLogging) {
    await safeInsertCopilotLog(supabase, {
      storeId,
      actorProfileId: user.id,
      detectedLanguage,
      intentName: "get_store_health_summary",
      redactedQuery,
      toolName: "get_store_health_summary",
      status: "ANSWERED",
    });
  }
  return response;
}
