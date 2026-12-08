export type PurchaseInvoiceStatus =
  | "UPLOADED"
  | "PROCESSING"
  | "NEEDS_REVIEW"
  | "CONFIRMED"
  | "FAILED"
  | "REJECTED";

export type OcrJobStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";

export type InvoiceLineReviewStatus =
  | "ACCEPTED"
  | "EDITED"
  | "REJECTED"
  | "NEEDS_REVIEW";

export interface PurchaseInvoiceRecord {
  id: string;
  store_id: string;
  supplier_id: string | null;
  supplier_name_extracted: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  storage_path: string;
  original_mime_type: string;
  file_size_bytes: number;
  subtotal: number | null;
  tax_total: number | null;
  charges_total: number | null;
  discount_total: number | null;
  grand_total: number | null;
  totals_mismatch_warning: boolean;
  status: PurchaseInvoiceStatus;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OcrJobRecord {
  id: string;
  store_id: string;
  invoice_id: string;
  status: OcrJobStatus;
  attempt_count: number;
  max_attempts: number;
  locked_until: string | null;
  processor_request_id: string | null;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface PurchaseInvoiceLineRecord {
  id: string;
  store_id: string;
  invoice_id: string;
  line_number: number;
  raw_description: string;
  matched_product_id: string | null;
  proposed_product_name: string | null;
  proposed_selling_price: number | null;
  proposed_reorder_level: number | null;
  quantity_purchased: number | null;
  purchase_unit_label: string | null;
  units_per_purchase_unit: number | null;
  base_unit_label: string | null;
  quantity_base_units: number | null;
  unit_rate_ex_tax: number | null;
  tax_rate_percent: number | null;
  tax_amount: number | null;
  line_net_amount: number | null;
  line_total_payable: number | null;
  inventory_cost_per_base_unit: number | null;
  mrp: number | null;
  batch_code: string | null;
  expiry_date: string | null;
  confidence: number | null;
  review_status: InvoiceLineReviewStatus;
  warnings: string[];
}

export interface InvoiceDetailResponse {
  invoice: PurchaseInvoiceRecord;
  latestJob: OcrJobRecord | null;
  lines: PurchaseInvoiceLineRecord[];
}
