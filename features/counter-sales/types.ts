import type { BatchKind } from "@/features/inventory/types";
import type { NormalizedSplitAllocation } from "@/features/counter-sales/split-pay";

export type CounterSalePaymentMode = "CASH" | "UPI" | "KHATA" | "SPLIT";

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
  original_subtotal?: number | null;
  clearance_discount_total?: number;
  discount_total: number;
  grand_total: number;
  payment_mode: CounterSalePaymentMode;
  payment_status: CounterSalePaymentStatus;
  payment_allocations?: NormalizedSplitAllocation[];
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
  original_unit_price_snapshot?: number | null;
  discount_amount?: number;
  clearance_offer_id?: string | null;
  batch_id?: string | null;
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
