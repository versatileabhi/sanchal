import type { FestivalEntry } from "./types";

/**
 * Static Indian festival calendar (2024–2026) — zero external API calls.
 */
export const INDIAN_FESTIVALS_2024_2026: readonly FestivalEntry[] = [
  // 2024
  { name: "Makar Sankranti", dateIso: "2024-01-15", boostCategories: ["Staples & Oils", "Snacks & Beverages"] },
  { name: "Holi", dateIso: "2024-03-25", boostCategories: ["Snacks & Beverages", "Dairy & Bakery"] },
  { name: "Gudi Padwa", dateIso: "2024-04-09", boostCategories: ["Staples & Oils", "Dairy & Bakery"] },
  { name: "Raksha Bandhan", dateIso: "2024-08-19", boostCategories: ["Snacks & Beverages", "Dairy & Bakery"] },
  { name: "Ganesh Chaturthi", dateIso: "2024-09-07", boostCategories: ["Dairy & Bakery", "Staples & Oils"] },
  { name: "Diwali", dateIso: "2024-11-01", boostCategories: ["Staples & Oils", "Snacks & Beverages", "Dairy & Bakery"] },
  // 2025
  { name: "Makar Sankranti", dateIso: "2025-01-14", boostCategories: ["Staples & Oils", "Snacks & Beverages"] },
  { name: "Holi", dateIso: "2025-03-14", boostCategories: ["Snacks & Beverages", "Dairy & Bakery"] },
  { name: "Gudi Padwa", dateIso: "2025-03-30", boostCategories: ["Staples & Oils", "Dairy & Bakery"] },
  { name: "Raksha Bandhan", dateIso: "2025-08-09", boostCategories: ["Snacks & Beverages", "Dairy & Bakery"] },
  { name: "Ganesh Chaturthi", dateIso: "2025-08-27", boostCategories: ["Dairy & Bakery", "Staples & Oils"] },
  { name: "Diwali", dateIso: "2025-10-20", boostCategories: ["Staples & Oils", "Snacks & Beverages", "Dairy & Bakery"] },
  // 2026
  { name: "Makar Sankranti", dateIso: "2026-01-14", boostCategories: ["Staples & Oils", "Snacks & Beverages"] },
  { name: "Holi", dateIso: "2026-03-04", boostCategories: ["Snacks & Beverages", "Dairy & Bakery"] },
  { name: "Gudi Padwa", dateIso: "2026-03-19", boostCategories: ["Staples & Oils", "Dairy & Bakery"] },
  { name: "Raksha Bandhan", dateIso: "2026-08-28", boostCategories: ["Snacks & Beverages", "Dairy & Bakery"] },
  { name: "Ganesh Chaturthi", dateIso: "2026-09-14", boostCategories: ["Dairy & Bakery", "Staples & Oils"] },
  { name: "Navratri / Dussehra", dateIso: "2026-10-20", boostCategories: ["Staples & Oils", "Dairy & Bakery"] },
  { name: "Diwali", dateIso: "2026-11-08", boostCategories: ["Staples & Oils", "Snacks & Beverages", "Dairy & Bakery"] },
  { name: "Christmas / Year-End", dateIso: "2026-12-25", boostCategories: ["Dairy & Bakery", "Snacks & Beverages"] },
];

export function findUpcomingFestival(
  targetDateIso: string,
  windowDays = 2,
): FestivalEntry | null {
  const targetMs = Date.parse(`${targetDateIso}T00:00:00Z`);
  if (!Number.isFinite(targetMs)) return null;

  for (const festival of INDIAN_FESTIVALS_2024_2026) {
    const festMs = Date.parse(`${festival.dateIso}T00:00:00Z`);
    const diffDays = Math.round((festMs - targetMs) / 86_400_000);
    if (diffDays >= 0 && diffDays <= windowDays) {
      return festival;
    }
  }
  return null;
}
