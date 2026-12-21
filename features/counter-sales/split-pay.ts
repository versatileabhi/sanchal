import type { CounterSalePaymentStatus } from "@/features/counter-sales/types";

export type SplitAllocationMode = "CASH" | "UPI" | "KHATA";

export interface SplitPaymentAllocationInput {
  paymentMode: SplitAllocationMode;
  amountPaise: number;
  upiMarkedReceived?: boolean;
}

export interface NormalizedSplitAllocation {
  paymentMode: SplitAllocationMode;
  amountPaise: number;
  amount: number;
  paymentStatus: CounterSalePaymentStatus;
}

export function toPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Number((Math.trunc(paise) / 100).toFixed(2));
}

export interface SplitValidationResult {
  valid: boolean;
  errorCode?: string;
  errorMessage?: string;
  totalAllocatedPaise: number;
  remainingPaise: number;
  cashPaise: number;
  upiPaise: number;
  khataPaise: number;
  normalized: NormalizedSplitAllocation[];
}

/**
 * Pure integer-paise validator for SplitPay (Cash + UPI + Khata).
 * Rejects negative, fractional/non-integer paise, duplicate payment modes,
 * mismatched totals, missing customer when Khata > 0, and unconfirmed UPI allocations.
 */
export function validateSplitAllocationsPaise(input: {
  grandTotalPaise: number;
  allocations: ReadonlyArray<SplitPaymentAllocationInput>;
  customerId?: string | null;
}): SplitValidationResult {
  const grandTotalPaise = Math.trunc(input.grandTotalPaise);

  if (!Number.isSafeInteger(grandTotalPaise) || grandTotalPaise <= 0) {
    return {
      valid: false,
      errorCode: "INVALID_SALE_TOTAL",
      errorMessage: "Sale total must be greater than ₹0.00.",
      totalAllocatedPaise: 0,
      remainingPaise: 0,
      cashPaise: 0,
      upiPaise: 0,
      khataPaise: 0,
      normalized: [],
    };
  }

  const seenModes = new Set<SplitAllocationMode>();
  let totalAllocatedPaise = 0;
  let cashPaise = 0;
  let upiPaise = 0;
  let khataPaise = 0;
  let upiConfirmed = true;
  const normalized: NormalizedSplitAllocation[] = [];

  for (const alloc of input.allocations) {
    if (!Number.isInteger(alloc.amountPaise) || alloc.amountPaise < 0) {
      return {
        valid: false,
        errorCode: "INVALID_ALLOCATION_AMOUNT",
        errorMessage: `Allocation for ${alloc.paymentMode} must be a non-negative integer paise value.`,
        totalAllocatedPaise,
        remainingPaise: grandTotalPaise - totalAllocatedPaise,
        cashPaise,
        upiPaise,
        khataPaise,
        normalized: [],
      };
    }

    if (alloc.amountPaise === 0) {
      continue;
    }

    if (seenModes.has(alloc.paymentMode)) {
      return {
        valid: false,
        errorCode: "DUPLICATE_ALLOCATION_MODE",
        errorMessage: `Duplicate ${alloc.paymentMode} allocation is not allowed.`,
        totalAllocatedPaise,
        remainingPaise: grandTotalPaise - totalAllocatedPaise,
        cashPaise,
        upiPaise,
        khataPaise,
        normalized: [],
      };
    }
    seenModes.add(alloc.paymentMode);

    totalAllocatedPaise += alloc.amountPaise;

    if (alloc.paymentMode === "CASH") {
      cashPaise += alloc.amountPaise;
      normalized.push({
        paymentMode: "CASH",
        amountPaise: alloc.amountPaise,
        amount: fromPaise(alloc.amountPaise),
        paymentStatus: "CASH_RECEIVED",
      });
    } else if (alloc.paymentMode === "UPI") {
      upiPaise += alloc.amountPaise;
      upiConfirmed = Boolean(alloc.upiMarkedReceived);
      normalized.push({
        paymentMode: "UPI",
        amountPaise: alloc.amountPaise,
        amount: fromPaise(alloc.amountPaise),
        paymentStatus: upiConfirmed ? "MERCHANT_MARKED_RECEIVED" : "INITIATED",
      });
    } else if (alloc.paymentMode === "KHATA") {
      khataPaise += alloc.amountPaise;
      normalized.push({
        paymentMode: "KHATA",
        amountPaise: alloc.amountPaise,
        amount: fromPaise(alloc.amountPaise),
        paymentStatus: "KHATA_RECORDED",
      });
    }
  }

  const remainingPaise = grandTotalPaise - totalAllocatedPaise;

  if (normalized.length === 0 || remainingPaise !== 0) {
    return {
      valid: false,
      errorCode: "ALLOCATION_MISMATCH",
      errorMessage:
        remainingPaise > 0
          ? `Remaining ₹${fromPaise(remainingPaise).toFixed(2)} must be allocated before confirming.`
          : `Allocations exceed bill total by ₹${fromPaise(Math.abs(remainingPaise)).toFixed(2)}.`,
      totalAllocatedPaise,
      remainingPaise,
      cashPaise,
      upiPaise,
      khataPaise,
      normalized,
    };
  }

  if (khataPaise > 0 && (!input.customerId || !input.customerId.trim())) {
    return {
      valid: false,
      errorCode: "CUSTOMER_REQUIRED_FOR_KHATA",
      errorMessage:
        "Select a same-store customer for the Khata credit allocation.",
      totalAllocatedPaise,
      remainingPaise: 0,
      cashPaise,
      upiPaise,
      khataPaise,
      normalized,
    };
  }

  if (upiPaise > 0 && !upiConfirmed) {
    return {
      valid: false,
      errorCode: "UPI_CONFIRMATION_REQUIRED",
      errorMessage:
        "UPI allocation is INITIATED. Mark UPI received at counter (MERCHANT_MARKED_RECEIVED) before finalizing SplitPay.",
      totalAllocatedPaise,
      remainingPaise: 0,
      cashPaise,
      upiPaise,
      khataPaise,
      normalized,
    };
  }

  return {
    valid: true,
    totalAllocatedPaise,
    remainingPaise: 0,
    cashPaise,
    upiPaise,
    khataPaise,
    normalized,
  };
}
