import type { SupabaseClient } from "@supabase/supabase-js";
import { computeDerivedAvailability } from "@/features/inventory/service";
import type { InventoryBatchRecord } from "@/features/inventory/types";
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductInput,
  type UpdateProductInput,
} from "./schemas";
import type {
  CategoryRecord,
  ProductAliasRecord,
  ProductCatalogItem,
  ProductRecord,
} from "./types";

export class CatalogServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "CatalogServiceError";
  }
}

function toFieldErrors(
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

async function requireAuthenticatedUser(supabase: SupabaseClient) {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new CatalogServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }
  return user;
}

/**
 * Lists store products, categories, aliases, and batches with derived availability
 * using the caller's user-scoped client under RLS.
 */
export async function listStoreCatalog(
  supabase: SupabaseClient,
  storeId: string,
  options: { query?: string; categoryId?: string; includeInactive?: boolean } = {},
): Promise<{
  products: ProductCatalogItem[];
  categories: CategoryRecord[];
}> {
  await requireAuthenticatedUser(supabase);

  const [categoriesRes, productsRes, aliasesRes, batchesRes] =
    await Promise.all([
      supabase
        .from("categories")
        .select("id, store_id, name, sort_order, is_active, created_at, updated_at")
        .eq("store_id", storeId)
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true })
        .returns<CategoryRecord[]>(),
      (() => {
        let q = supabase
          .from("products")
          .select(
            "id, store_id, name, normalized_name, brand, category_id, barcode, base_unit_label, default_purchase_unit_label, default_units_per_purchase_unit, selling_price, mrp, reorder_level, is_active, created_at, updated_at",
          )
          .eq("store_id", storeId)
          .order("name", { ascending: true });

        if (!options.includeInactive) {
          q = q.eq("is_active", true);
        }
        if (options.categoryId) {
          q = q.eq("category_id", options.categoryId);
        }
        return q.returns<ProductRecord[]>();
      })(),
      supabase
        .from("product_aliases")
        .select(
          "id, store_id, product_id, alias_text, normalised_alias, language, source",
        )
        .eq("store_id", storeId)
        .returns<ProductAliasRecord[]>(),
      supabase
        .from("inventory_batches")
        .select(
          "id, store_id, product_id, batch_kind, is_default_batch, batch_code, manufactured_at, expiry_date, source_purchase_id, quantity_received_base_units, quantity_on_hand, purchase_cost_per_base_unit, mrp, received_at, status, created_at, updated_at",
        )
        .eq("store_id", storeId)
        .order("is_default_batch", { ascending: false })
        .order("expiry_date", { ascending: true, nullsFirst: false })
        .order("received_at", { ascending: true })
        .returns<InventoryBatchRecord[]>(),
    ]);

  if (
    categoriesRes.error ||
    productsRes.error ||
    aliasesRes.error ||
    batchesRes.error
  ) {
    throw new CatalogServiceError(
      "CATALOG_READ_FAILED",
      "Unable to load store catalogue.",
      500,
    );
  }

  const categories = categoriesRes.data ?? [];
  const categoryNameById = new Map(categories.map((c) => [c.id, c.name]));

  const aliasesByProduct = new Map<string, ProductAliasRecord[]>();
  for (const alias of aliasesRes.data ?? []) {
    const existing = aliasesByProduct.get(alias.product_id) ?? [];
    existing.push(alias);
    aliasesByProduct.set(alias.product_id, existing);
  }

  const batchesByProduct = new Map<string, InventoryBatchRecord[]>();
  for (const batch of batchesRes.data ?? []) {
    const existing = batchesByProduct.get(batch.product_id) ?? [];
    existing.push({
      ...batch,
      quantity_received_base_units: Number(batch.quantity_received_base_units),
      quantity_on_hand: Number(batch.quantity_on_hand),
      purchase_cost_per_base_unit:
        batch.purchase_cost_per_base_unit === null
          ? null
          : Number(batch.purchase_cost_per_base_unit),
      mrp: batch.mrp === null ? null : Number(batch.mrp),
    });
    batchesByProduct.set(batch.product_id, existing);
  }

  const needle = options.query?.trim().toLowerCase() ?? "";

  const products: ProductCatalogItem[] = (productsRes.data ?? [])
    .map((product) => {
      const productAliases = aliasesByProduct.get(product.id) ?? [];
      const productBatches = batchesByProduct.get(product.id) ?? [];
      const categoryName = product.category_id
        ? (categoryNameById.get(product.category_id) ?? null)
        : null;

      return {
        ...product,
        selling_price: Number(product.selling_price),
        mrp: product.mrp === null ? null : Number(product.mrp),
        reorder_level:
          product.reorder_level === null ? null : Number(product.reorder_level),
        default_units_per_purchase_unit:
          product.default_units_per_purchase_unit === null
            ? null
            : Number(product.default_units_per_purchase_unit),
        categoryName,
        aliases: productAliases,
        batches: productBatches,
        quantityAvailableBaseUnits: computeDerivedAvailability(productBatches),
      };
    })
    .filter((item) => {
      if (!needle) {
        return true;
      }
      if (
        item.normalized_name.includes(needle) ||
        item.name.toLowerCase().includes(needle) ||
        (item.brand?.toLowerCase().includes(needle) ?? false) ||
        (item.barcode?.toLowerCase().includes(needle) ?? false)
      ) {
        return true;
      }
      return item.aliases.some((alias) =>
        alias.normalised_alias.includes(needle),
      );
    });

  return { products, categories };
}

