import type { ProductCatalogItem } from "@/features/catalog/types";
import type { CopilotCandidate, CopilotLanguage } from "./types";

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  "\u0915": "k", "\u0916": "kh", "\u0917": "g", "\u0918": "gh", "\u0919": "ng",
  "\u091a": "ch", "\u091b": "chh", "\u091c": "j", "\u091d": "jh", "\u091e": "ny",
  "\u091f": "t", "\u0920": "th", "\u0921": "d", "\u0922": "dh", "\u0923": "n",
  "\u0924": "t", "\u0925": "th", "\u0926": "d", "\u0927": "dh", "\u0928": "n",
  "\u092a": "p", "\u092b": "ph", "\u092c": "b", "\u092d": "bh", "\u092e": "m",
  "\u092f": "y", "\u0930": "r", "\u0932": "l", "\u0933": "l", "\u0935": "v",
  "\u0936": "sh", "\u0937": "sh", "\u0938": "s", "\u0939": "h",
  "\u0958": "k", "\u0959": "kh", "\u095a": "g", "\u095b": "j",
  "\u095c": "d", "\u095d": "dh", "\u095e": "f", "\u095f": "y",
};

const DEVANAGARI_INDEPENDENT_VOWELS: Record<string, string> = {
  "\u0905": "a", "\u0906": "aa", "\u0907": "i", "\u0908": "ee",
  "\u0909": "u", "\u090a": "oo", "\u090b": "ri", "\u090f": "e",
  "\u0910": "ai", "\u0913": "o", "\u0914": "au", "\u0911": "o",
  "\u090d": "e",
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  "\u093e": "aa", "\u093f": "i", "\u0940": "ee", "\u0941": "u",
  "\u0942": "oo", "\u0943": "ri", "\u0947": "e", "\u0948": "ai",
  "\u094b": "o", "\u094c": "au", "\u0949": "o", "\u0945": "e",
  "\u094a": "o",
};

const VIRAMA = "\u094d";
const ANUSVARA = "\u0902";
const CHANDRABINDU = "\u0901";
const NUKTA = "\u093c";

/**
 * Strips phone numbers and email addresses before persisting logs.
 */
export function redactQueryForLog(rawQuery: string): string {
  const masked = rawQuery
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[EMAIL]")
    .replace(/(?:\+91[\s-]?)?[6-9]\d{9}\b/g, "[PHONE]")
    .replace(/\b\d{10,14}\b/g, "[NUMBER]")
    .replace(/\s+/g, " ")
    .trim();

  return masked.slice(0, 240) || "[EMPTY]";
}

/**
 * Normalizes Unicode (NFKC), strips punctuation, and collapses whitespace.
 */
export function normalizeUnicodeText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[?!.,;:'"()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Transliterates Devanagari text into a phonetic Latin string so Devanagari
 * queries and Latin aliases (e.g. `रमेश` <-> `ramesh`, `ताज़ा` <-> `taaza`) align.
 */
export function transliterateDevanagariToLatin(input: string): string {
  const normalized = input.normalize("NFKC");
  let out = "";

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!;
    if (ch === NUKTA) {
      continue;
    }

    if (ch === ANUSVARA || ch === CHANDRABINDU) {
      out += "n";
      continue;
    }

    if (DEVANAGARI_INDEPENDENT_VOWELS[ch]) {
      out += DEVANAGARI_INDEPENDENT_VOWELS[ch];
      continue;
    }

    if (DEVANAGARI_CONSONANTS[ch]) {
      out += DEVANAGARI_CONSONANTS[ch];
      const next = normalized[i + 1];
      const nextAfterNukta = next === NUKTA ? normalized[i + 2] : next;

      if (nextAfterNukta === VIRAMA) {
        i += next === NUKTA ? 2 : 1;
      } else if (nextAfterNukta && DEVANAGARI_MATRAS[nextAfterNukta]) {
        out += DEVANAGARI_MATRAS[nextAfterNukta];
        i += next === NUKTA ? 2 : 1;
      } else if (
        nextAfterNukta &&
        (DEVANAGARI_CONSONANTS[nextAfterNukta] ||
          nextAfterNukta === ANUSVARA ||
          nextAfterNukta === CHANDRABINDU)
      ) {
        // Inherent schwa 'a' inside consonant clusters / before anusvara
        out += "a";
      }
      continue;
    }

    if (DEVANAGARI_MATRAS[ch]) {
      out += DEVANAGARI_MATRAS[ch];
      continue;
    }

    out += ch;
  }

  return out;
}

/**
 * Produces a loose phonetic key for cross-script / spelling-variant matching.
 */
