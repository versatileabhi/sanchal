export type KhataEntryType = "CREDIT_GIVEN" | "PAYMENT_RECEIVED";

export type KhataPaymentMethod = "CASH" | "UPI" | "OTHER";

export interface CustomerRecord {
  id: string;
  store_id: string;
  display_name: string;
  phone: string | null;
  consent_recorded: boolean;
  consent_recorded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface KhataEntryRecord {
  id: string;
  store_id: string;
  customer_id: string;
  entry_type: KhataEntryType;
  amount: number;
  reference_order_id: string | null;
  reference_counter_sale_id: string | null;
  payment_method: KhataPaymentMethod | null;
  note: string | null;
  actor_profile_id: string;
  idempotency_key: string | null;
  created_at: string;
}

export interface CustomerKhataSummary {
  customer: CustomerRecord;
  derivedBalance: number;
  totalCredits: number;
  totalRepayments: number;
  entries: KhataEntryRecord[];
}
