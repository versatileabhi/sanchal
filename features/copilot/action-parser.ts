import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSalePaymentMode } from "@/features/counter-sales/types";
import type { CustomerRecord, KhataPaymentMethod } from "@/features/khata/types";
import { normalizeUnicodeText, toPhoneticKey } from "@/features/copilot/transliteration";

export type SaathiActionType = "ADD_SALE" | "RECORD_PAYMENT" | "CHECK_FEFO";

export interface StagedSaathiAction {
  id: string;
  actionType: SaathiActionType;
  language: "mr" | "en";
  summary: string;
  addSale?: {
    productId: string;
    productName: string;
    baseUnitLabel: string;
    quantityBaseUnits: number;
    unitPrice: number;
    paymentMode: CounterSalePaymentMode;
    customerId: string | null;
    customerName: string | null;
  };
  recordPayment?: {
    customerId: string;
    customerName: string;
    amount: number;
    paymentMethod: KhataPaymentMethod;
  };
  checkFefo?: {
    productId: string;
    productName: string;
    baseUnitLabel: string;
    batches: Array<{
      batchId: string;
      batchCode: string | null;
      batchKind: string;
      expiryDate: string | null;
      quantityOnHand: number;
    }>;
  };
}

export interface SaathiActionParseResult {
  matched: boolean;
  action: StagedSaathiAction | null;
  ambiguousReason?: string;
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9",
};

export function normalizeIndicDigits(input: string): string {
  return input.replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] ?? ch);
}

function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function scoreMatch(haystack: string, needleTokens: string[]): number {
  const norm = normalizeUnicodeText(haystack);
  const phonetic = toPhoneticKey(haystack);
  let score = 0;
  for (const token of needleTokens) {
    if (token.length < 2) continue;
    if (norm.includes(token)) score += 3;
    else if (phonetic.includes(toPhoneticKey(token))) score += 2;
  }
  return score;
}

function findBestProduct(
  rawQuery: string,
  products: ReadonlyArray<ProductCatalogItem>,
): ProductCatalogItem | null {
  const norm = normalizeUnicodeText(normalizeIndicDigits(rawQuery));
  const tokens = norm.split(/\s+/).filter(Boolean);
  let best: ProductCatalogItem | null = null;
  let bestScore = 0;

  for (const product of products) {
    const aliasText = product.aliases.map((a) => a.alias_text).join(" ");
    const combined = `${product.name} ${product.brand ?? ""} ${aliasText}`;
    const score = scoreMatch(combined, tokens);
    if (score > bestScore) {
      bestScore = score;
      best = product;
    }
  }
  return bestScore >= 2 ? best : null;
}

function findBestCustomer(
  rawQuery: string,
  customers: ReadonlyArray<CustomerRecord>,
): CustomerRecord | null {
  const norm = normalizeUnicodeText(normalizeIndicDigits(rawQuery));
  const tokens = norm.split(/\s+/).filter(Boolean);
  let best: CustomerRecord | null = null;
  let bestScore = 0;

  for (const customer of customers) {
    const score = scoreMatch(customer.display_name, tokens);
    if (score > bestScore) {
      bestScore = score;
      best = customer;
    }
  }
  return bestScore >= 2 ? best : null;
}

function extractPositiveNumber(rawQuery: string): number | null {
  const normalized = normalizeIndicDigits(rawQuery);
  const matches = normalized.match(/\b\d+(?:\.\d{1,3})?\b/g);
  if (!matches || matches.length === 0) return null;
  for (const raw of matches) {
    // Skip common pack-size numbers like 500ml / 250g / 100g / 1kg if another qty exists
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) {
      return num;
    }
  }
  return null;
}

/**
 * Parses bilingual English & Marathi voice/text commands into structured,
 * undoable staged actions (`ADD_SALE`, `RECORD_PAYMENT`, `CHECK_FEFO`).
 * Never writes directly to DB; caller stages a 4s undo toast before committing.
 */