/**
 * Creates a product with its mandatory zero-quantity DEFAULT_MANUAL batch
 * (and optional opening stock ledger entry) via `create_product_with_default_batch`.
 */
export async function createStoreProduct(
  supabase: SupabaseClient,
  storeId: string,
  rawInput: CreateProductInput,
) {
  await requireAuthenticatedUser(supabase);

  const parsed = createProductSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CatalogServiceError(
      "VALIDATION_ERROR",
      "Please check the product details and try again.",
      400,
      toFieldErrors(parsed.error.issues),
    );
  }

  const input = parsed.data;
  let resolvedCategoryId = input.categoryId ? input.categoryId : null;

  if (!resolvedCategoryId && input.categoryName && input.categoryName.trim()) {
    const cleanCategoryName = input.categoryName.trim();
    const { data: existingCategory } = await supabase
      .from("categories")
      .select("id")
      .eq("store_id", storeId)
      .ilike("name", cleanCategoryName)
      .maybeSingle<{ id: string }>();

    if (existingCategory) {
      resolvedCategoryId = existingCategory.id;
    } else {
      const { data: createdCategory, error: categoryError } = await supabase
        .from("categories")
        .insert({
          store_id: storeId,
          name: cleanCategoryName,
        })
        .select("id")
        .single<{ id: string }>();

      if (categoryError) {
        if (categoryError.code === "42501") {
          throw new CatalogServiceError(
            "FORBIDDEN",
            "Only store owners or managers can create categories.",
            403,
          );
        }
        throw new CatalogServiceError(
          "CATEGORY_CREATE_FAILED",
          "Unable to create category.",
          500,
        );
      }
      resolvedCategoryId = createdCategory.id;
    }
  }

  const { data, error } = await supabase.rpc(
    "create_product_with_default_batch",
    {
      p_store_id: storeId,
      p_name: input.name,
      p_base_unit_label: input.baseUnitLabel,
      p_selling_price: input.sellingPrice,
      p_brand: input.brand || null,
      p_category_id: resolvedCategoryId,
      p_barcode: input.barcode || null,
      p_default_purchase_unit_label: input.defaultPurchaseUnitLabel || null,
      p_default_units_per_purchase_unit:
        input.defaultUnitsPerPurchaseUnit ?? null,
      p_mrp: input.mrp ?? null,
      p_reorder_level: input.reorderLevel ?? null,
      p_opening_quantity: input.openingQuantity ?? 0,
      p_opening_expiry_date: input.openingExpiryDate || null,
      p_aliases: input.aliases && input.aliases.length > 0 ? input.aliases : null,
      p_idempotency_key: input.idempotencyKey || null,
    },
  );

  if (error) {
    const message = error.message ?? "";
    if (message.includes("FORBIDDEN")) {
      throw new CatalogServiceError(
        "FORBIDDEN",
        "Only active store owners or managers can add products.",
        403,
      );
    }
    if (message.includes("UNAUTHENTICATED")) {
      throw new CatalogServiceError("UNAUTHENTICATED", "Sign in required.", 401);
    }
    if (error.code === "23505" || message.includes("barcode")) {
      throw new CatalogServiceError(
        "DUPLICATE_BARCODE",
        "Another product in this store already uses that barcode.",
        409,
        { barcode: "Duplicate barcode in this store." },
      );
    }
    throw new CatalogServiceError(
      "PRODUCT_CREATE_FAILED",
      "Unable to save product.",
      500,
    );
  }

  return data;
}

