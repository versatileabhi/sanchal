import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CounterSalePaymentMode } from "@/features/counter-sales/types";
import type { CustomerRecord } from "@/features/khata/types";
import { normalizeIndicDigits } from "@/features/copilot/action-parser";
import { normalizeUnicodeText } from "@/features/copilot/transliteration";
import { matchVoiceCustomer } from "./customer-matcher";
import { matchVoiceProduct } from "./product-matcher";
import type { ParsedVoiceItem, ParsedVoiceOrder, VoiceOrderLanguage } from "./types";

const NUMBER_WORDS: Record<string, number> = {
  // English
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  half: 0.5,
  dozen: 12,
  // Marathi / Hindi Devanagari
  एक: 1,
  दोन: 2,
  दो: 2,
  तीन: 3,
  चार: 4,
  पाच: 5,
  पांच: 5,
  सहा: 6,
  छह: 6,
  सात: 7,
  आठ: 8,
  नऊ: 9,
  नौ: 9,
  दहा: 10,
  दस: 10,
  बारा: 12,
  बारह: 12,
  अर्धा: 0.5,
  आधा: 0.5,
  पाव: 0.25,
  // Romanized Marathi / Hindi
  ek: 1,
  don: 2,
  do: 2,
  teen: 3,
  char: 4,
  paach: 5,
  pach: 5,
  panch: 5,
  saha: 6,
  cheh: 6,
  saat: 7,
  sat: 7,
  aath: 8,
  ath: 8,
  nau: 9,
  daha: 10,
  das: 10,
  aadha: 0.5,
  ardha: 0.5,
};

const UNIT_WORDS = new Set([
  "kg", "kilo", "kilogram", "किलो", "gm", "g", "gram", "ml", "l", "litre", "liter", "लिटर",
  "packet", "packets", "pkt", "पॅकेट", "पुडा", "pack", "packs", "piece", "pieces", "pcs",
  "bottle", "bottles", "बॉक्स", "box", "dozen", "डझन", "दर्जन", "bag", "pouch",
]);

const FILLER_WORDS = new Set([
  "द्या", "दे", "दो", "दीजिए", "देना", "जोड", "जोडा", "बिल", "बनाओ", "add", "give",
  "bill", "please", "karo", "kara", "ला", "को", "का", "की", "के", "साठी",
  "cash", "कॅश", "रोख", "नकद", "upi", "यूपीआई", "यूपीआयने", "khata", "खाता",
  "खात्यावर", "खाते", "udhaar", "udhar", "उधार", "on", "by", "via", "for", "to",
]);

export function detectVoiceLanguage(raw: string): VoiceOrderLanguage {
  const hasDevanagari = /[\u0900-\u097F]/.test(raw);
  const hasLatin = /[a-zA-Z]/.test(raw);
  if (hasDevanagari && hasLatin) return "mixed";
  const lower = raw.toLowerCase();
  if (
    hasDevanagari &&
    /(दोन|द्या|आणि|साखर|तेल|खात्यावर|रोख|कॅश|पाच|सहा|दहा)/.test(raw)
  ) {
    return "mr";
  }
  if (hasDevanagari) return "hi";
  if (/(dya|don|aani|sakhar|udhaar)/.test(lower)) return "mr";
  return "en";
}

export function detectVoicePaymentMode(
  rawText: string,
): CounterSalePaymentMode | null {
  const norm = normalizeUnicodeText(normalizeIndicDigits(rawText));
  if (!norm) return null;

  const hasCash =
    /\b(cash|rok|rokh|nakad)\b/.test(norm) ||
    norm.includes("कॅश") ||
    norm.includes("रोख") ||
    norm.includes("नकद");
  const hasUpi =
    /\b(upi|gpay|phonepe|paytm)\b/.test(norm) ||
    norm.includes("यूपीआई") ||
    norm.includes("यूपीआय");
  const hasKhata =
    /\b(khata|udhaar|udhar|credit)\b/.test(norm) ||
    norm.includes("खाता") ||
    norm.includes("खात्यावर") ||
    norm.includes("उधार");

  const count = [hasCash, hasUpi, hasKhata].filter(Boolean).length;
  if (count > 1 || /\b(split|mix|mixed)\b/.test(norm)) {
    return "SPLIT";
  }
  if (hasKhata) return "KHATA";
  if (hasUpi) return "UPI";
  if (hasCash) return "CASH";
  return null;
}

