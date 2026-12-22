import type { CustomerRecord } from "@/features/khata/types";
import {
  normalizeUnicodeText,
  toPhoneticKey,
  transliterateDevanagariToLatin,
} from "@/features/copilot/transliteration";
import type {
  VoiceCustomerCandidate,
  VoiceCustomerMatchResult,
} from "./types";

const MINIMUM_CUSTOMER_CONFIDENCE = 0.7;

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1]! + 1,
        prev[j]! + 1,
        prev[j - 1]! + cost,
      );
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j]!;
  }
  return prev[n]!;
}

/**
 * Strips common Marathi/Hindi/English customer postpositions
 * (e.g. "रमेशला" -> "रमेश", "Rameshla" -> "ramesh", "Ramesh ko" -> "ramesh").
 */
export function stripCustomerSuffix(rawToken: string): string {
  let clean = normalizeUnicodeText(rawToken);
  clean = clean.replace(/(ला|ना|चे|ची|चा|को|का|की|के)$/u, "");
  clean = clean.replace(/(la|na|ko|ka|ki|ke)$/i, "");
  return clean.trim();
}

function scoreCustomerToken(
  token: string,
  customer: CustomerRecord,
): { confidence: number; matchedVia: "exact" | "phonetic" | "fuzzy" } {
  const stripped = stripCustomerSuffix(token);
  if (!stripped || stripped.length < 2) {
    return { confidence: 0, matchedVia: "fuzzy" };
  }

  const normName = normalizeUnicodeText(customer.display_name);
  const nameParts = normName.split(/\s+/).filter(Boolean);
  const phoneticToken = toPhoneticKey(stripped);
  const latinToken = transliterateDevanagariToLatin(stripped);

  // 1. Exact full or first-name match
  if (normName === stripped || nameParts.includes(stripped)) {
    return { confidence: 0.98, matchedVia: "exact" };
  }

  // 2. Phonetic exact match across Devanagari <-> Latin (e.g., "रमेश" <-> "Ramesh")
  const namePhonetics = [
    toPhoneticKey(normName),
    ...nameParts.map((p) => toPhoneticKey(p)),
  ];
  if (phoneticToken.length >= 2 && namePhonetics.includes(phoneticToken)) {
    return { confidence: 0.92, matchedVia: "phonetic" };
  }

  // 3. Fuzzy Levenshtein distance <= 2 on part or phonetic key
  let bestDist = Infinity;
  for (const part of nameParts) {
    const d1 = levenshteinDistance(latinToken, part);
    const d2 = levenshteinDistance(phoneticToken, toPhoneticKey(part));
    bestDist = Math.min(bestDist, d1, d2);
  }

  if (bestDist === 0) {
    return { confidence: 0.95, matchedVia: "phonetic" };
  }
  if (bestDist === 1 && phoneticToken.length >= 4) {
    return { confidence: 0.84, matchedVia: "fuzzy" };
  }
  if (bestDist === 2 && phoneticToken.length >= 6) {
    return { confidence: 0.72, matchedVia: "fuzzy" };
  }

  return { confidence: 0, matchedVia: "fuzzy" };
}

/**
 * Matches a spoken customer name fragment (or full order text) against local store customers.
 * Returns top 3 candidates and flags ambiguity when >=2 candidates score >= 0.7 within 0.08.
 */
export function matchVoiceCustomer(
  rawText: string,
  customers: ReadonlyArray<CustomerRecord>,
): VoiceCustomerMatchResult {
  const normalized = normalizeUnicodeText(rawText);
  if (!normalized || customers.length === 0) {
    return {
      matched: null,
      candidates: [],
      ambiguous: false,
      confidence: 0,
      rawFragment: null,
    };
  }

  // Extract explicit customer mention patterns or inspect leading tokens
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const candidateMap = new Map<string, VoiceCustomerCandidate>();

  // Try single words and two-word spans
  const spans: string[] = [];
  for (let i = 0; i < Math.min(tokens.length, 6); i += 1) {
    spans.push(tokens[i]!);
    if (i + 1 < tokens.length) {
      spans.push(`${tokens[i]} ${tokens[i + 1]}`);
    }
  }

  for (const customer of customers) {
    let bestConf = 0;
    let bestVia: "exact" | "phonetic" | "fuzzy" = "fuzzy";

    for (const span of spans) {
      const scored = scoreCustomerToken(span, customer);
      if (scored.confidence > bestConf) {
        bestConf = scored.confidence;
        bestVia = scored.matchedVia;
      }
    }

    if (bestConf >= MINIMUM_CUSTOMER_CONFIDENCE) {
      candidateMap.set(customer.id, {
        customerId: customer.id,
        displayName: customer.display_name,
        phone: customer.phone,
        confidence: Number(bestConf.toFixed(2)),
        matchedVia: bestVia,
      });
    }
  }

  const candidates = Array.from(candidateMap.values())
    .sort((a, b) => b.confidence - a.confidence || a.displayName.localeCompare(b.displayName))
    .slice(0, 3);

  if (candidates.length === 0) {
    return {
      matched: null,
      candidates: [],
      ambiguous: false,
      confidence: 0,
      rawFragment: null,
    };
  }

  const top = candidates[0]!;
  const runnerUp = candidates[1];
  const ambiguous = Boolean(
    runnerUp && top.confidence - runnerUp.confidence <= 0.08,
  );

  return {
    matched: ambiguous ? null : top,
    candidates,
    ambiguous,
    confidence: top.confidence,
    rawFragment: top.displayName,
  };
}
