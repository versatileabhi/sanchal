import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  PublicAvailabilityStatus,
  PublicProductView,
  PublicStoreProfile,
} from "./types";

export class StorefrontServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "StorefrontServiceError";
  }
}

interface RawPublicStoreRow {
  slug: string;
  name: string;
  phone: string | null;
  address_text: string | null;
  currency: string;
  timezone: string;
  is_open: boolean;
}

interface RawPublicProductRow {
  product_id: string;
  product_name: string;
  brand: string | null;
  category_id: string | null;
  category_name: string | null;
  base_unit_label: string;
  selling_price: number | string;
  mrp: number | string | null;
  availability_status: PublicAvailabilityStatus;
}

/**
 * Projects strictly allowlisted public product fields; explicitly strips any
 * purchase cost, batch, expiry, supplier, or Khata fields if ever passed.
 */
export function toPublicProductView(
  raw: RawPublicProductRow & Record<string, unknown>,
): PublicProductView {
  return {
    productId: raw.product_id,
    productName: raw.product_name,
    brand: raw.brand ?? null,
    categoryId: raw.category_id ?? null,
    categoryName: raw.category_name ?? null,
    baseUnitLabel: raw.base_unit_label,
    sellingPrice: Number(raw.selling_price),
    mrp: raw.mrp === null || raw.mrp === undefined ? null : Number(raw.mrp),
    availabilityStatus: raw.availability_status,
  };
}

export async function getPublicStoreBySlug(
  supabase: SupabaseClient,
  slug: string,
): Promise<PublicStoreProfile | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;

  const { data, error } = await supabase.rpc("get_public_store_by_slug", {
    p_slug: cleanSlug,
  });

  if (error) {
    throw new StorefrontServiceError(
      "PUBLIC_STORE_READ_FAILED",
      "Unable to load public store profile.",
      500,
    );
  }

  const rows = (data ?? []) as RawPublicStoreRow[];
  const row = rows[0];
  if (!row) return null;

  return {
    slug: row.slug,
    name: row.name,
    phone: row.phone,
    addressText: row.address_text,
    currency: row.currency,
    timezone: row.timezone,
    isOpen: row.is_open,
  };
}

export async function getPublicStoreProducts(
  supabase: SupabaseClient,
  slug: string,
  options: { query?: string; categoryId?: string } = {},
): Promise<PublicProductView[]> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return [];

  const { data, error } = await supabase.rpc("get_public_store_products", {
    p_slug: cleanSlug,
    p_query: options.query?.trim() || null,
    p_category_id: options.categoryId || null,
  });

  if (error) {
    throw new StorefrontServiceError(
      "PUBLIC_PRODUCTS_READ_FAILED",
      "Unable to load public store catalogue.",
      500,
    );
  }

  return ((data ?? []) as Array<RawPublicProductRow & Record<string, unknown>>).map(
    toPublicProductView,
  );
}
