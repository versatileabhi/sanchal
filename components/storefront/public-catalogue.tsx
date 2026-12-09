"use client";

import { useMemo, useState } from "react";
import {
  Alert,
  AwningDivider,
  Badge,
  BrandLogo,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  ThemeToggle,
} from "@/components/ui";
import type {
  PublicProductView,
  PublicStoreProfile,
} from "@/features/storefront/types";
import { formatINR } from "@/lib/utils/currency";

export interface PublicCatalogueProps {
  store: PublicStoreProfile;
  products: PublicProductView[];
}

export function PublicCatalogue({ store, products }: PublicCatalogueProps) {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");

  const categories = useMemo(() => {
    const names = new Set<string>();
    for (const p of products) {
      if (p.categoryName) names.add(p.categoryName);
    }
    return Array.from(names).sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory && p.categoryName !== selectedCategory) {
        return false;
      }
      if (!needle) return true;
      return (
        p.productName.toLowerCase().includes(needle) ||
        (p.brand?.toLowerCase().includes(needle) ?? false) ||
        (p.categoryName?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [products, query, selectedCategory]);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border-warm bg-surface">
        <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-[family-name:var(--font-display)] text-xl font-bold text-foreground sm:text-2xl">
                {store.name}
              </h1>
              <Badge variant={store.isOpen ? "forest" : "danger"}>
                {store.isOpen ? "Open" : "Closed"}
              </Badge>
            </div>
            <p className="text-xs text-ink-secondary">
              {store.addressText || "Neighbourhood kirana store"}
              {store.phone ? ` · ${store.phone}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <BrandLogo variant="mark" />
          </div>
        </div>
        <AwningDivider height="medium" />
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
        <Alert variant="info" title="Catalogue View (In-Store Pickup / Call)">
          Browse available items and current selling prices. Online checkout and
          order submission are not enabled in this release.
        </Alert>

        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="flex-1">
            <Input
              aria-label="Search store catalogue"
              placeholder="Search items or brands..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {categories.length > 0 ? (
            <select
              aria-label="Filter by category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="min-h-11 rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
            >
              <option value="">All categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {filteredProducts.length === 0 ? (
          <Alert variant="info">
            No matching items are currently listed in this store catalogue.
          </Alert>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {filteredProducts.map((product) => {
              const badge =
                product.availabilityStatus === "IN_STOCK"
                  ? { variant: "forest" as const, label: "In Stock" }
                  : product.availabilityStatus === "LOW_STOCK"
                    ? { variant: "amber" as const, label: "Low Stock" }
                    : { variant: "danger" as const, label: "Out of Stock" };

              return (
                <Card key={product.productId}>
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">
                        {product.productName}
                      </CardTitle>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex items-baseline justify-between gap-2 pt-2">
                    <div className="text-xs text-ink-secondary">
                      {product.brand ? `${product.brand} · ` : ""}
                      {product.categoryName ? `${product.categoryName} · ` : ""}
                      per {product.baseUnitLabel}
                    </div>
                    <div className="text-right">
                      <span className="tabular-inr font-[family-name:var(--font-display)] text-lg font-bold text-saffron-hover">
                        {formatINR(product.sellingPrice)}
                      </span>
                      {product.mrp !== null &&
                      product.mrp > product.sellingPrice ? (
                        <span className="ml-1.5 text-xs text-ink-muted line-through">
                          {formatINR(product.mrp)}
                        </span>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
