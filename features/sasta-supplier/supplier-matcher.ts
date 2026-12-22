import { levenshteinDistance } from "@/features/voice-checkout/customer-matcher";

const LEGAL_SUFFIXES = [
  "private limited",
  "pvt ltd",
  "pvt. ltd.",
  "pvt",
  "ltd",
  "limited",
  "llp",
  "inc",
  "co",
  "company",
  "enterprises",
  "enterprise",
  "distributors",
  "distributor",
  "wholesale",
  "wholesalers",
  "traders",
  "agencies",
];

/**
 * Normalizes supplier names locally for grouping (strips legal/trade suffixes & punctuation).
 */
export function normalizeSupplierName(rawName: string): string {
  let clean = rawName
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.,&()[\]{}'"-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const suffix of LEGAL_SUFFIXES) {
    const pattern = new RegExp(`\\b${suffix.replace(/\./g, "\\.")}\\b`, "gi");
    clean = clean.replace(pattern, " ");
  }

  return clean.replace(/\s+/g, " ").trim() || rawName.toLowerCase().trim();
}

/**
 * Groups variant supplier names (typos, abbreviations, legal suffixes) into canonical keys
 * while preserving the cleanest display name for UI presentation.
 */
export function groupSupplierNames(
  names: ReadonlyArray<string>,
): Map<string, { canonicalKey: string; displayName: string }> {
  const clusters: Array<{ canonicalKey: string; displayName: string }> = [];
  const mapping = new Map<string, { canonicalKey: string; displayName: string }>();

  for (const raw of names) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const norm = normalizeSupplierName(trimmed);

    let matchedCluster = clusters.find((c) => {
      if (c.canonicalKey === norm) return true;
      if (c.canonicalKey.includes(norm) || norm.includes(c.canonicalKey)) {
        return Math.min(c.canonicalKey.length, norm.length) >= 4;
      }
      const dist = levenshteinDistance(c.canonicalKey, norm);
      return dist <= 2 && Math.min(c.canonicalKey.length, norm.length) >= 5;
    });

    if (!matchedCluster) {
      matchedCluster = {
        canonicalKey: norm,
        displayName: trimmed,
      };
      clusters.push(matchedCluster);
    }

    mapping.set(raw, matchedCluster);
  }

  return mapping;
}