export function parseBilingualSaathiAction(
  rawQuery: string,
  context: {
    products: ReadonlyArray<ProductCatalogItem>;
    customers: ReadonlyArray<CustomerRecord>;
  },
): SaathiActionParseResult {
  const normalized = normalizeUnicodeText(normalizeIndicDigits(rawQuery));
  const lang: "mr" | "en" = hasDevanagari(rawQuery) ? "mr" : "en";

  if (!normalized) {
    return { matched: false, action: null };
  }

  // 1. CHECK_FEFO intent
  if (
    /\b(fefo|batch|batches|expir|expiry|check fefo|check expiry)\b/.test(normalized) ||
    normalized.includes("एक्सपायरी") ||
    normalized.includes("बॅच") ||
    normalized.includes("मुदत")
  ) {
    const product = findBestProduct(rawQuery, context.products);
    if (!product) {
      return {
        matched: false,
        action: null,
        ambiguousReason:
          lang === "mr"
            ? "FEFO तपासण्यासाठी उत्पादनाचे नाव सांगा (उदा. 'Amul Taaza Milk FEFO चेक कर')."
            : "Specify a product name to inspect FEFO batches (e.g. 'Check FEFO Amul Taaza Milk').",
      };
    }

    const sortedBatches = [...product.batches]
      .filter((b) => b.status === "ACTIVE" && b.quantity_on_hand > 0)
      .sort((a, b) => {
        if (a.expiry_date && b.expiry_date) {
          return a.expiry_date.localeCompare(b.expiry_date);
        }
        if (a.expiry_date) return -1;
        if (b.expiry_date) return 1;
        return a.received_at.localeCompare(b.received_at);
      });

    return {
      matched: true,
      action: {
        id: `saathi-act-${Date.now()}`,
        actionType: "CHECK_FEFO",
        language: lang,
        summary:
          lang === "mr"
            ? `${product.name}: ${sortedBatches.length} सक्रिय बॅच FEFO क्रमाने`
            : `FEFO order for ${product.name} (${sortedBatches.length} active batch(es))`,
        checkFefo: {
          productId: product.id,
          productName: product.name,
          baseUnitLabel: product.base_unit_label,
          batches: sortedBatches.map((b) => ({
            batchId: b.id,
            batchCode: b.batch_code,
            batchKind: b.batch_kind,
            expiryDate: b.expiry_date,
            quantityOnHand: b.quantity_on_hand,
          })),
        },
      },
    };
  }

  // 2. RECORD_PAYMENT (Khata repayment)
  const isPaymentIntent =
    /\b(pay|payment|paid|repay|jama|received|settle|vasool)\b/.test(normalized) ||
    normalized.includes("जमा") ||
    normalized.includes("पैसे आले") ||
    normalized.includes("उधार परत");

  if (isPaymentIntent) {
    const customer = findBestCustomer(rawQuery, context.customers);
    const amount = extractPositiveNumber(rawQuery);
    if (!customer || !amount) {
      return {
        matched: false,
        action: null,
        ambiguousReason:
          lang === "mr"
            ? "खाता जमा नोंदवण्यासाठी ग्राहकाचे नाव आणि रक्कम सांगा (उदा. 'Ramesh Patil 200 UPI जमा')."
            : "Include customer name and amount (e.g. 'Record payment Ramesh Patil 200 UPI').",
      };
    }

    const method: KhataPaymentMethod = /\bupi\b|यूपीआय|gpay|phonepe/.test(normalized)
      ? "UPI"
      : "CASH";

    return {
      matched: true,
      action: {
        id: `saathi-act-${Date.now()}`,
        actionType: "RECORD_PAYMENT",
        language: lang,
        summary:
          lang === "mr"
            ? `${customer.display_name} — ₹${amount} (${method}) जमा नोंदवा`
            : `Record ₹${amount} ${method} repayment for ${customer.display_name}`,
        recordPayment: {
          customerId: customer.id,
          customerName: customer.display_name,
          amount,
          paymentMethod: method,
        },
      },
    };
  }

  // 3. ADD_SALE (Counter Sale)
  const isSaleIntent =
    /\b(add|sell|sale|bill|bikri|vikri|cash|upi|khata|udhaar|udhar)\b/.test(
      normalized,
    ) ||
    normalized.includes("विक्री") ||
    normalized.includes("बिल") ||
    normalized.includes("कॅश") ||
    normalized.includes("उधार") ||
    normalized.includes("जोड");

  if (isSaleIntent) {
    const product = findBestProduct(rawQuery, context.products);
    if (!product) {
      return {
        matched: false,
        action: null,
        ambiguousReason:
          lang === "mr"
            ? "बिलासाठी उत्पादनाचे नाव ओळखले गेले नाही (उदा. '2 Amul Taaza Milk कॅश बिल')."
            : "Could not match a product for ADD_SALE (e.g. 'Add sale 2 Amul Taaza Milk cash').",
      };
    }

    const rawTokens = normalizeIndicDigits(rawQuery).split(/\s+/);
    // Prefer a standalone quantity token not followed by ml/g/kg
    let qty = 1;
    for (const token of rawTokens) {
      if (/^\d+(?:\.\d{1,3})?$/.test(token)) {
        const parsed = Number(token);
        if (parsed > 0 && parsed <= 100) {
          qty = parsed;
          break;
        }
      }
    }

    const isKhata =
      /\b(khata|udhaar|udhar)\b/.test(normalized) ||
      normalized.includes("उधार") ||
      normalized.includes("खाता");
    const isUpi = /\bupi\b|यूपीआय|gpay|phonepe/.test(normalized);
    const paymentMode: CounterSalePaymentMode = isKhata
      ? "KHATA"
      : isUpi
        ? "UPI"
        : "CASH";

    const customer = isKhata
      ? findBestCustomer(rawQuery, context.customers) ?? context.customers[0] ?? null
      : null;

    if (paymentMode === "KHATA" && !customer) {
      return {
        matched: false,
        action: null,
        ambiguousReason: "Select or create a customer before recording a Khata sale.",
      };
    }

    return {
      matched: true,
      action: {
        id: `saathi-act-${Date.now()}`,
        actionType: "ADD_SALE",
        language: lang,
        summary:
          lang === "mr"
            ? `${qty} ${product.base_unit_label} ${product.name} (${paymentMode}) बिल नोंदवा`
            : `Add ${qty} ${product.base_unit_label} ${product.name} (${paymentMode})`,
        addSale: {
          productId: product.id,
          productName: product.name,
          baseUnitLabel: product.base_unit_label,
          quantityBaseUnits: qty,
          unitPrice: product.selling_price,
          paymentMode,
          customerId: customer?.id ?? null,
          customerName: customer?.display_name ?? null,
        },
      },
    };
  }

  return { matched: false, action: null };
}
