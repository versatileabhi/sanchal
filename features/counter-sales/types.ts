import type { BatchKind } from "@/features/inventory/types";

export type CounterSalePaymentMode = "CASH" | "UPI" | "KHATA";

export type CounterSalePaymentStatus =
  | "CASH_RECEIVED"
  | "INITIATED"
  | "MERCHANT_MARKED_RECEIVED"
  | "VERIFIED"
  | "KHATA_RECORDED"
  | "FAILED";

export interface CounterSaleRecord {
  id: string;
  store_id: string;
  sale_number: string;
  status: "COMPLETED" | "VOIDED";
  subtotal: number;
  discount_total: number;
  grand_total: number;
  payment_mode: CounterSalePaymentMode | "KHATA";
  payment_status: CounterSalePaymentStatus;
  customer_id: string | null;
  actor_profile_id: string;
  idempotency_key: string;
  created_at: string;
}

export interface CounterSaleItemRecord {
  id: string;
  store_id: string;
  counter_sale_id: string;
  product_id: string;
  product_name_snapshot: string;
  base_unit_label_snapshot: string;
  quantity_base_units: number;
  unit_price_snapshot: number;
  line_total: number;
  created_at: string;
}

export interface CounterSaleWithItems extends CounterSaleRecord {
  items: CounterSaleItemRecord[];
}

export interface FefoAllocationStep {
  batchId: string;
  batchKind: BatchKind;
  expiryDate: string | null;
  quantityDeductedBaseUnits: number;
}

export interface TodayRecordedSalesSummary {
  istDate: string;
  dateWindowLabel: string;
  totalAmount: number;
  saleCount: number;
  upiAwaitingVerificationCount: number;
  lastUpdatedIso: string;
}
