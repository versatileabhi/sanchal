import type { ProductCatalogItem } from "@/features/catalog/types";
import {
  normalizeUnicodeText,
  toPhoneticKey,
  transliterateDevanagariToLatin,
} from "@/features/copilot/transliteration";
import type { VoiceProductCandidate, VoiceProductMatchResult } from "./types";

const MINIMUM_PRODUCT_CONFIDENCE = 0.6;

/**
 * Curated Marathi / Hindi / Hinglish kirana synonym expansions so spoken words like
 * "दूध" -> milk/taaza, "साखर" -> sugar, "तेल" -> oil resolve deterministically.
 */
const VERNACULAR_SYNONYM_MAP: Record<string, string[]> = {
  दूध: ["milk", "taaza", "doodh"],
  दुध: ["milk", "taaza", "doodh"],
  doodh: ["milk", "taaza"],
  dudh: ["milk", "taaza"],
  milk: ["taaza", "doodh"],
  साखर: ["sugar", "sakhar", "cheeni"],
  सखर: ["sugar", "sakhar"],
  शक्कर: ["sugar", "sakhar"],
  चीनी: ["sugar", "cheeni"],
  sakhar: ["sugar"],
  cheeni: ["sugar"],
  तेल: ["oil", "sunlite", "fortune", "tel"],
  tel: ["oil", "fortune"],
  बटर: ["butter", "amul"],
  लोणी: ["butter"],
  makkhan: ["butter"],
  मक्खन: ["butter"],
  मीठ: ["salt", "tata"],
  नमक: ["salt", "tata"],
  namak: ["salt", "tata"],
  mith: ["salt", "tata"],
  तांदूळ: ["rice", "kolam"],
  चावल: ["rice", "kolam"],
  chawal: ["rice", "kolam"],
  tandul: ["rice", "kolam"],
  डाळ: ["dal", "toor"],
  दाल: ["dal", "toor"],
  tur: ["toor", "dal"],
  तूर: ["toor", "dal"],
  पार्ले: ["parle", "parle-g", "biscuit"],
  पार्लेजी: ["parle", "parle-g"],
  पारले: ["parle", "parle-g"],
  बिस्कीट: ["biscuit", "parle", "good day"],
  बिस्किट: ["biscuit", "parle", "good day"],
  चहा: ["tea", "red label", "chai"],
  चाय: ["tea", "red label", "chai"],
  chai: ["tea", "red label"],
  चहापावडर: ["tea", "red label"],
  कॉफी: ["coffee", "bru"],
  मॅगी: ["maggi", "noodles"],
  मैगी: ["maggi", "noodles"],
  ब्रेड: ["bread"],
  पाव: ["bread"],
  सर्फ: ["surf", "excel", "detergent"],
  कोलगेट: ["colgate", "toothpaste"],
  पाणी: ["water", "bisleri"],
  पानी: ["water", "bisleri"],
  मसाला: ["masala", "everest"],
};

function expandSpokenTokens(rawPhrase: string): {
  tokens: string[];
  expandedTokens: string[];
} {
  const norm = normalizeUnicodeText(rawPhrase);
  const rawTokens = norm.split(/\s+/).filter((t) => t.length >= 2);
  const expanded = new Set<string>(rawTokens);

  for (const tok of rawTokens) {
    const directSyns = VERNACULAR_SYNONYM_MAP[tok];
    if (directSyns) {
      for (const s of directSyns) expanded.add(s);
    }
    const phonetic = toPhoneticKey(tok);
    if (phonetic && VERNACULAR_SYNONYM_MAP[phonetic]) {
      for (const s of VERNACULAR_SYNONYM_MAP[phonetic]!) expanded.add(s);
    }
    const latin = transliterateDevanagariToLatin(tok);
    if (latin && VERNACULAR_SYNONYM_MAP[latin]) {
      for (const s of VERNACULAR_SYNONYM_MAP[latin]!) expanded.add(s);
    }
  }

  return {
    tokens: rawTokens,
    expandedTokens: Array.from(expanded),
  };
}

function scoreProductAgainstTokens(
  product: ProductCatalogItem,
  tokens: string[],
  expandedTokens: string[],
): { confidence: number; matchedVia: string } {
  const labels = [
    product.name,
    ...(product.brand ? [product.brand] : []),
    ...product.aliases.map((a) => a.alias_text),
  ];

  let bestScore = 0;
  let matchedVia = product.name;

  for (const label of labels) {
    const normLabel = normalizeUnicodeText(label);
    const labelWords = normLabel.split(/\s+/).filter(Boolean);
    const phoneticLabel = toPhoneticKey(label);

    let hits = 0;
    let totalWeight = 0;

    for (const tok of expandedTokens) {
      const isDirect = tokens.includes(tok);
      const weight = isDirect ? 1 : 0.85;
      const pTok = toPhoneticKey(tok);

      if (labelWords.some((w) => w === tok || w.startsWith(tok))) {
        hits += weight;
        totalWeight += weight;
      } else if (normLabel.includes(tok)) {
        hits += weight * 0.9;
        totalWeight += weight;
      } else if (pTok.length >= 2 && phoneticLabel.includes(pTok)) {
        hits += weight * 0.82;
        totalWeight += weight;
      }
    }

    if (totalWeight > 0) {
      // Bonus for matching multiple tokens or primary alias/name
      const coverage = Math.min(1, hits / Math.max(1, tokens.length));
      const score = Math.min(0.99, 0.55 + coverage * 0.42);
      if (score > bestScore) {
        bestScore = score;
        matchedVia = label;
      }
    }
  }

  return {
    confidence: Number(bestScore.toFixed(2)),
    matchedVia,
  };
}

/**
 * Matches a spoken item phrase against the local store catalog.
 * Returns up to 3 candidates when score >= 0.6 and marks ambiguity when multiple
 * distinct products tie closely (difference <= 0.08).
 */
export function matchVoiceProduct(
  rawPhrase: string,
  products: ReadonlyArray<ProductCatalogItem>,
): VoiceProductMatchResult {
  const { tokens, expandedTokens } = expandSpokenTokens(rawPhrase);
  if (tokens.length === 0) {
    return { matched: null, candidates: [], ambiguous: false, confidence: 0 };
  }

  const candidates: VoiceProductCandidate[] = [];

  for (const product of products) {
    if (!product.is_active) continue;
    const scored = scoreProductAgainstTokens(product, tokens, expandedTokens);
    if (scored.confidence >= MINIMUM_PRODUCT_CONFIDENCE) {
      candidates.push({
        productId: product.id,
        productName: product.name,
        baseUnitLabel: product.base_unit_label,
        sellingPrice: product.selling_price,
        quantityAvailableBaseUnits: product.quantityAvailableBaseUnits,
        confidence: scored.confidence,
        matchedVia: scored.matchedVia,
      });
    }
  }

  candidates.sort(
    (a, b) =>
      b.confidence - a.confidence ||
      b.quantityAvailableBaseUnits - a.quantityAvailableBaseUnits ||
      a.productName.localeCompare(b.productName),
  );

  const top3 = candidates.slice(0, 3);
  if (top3.length === 0) {
    return { matched: null, candidates: [], ambiguous: false, confidence: 0 };
  }

  const top = top3[0]!;
  const second = top3[1];
  const ambiguous = Boolean(second && top.confidence - second.confidence <= 0.06);

  return {
    matched: ambiguous ? null : top,
    candidates: top3,
    ambiguous,
    confidence: top.confidence,
  };
}
