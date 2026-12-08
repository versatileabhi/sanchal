const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrWholeFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const indianNumberFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 3,
});

export interface FormatINROptions {
  /** Omit `.00` paise when exact whole rupees are desired (e.g. summary KPIs). */
  omitWholePaise?: boolean;
  /** Fallback text when amount is null, undefined, or non-finite. */
  fallback?: string;
}

/**
 * Formats a numeric rupee amount in Indian numbering (`en-IN`) with the `₹` symbol.
 */
export function formatINR(
  amount: number | string | null | undefined,
  options: FormatINROptions = {},
): string {
  const { omitWholePaise = false, fallback = "₹0.00" } = options;
  if (amount === null || amount === undefined || amount === "") {
    return fallback;
  }

  const numeric = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(numeric)) {
    return fallback;
  }

  if (omitWholePaise && Number.isInteger(numeric)) {
    return inrWholeFormatter.format(numeric);
  }

  return inrFormatter.format(numeric);
}

/**
 * Parses a user-entered rupee string (stripping `₹`, commas, and whitespace).
 * Returns `null` if empty or invalid rather than coercing bad strings to zero.
 */
export function parseINRInput(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "").trim();
  if (!cleaned) {
    return null;
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Formats base-unit quantities with Indian digit grouping and explicit unit label.
 */
export function formatBaseQuantity(
  quantity: number | string | null | undefined,
  unitLabel: string,
): string {
  const numeric = typeof quantity === "string" ? Number(quantity) : quantity;
  if (numeric === null || numeric === undefined || !Number.isFinite(numeric)) {
    return `0 ${unitLabel}`.trim();
  }
  return `${indianNumberFormatter.format(numeric)} ${unitLabel}`.trim();
}