export function toPhoneticKey(text: string): string {
  const latin = transliterateDevanagariToLatin(normalizeUnicodeText(text));
  return latin
    .replace(/aa/g, "a")
    .replace(/ee|ii/g, "i")
    .replace(/oo|uu/g, "u")
    .replace(/ph/g, "f")
    .replace(/v/g, "w")
    .replace(/z/g, "j")
    .replace(/([a-z])\1+/g, "$1")
    .trim();
}

export function detectQueryLanguage(
  query: string,
  hint?: "mr" | "hi" | "en",
): CopilotLanguage {
  const hasDevanagari = /[\u0900-\u097f]/.test(query);
  const hasLatin = /[a-zA-Z]/.test(query);

  if (hasDevanagari && hasLatin) {
    return "mixed";
  }

  const lower = normalizeUnicodeText(query);
  const marathiHints = [
    "aahe", "ahe", "aahet", "ahet", "kontya", "konte", "kami", "vikri",
    "आहे", "आहेत", "कोणत्या", "कोणते", "कमी", "विक्री", "आजची", "तब्येत",
  ];
  const hindiHints = [
    "kitni", "kitna", "kaunse", "kaun", "hui", "hain", "hai", "kam",
    "bikri", "कितनी", "कितना", "कौनसे", "हुई", "हैं", "कम", "बिक्री",
  ];

  if (marathiHints.some((w) => lower.includes(w))) return "mr";
  if (hindiHints.some((w) => lower.includes(w))) return "hi";
  if (hasDevanagari) return hint === "mr" || hint === "hi" ? hint : "hi";
  return hint ?? "en";
}

const INTENT_STOPWORDS = new Set([
  "aaj", "aj", "kitni", "kitna", "sale", "sales", "hui", "hua", "today",
  "kontya", "konte", "kaunse", "kaun", "which", "what", "items", "item",
  "product", "products", "cha", "che", "chi", "ke", "ki", "ka", "of", "the",
  "stock", "kami", "kam", "low", "aahe", "ahe", "aahet", "hai", "hain", "is",
  "are", "expiry", "expire", "expiring", "paas", "pas", "near", "health",
  "store", "score", "summary", "show", "tell", "me", "check", "batao",
  "sanga", "madhe", "mein", "how", "much", "many", "available", "bacha",
  "baki", "remaining", "bikri", "vikri", "dukaan", "dukan", "dava", "days",
  "din", "aajchi", "kitli", "kar", "kaisi", "kashi",
]);

/**
 * Extracts non-stopword entity tokens and matches them against product names
 * and aliases using Unicode normalization + Devanagari/Latin phonetic keys.
 */
export function rankProductCandidates(
  query: string,
  products: ReadonlyArray<ProductCatalogItem>,
): CopilotCandidate[] {
  const normalized = normalizeUnicodeText(query);
  const tokens = normalized
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !INTENT_STOPWORDS.has(t));

  if (tokens.length === 0) {
    return [];
  }

  const phoneticTokens = tokens.map((t) => toPhoneticKey(t)).filter((k) => k.length >= 2);
  const matches: Array<CopilotCandidate & { score: number }> = [];

  for (const product of products) {
    if (!product.is_active) continue;

    const searchLabels = [
      product.name,
      ...(product.brand ? [product.brand] : []),
      ...product.aliases.map((a) => a.alias_text),
    ];

    let bestScore = 0;
    let matchedVia = product.name;

    for (const label of searchLabels) {
      const normLabel = normalizeUnicodeText(label);
      const phoneticLabel = toPhoneticKey(label);

      let labelScore = 0;
      for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i]!;
        const pTok = phoneticTokens[i] ?? "";
        if (normLabel.includes(tok)) {
          labelScore += 2;
        } else if (pTok && phoneticLabel.includes(pTok)) {
          labelScore += 1.5;
        }
      }

      if (labelScore > bestScore) {
        bestScore = labelScore;
        matchedVia = label;
      }
    }

    if (bestScore > 0) {
      matches.push({
        productId: product.id,
        productName: product.name,
        baseUnitLabel: product.base_unit_label,
        quantityAvailableBaseUnits: product.quantityAvailableBaseUnits,
        matchedVia,
        score: bestScore,
      });
    }
  }

  matches.sort((a, b) => b.score - a.score || a.productName.localeCompare(b.productName));

  // Keep only top-tier competitive candidates so unrelated weak partial matches don't trigger noise
  const topScore = matches[0]?.score ?? 0;
  return matches
    .filter((m) => m.score >= Math.max(1.5, topScore * 0.75))
    .slice(0, 6)
    .map((m) => ({
      productId: m.productId,
      productName: m.productName,
      baseUnitLabel: m.baseUnitLabel,
      quantityAvailableBaseUnits: m.quantityAvailableBaseUnits,
      matchedVia: m.matchedVia,
    }));
}
