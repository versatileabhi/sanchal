export type PublicAvailabilityStatus =
  | "IN_STOCK"
  | "LOW_STOCK"
  | "OUT_OF_STOCK";

export interface PublicStoreProfile {
  slug: string;
  name: string;
  phone: string | null;
  addressText: string | null;
  currency: string;
  timezone: string;
  isOpen: boolean;
}

export interface PublicProductView {
  productId: string;
  productName: string;
  brand: string | null;
  categoryId: string | null;
  categoryName: string | null;
  baseUnitLabel: string;
  sellingPrice: number;
  mrp: number | null;
  availabilityStatus: PublicAvailabilityStatus;
}