function splitOrderClauses(rawText: string): string[] {
  const normalized = normalizeIndicDigits(rawText)
    .replace(/[;|]+/g, ",")
    .replace(/\s+(?:आणि|और|व|and|plus|\+)\s+/gi, ",")
    .replace(/,\s*/g, ",");
  return normalized
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseSingleClause(
  clause: string,
  clauseIdx: number,
  products: ReadonlyArray<ProductCatalogItem>,
  customerNamesToStrip: string[],
): ParsedVoiceItem {
  const norm = normalizeUnicodeText(normalizeIndicDigits(clause));
  const tokens = norm.split(/\s+/).filter(Boolean);

  let qty = 1;
  let qtyFound = false;
  let unitHint: string | null = null;
  const remainingTokens: string[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;

    // Strip customer name token if it appeared in the first clause (e.g. "रमेशला दोन दूध")
    if (customerNamesToStrip.includes(tok)) {
      continue;
    }

    if (!qtyFound && /^\d+(?:\.\d{1,3})?$/.test(tok)) {
      const n = Number(tok);
      if (n > 0 && n <= 500) {
        qty = n;
        qtyFound = true;
        continue;
      }
    }

    if (!qtyFound && NUMBER_WORDS[tok] !== undefined) {
      qty = NUMBER_WORDS[tok]!;
      qtyFound = true;
      continue;
    }

    if (UNIT_WORDS.has(tok)) {
      unitHint = tok;
      continue;
    }

    if (FILLER_WORDS.has(tok)) {
      continue;
    }

    remainingTokens.push(tok);
  }

  const rawProductPhrase = remainingTokens.join(" ").trim();
  const match = matchVoiceProduct(rawProductPhrase, products);

  const selected = match.matched;
  const status: ParsedVoiceItem["status"] = match.ambiguous
    ? "ambiguous"
    : selected
      ? "matched"
      : "unmatched";
  const lineTotal = selected
    ? Number((selected.sellingPrice * qty).toFixed(2))
    : 0;

  return {
    id: `vi-${clauseIdx}`,
    rawSegment: clause,
    rawProductPhrase: rawProductPhrase || clause,
    quantity: qty,
    unitHint,
    status,
    selectedProduct: selected,
    candidates: match.candidates,
    confidence: match.confidence,
    lineTotal,
  };
}

/**
 * Parses a spoken Marathi / Hindi / English order into a staged draft cart
 * (never auto-commits). Prices always come from local catalog matches.
 */
export function parseVoiceOrder(
  rawTranscript: string,
  context: {
    products: ReadonlyArray<ProductCatalogItem>;
    customers: ReadonlyArray<CustomerRecord>;
  },
): ParsedVoiceOrder {
  const trimmed = rawTranscript.trim();
  const detectedLanguage = detectVoiceLanguage(trimmed);
  const paymentModeHint = detectVoicePaymentMode(trimmed);
  const customerMatch = matchVoiceCustomer(trimmed, context.customers);

  // Strip matched customer's tokens from first clause so "रमेशला दोन दूध" leaves "दोन दूध"
  const customerTokensToStrip: string[] = [];
  if (customerMatch.matched || customerMatch.candidates.length > 0) {
    const leadingClause = splitOrderClauses(trimmed)[0] ?? "";
    const leadingNorm = normalizeUnicodeText(leadingClause).split(/\s+/);
    const firstWord = leadingNorm[0];
    if (
      firstWord &&
      /(ला|ना|ko|la|for)$/i.test(firstWord)
    ) {
      customerTokensToStrip.push(firstWord);
    }
    if (customerMatch.matched) {
      for (const p of normalizeUnicodeText(customerMatch.matched.displayName).split(/\s+/)) {
        customerTokensToStrip.push(p);
      }
    }
  }

  const clauses = splitOrderClauses(trimmed);
  const items: ParsedVoiceItem[] = [];

  for (let i = 0; i < clauses.length; i += 1) {
    const clause = clauses[i]!;
    const parsed = parseSingleClause(
      clause,
      i,
      context.products,
      i === 0 ? customerTokensToStrip : [],
    );
    // Skip pure payment-mode trailing clause like "cash madhe" if no product was in it
    if (
      parsed.status === "unmatched" &&
      parsed.candidates.length === 0 &&
      detectVoicePaymentMode(clause) !== null &&
      parsed.rawProductPhrase.split(/\s+/).length <= 1
    ) {
      continue;
    }
    items.push(parsed);
  }

  const totalEstimatedInr = Number(
    items.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2),
  );
  const hasAmbiguity =
    customerMatch.ambiguous ||
    items.some((i) => i.status === "ambiguous" || i.status === "unmatched");

  return {
    rawTranscript: trimmed,
    detectedLanguage,
    customer: customerMatch,
    items,
    paymentModeHint,
    totalEstimatedInr,
    hasAmbiguity,
  };
}
