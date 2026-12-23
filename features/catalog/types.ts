import type { InventoryBatchRecord } from "@/features/inventory/types";

export interface CategoryRecord {
  id: string;
  store_id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductAliasRecord {
  id: string;
  store_id: string;
  product_id: string;
  alias_text: string;
  normalised_alias: string;
  language: "mr" | "hi" | "en" | "mixed";
  source: "MERCHANT" | "OBSERVED" | "AI_SUGGESTED";
}

export interface ProductRecord {
  id: string;
  store_id: string;
  name: string;
  normalized_name: string;
  brand: string | null;
  category_id: string | null;
  barcode: string | null;
  base_unit_label: string;
  default_purchase_unit_label: string | null;
  default_units_per_purchase_unit: number | null;
  selling_price: number;
  mrp: number | null;
  reorder_level: number | null;
  image_url?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductCatalogItem extends ProductRecord {
  categoryName: string | null;
  aliases: ProductAliasRecord[];
  batches: InventoryBatchRecord[];
  /** Always derived from eligible ACTIVE batches (minus active reservations when enabled). */
  quantityAvailableBaseUnits: number;
}
