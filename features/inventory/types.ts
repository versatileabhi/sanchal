export type BatchKind = "DEFAULT_MANUAL" | "PURCHASE";

export type BatchStatus = "ACTIVE" | "DEPLETED" | "EXPIRED" | "RECALLED";

export type StockMovementType =
  | "OPENING"
  | "PURCHASE"
  | "COUNTER_SALE"
  | "ONLINE_SALE"
  | "RETURN"
  | "ADJUSTMENT"
  | "DAMAGED"
  | "EXPIRED";

export const ADJUSTMENT_REASON_CATEGORIES = [
  "damage",
  "spoilage",
  "breakage",
  "returns",
  "correction",
] as const;

export type AdjustmentReasonCategory =
  (typeof ADJUSTMENT_REASON_CATEGORIES)[number];

export interface InventoryBatchRecord {
  id: string;
  store_id: string;
  product_id: string;
  batch_kind: BatchKind;
  is_default_batch: boolean;
  batch_code: string | null;
  manufactured_at: string | null;
  expiry_date: string | null;
  source_purchase_id: string | null;
  quantity_received_base_units: number;
  quantity_on_hand: number;
  purchase_cost_per_base_unit: number | null;
  mrp: number | null;
  received_at: string;
  status: BatchStatus;
  created_at: string;
  updated_at: string;
}

export interface StockLedgerRecord {
  id: string;
  store_id: string;
  product_id: string;
  batch_id: string;
  movement_type: StockMovementType;
  quantity_delta_base_units: number;
  unit_cost: number | null;
  reference_type: string | null;
  reference_id: string | null;
  reason: string | null;
  actor_profile_id: string;
  idempotency_key: string | null;
  created_at: string;
}

export interface StockLedgerWithDetails extends StockLedgerRecord {
  productName: string;
  baseUnitLabel: string;
  batchKind: BatchKind;
  batchCode: string | null;
}

export interface ProductAvailabilitySummary {
  productId: string;
  productName: string;
  baseUnitLabel: string;
  sellingPrice: number;
  reorderLevel: number | null;
  quantityAvailableBaseUnits: number;
}

export interface BatchReconciliationDiscrepancy {
  batchId: string;
  productId: string;
  projectedOnHand: number;
  ledgerSum: number;
  discrepancy: number;
}
