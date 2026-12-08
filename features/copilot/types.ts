export type CopilotToolName =
  | "get_today_recorded_sales"
  | "get_low_stock_products"
  | "get_near_expiry_batches"
  | "get_store_health_summary";

export type CopilotQueryStatus =
  | "ANSWERED"
  | "AMBIGUOUS"
  | "UNSUPPORTED"
  | "ERROR";

export type CopilotLanguage = "mr" | "hi" | "en" | "mixed";

export interface CopilotCandidate {
  productId: string;
  productName: string;
  baseUnitLabel: string;
  quantityAvailableBaseUnits: number;
  matchedVia: string;
}

export interface CopilotQueryResponse {
  status: CopilotQueryStatus;
  detectedLanguage: CopilotLanguage;
  intent: CopilotToolName | "unsupported";
  toolName: CopilotToolName | null;
  answer: string;
  dateWindow: string;
  dataTimestampIso: string;
  candidates: CopilotCandidate[];
  groundedData: Record<string, unknown> | null;
}
