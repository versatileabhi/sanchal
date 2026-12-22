import type { CounterSalePaymentMode } from "@/features/counter-sales/types";

export type VoiceOrderLanguage = "mr" | "hi" | "en" | "mixed";

export interface VoiceCustomerCandidate {
  customerId: string;
  displayName: string;
  phone: string | null;
  confidence: number;
  matchedVia: "exact" | "phonetic" | "fuzzy";
}

export interface VoiceCustomerMatchResult {
  matched: VoiceCustomerCandidate | null;
  candidates: VoiceCustomerCandidate[];
  ambiguous: boolean;
  confidence: number;
  rawFragment: string | null;
}

export interface VoiceProductCandidate {
  productId: string;
  productName: string;
  baseUnitLabel: string;
  sellingPrice: number;
  quantityAvailableBaseUnits: number;
  confidence: number;
  matchedVia: string;
}

export interface VoiceProductMatchResult {
  matched: VoiceProductCandidate | null;
  candidates: VoiceProductCandidate[];
  ambiguous: boolean;
  confidence: number;
}

export interface ParsedVoiceItem {
  id: string;
  rawSegment: string;
  rawProductPhrase: string;
  quantity: number;
  unitHint: string | null;
  status: "matched" | "ambiguous" | "unmatched";
  selectedProduct: VoiceProductCandidate | null;
  candidates: VoiceProductCandidate[];
  confidence: number;
  lineTotal: number;
}

export interface ParsedVoiceOrder {
  rawTranscript: string;
  detectedLanguage: VoiceOrderLanguage;
  customer: VoiceCustomerMatchResult;
  items: ParsedVoiceItem[];
  paymentModeHint: CounterSalePaymentMode | null;
  totalEstimatedInr: number;
  hasAmbiguity: boolean;
}
