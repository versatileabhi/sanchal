/**
 * Local FMCG packaging image registry backed by `/public/products/*.jpg`.
 * Maps both deterministic Judge Demo IDs and real store product names/brands
 * without breaking or altering database schemas. Returns `null` when no photo exists.
 */

export const PRODUCT_IMAGE_MAP = {
  aashirvaadAtta: "/products/aashirvaad-atta.jpg",
  amulButter: "/products/amul-butter.jpg",
  fortuneOil: "/products/fortune-oil.jpg",
  maggiNoodles: "/products/maggi-noodles.jpg",
  parleG: "/products/parle-g.jpg",
  surfExcel: "/products/surf-excel.jpg",
  tataSalt: "/products/tata-salt.jpg",
  tataTea: "/products/tata-tea.jpg",
} as const;

const DEMO_ID_IMAGE_MAP: Record<string, string> = {
  "sku-amul-butter-100": PRODUCT_IMAGE_MAP.amulButter,
  "sku-parle-g-250": PRODUCT_IMAGE_MAP.parleG,
  "sku-fortune-oil-1l": PRODUCT_IMAGE_MAP.fortuneOil,
  "sku-tata-salt-1kg": PRODUCT_IMAGE_MAP.tataSalt,
  "sku-maggi-70g": PRODUCT_IMAGE_MAP.maggiNoodles,
  "sku-surf-excel-1kg": PRODUCT_IMAGE_MAP.surfExcel,
  "sku-aashirvaad-atta-5kg": PRODUCT_IMAGE_MAP.aashirvaadAtta,
  "sku-tata-tea-250g": PRODUCT_IMAGE_MAP.tataTea,
};

export function resolveProductImageUrl(product: {
  id?: string | null;
  name?: string | null;
  image_url?: string | null;
  imageUrl?: string | null;
}): string | null {
  if (product.imageUrl) return product.imageUrl;
  if (product.image_url) return product.image_url;
  if (product.id && DEMO_ID_IMAGE_MAP[product.id]) {
    return DEMO_ID_IMAGE_MAP[product.id] ?? null;
  }

  const normalized = (product.name ?? "").toLowerCase();
  if (!normalized) return null;

  if (normalized.includes("aashirvaad") || (normalized.includes("atta") && normalized.includes("wheat"))) {
    return PRODUCT_IMAGE_MAP.aashirvaadAtta;
  }
  if (normalized.includes("amul") && normalized.includes("butter")) {
    return PRODUCT_IMAGE_MAP.amulButter;
  }
  if (normalized.includes("fortune") && normalized.includes("oil")) {
    return PRODUCT_IMAGE_MAP.fortuneOil;
  }
  if (normalized.includes("maggi")) {
    return PRODUCT_IMAGE_MAP.maggiNoodles;
  }
  if (normalized.includes("parle-g") || normalized.includes("parle g")) {
    return PRODUCT_IMAGE_MAP.parleG;
  }
  if (normalized.includes("surf excel") || normalized.includes("surf-excel")) {
    return PRODUCT_IMAGE_MAP.surfExcel;
  }
  if (normalized.includes("tata salt")) {
    return PRODUCT_IMAGE_MAP.tataSalt;
  }
  if (normalized.includes("tata tea")) {
    return PRODUCT_IMAGE_MAP.tataTea;
  }

  return null;
}

export function getProductCategoryEmoji(
  categoryName: string | null | undefined,
): string {
  const lower = (categoryName ?? "").toLowerCase();
  if (lower.includes("dairy") || lower.includes("milk") || lower.includes("bakery")) {
    return "🥛";
  }
  if (lower.includes("oil")) return "🫗";
  if (lower.includes("grain") || lower.includes("staple") || lower.includes("rice")) {
    return "🌾";
  }
  if (lower.includes("snack") || lower.includes("biscuit")) return "🍪";
  if (lower.includes("beverage") || lower.includes("tea")) return "☕";
  return "📦";
}