/**
 * Updates product metadata via user-scoped RLS without mutating batch projections.
 */
export async function updateStoreProduct(
  supabase: SupabaseClient,
  storeId: string,
  productId: string,
  rawInput: UpdateProductInput,
): Promise<ProductRecord> {
  await requireAuthenticatedUser(supabase);

  const parsed = updateProductSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CatalogServiceError(
      "VALIDATION_ERROR",
      "Please check the product update fields.",
      400,
      toFieldErrors(parsed.error.issues),
    );
  }

  const input = parsed.data;
  const patch: Record<string, unknown> = {};

  if (input.name !== undefined) {
    patch.name = input.name;
    patch.normalized_name = input.name.toLowerCase().replace(/\s+/g, " ");
  }
  if (input.brand !== undefined) patch.brand = input.brand;
  if (input.categoryId !== undefined) patch.category_id = input.categoryId;
  if (input.barcode !== undefined) patch.barcode = input.barcode;
  if (input.baseUnitLabel !== undefined) patch.base_unit_label = input.baseUnitLabel;
  if (input.defaultPurchaseUnitLabel !== undefined) {
    patch.default_purchase_unit_label = input.defaultPurchaseUnitLabel;
  }
  if (input.defaultUnitsPerPurchaseUnit !== undefined) {
    patch.default_units_per_purchase_unit = input.defaultUnitsPerPurchaseUnit;
  }
  if (input.sellingPrice !== undefined) patch.selling_price = input.sellingPrice;
  if (input.mrp !== undefined) patch.mrp = input.mrp;
  if (input.reorderLevel !== undefined) patch.reorder_level = input.reorderLevel;
  if (input.isActive !== undefined) patch.is_active = input.isActive;

  const { data, error } = await supabase
    .from("products")
    .update(patch)
    .eq("id", productId)
    .eq("store_id", storeId)
    .select(
      "id, store_id, name, normalized_name, brand, category_id, barcode, base_unit_label, default_purchase_unit_label, default_units_per_purchase_unit, selling_price, mrp, reorder_level, is_active, created_at, updated_at",
    )
    .maybeSingle<ProductRecord>();

  if (error) {
    if (error.code === "42501") {
      throw new CatalogServiceError(
        "FORBIDDEN",
        "Only active store owners or managers can update products.",
        403,
      );
    }
    throw new CatalogServiceError(
      "PRODUCT_UPDATE_FAILED",
      "Unable to update product.",
      500,
    );
  }

  if (!data) {
    throw new CatalogServiceError(
      "PRODUCT_NOT_FOUND",
      "Product not found in this store.",
      404,
    );
  }

  return data;
}
