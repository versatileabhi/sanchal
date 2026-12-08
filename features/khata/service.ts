import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createCustomerSchema,
  recordKhataPaymentSchema,
  type CreateCustomerInput,
  type RecordKhataPaymentInput,
} from "./schemas";
import type {
  CustomerKhataSummary,
  CustomerRecord,
  KhataEntryRecord,
} from "./types";

export class KhataServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "KhataServiceError";
  }
}

/**
 * Pure derived Khata balance calculation:
 * `SUM(CREDIT_GIVEN.amount) - SUM(PAYMENT_RECEIVED.amount)`.
 */
export function computeKhataSummary(
  entries: ReadonlyArray<Pick<KhataEntryRecord, "entry_type" | "amount">>,
): {
  derivedBalance: number;
  totalCredits: number;
  totalRepayments: number;
} {
  let totalCredits = 0;
  let totalRepayments = 0;

  for (const entry of entries) {
    const amt = Number(entry.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    if (entry.entry_type === "CREDIT_GIVEN") {
      totalCredits += amt;
    } else if (entry.entry_type === "PAYMENT_RECEIVED") {
      totalRepayments += amt;
    }
  }

  return {
    totalCredits: Number(totalCredits.toFixed(2)),
    totalRepayments: Number(totalRepayments.toFixed(2)),
    derivedBalance: Number((totalCredits - totalRepayments).toFixed(2)),
  };
}

async function requireAuthenticatedUser(supabase: SupabaseClient) {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new KhataServiceError("UNAUTHENTICATED", "Sign in required.", 401);
  }
  return user;
}

export async function listStoreCustomers(
  supabase: SupabaseClient,
  storeId: string,
): Promise<CustomerRecord[]> {
  await requireAuthenticatedUser(supabase);

  const { data, error } = await supabase
    .from("customers")
    .select(
      "id, store_id, display_name, phone, consent_recorded, consent_recorded_at, created_at, updated_at",
    )
    .eq("store_id", storeId)
    .order("display_name", { ascending: true })
    .returns<CustomerRecord[]>();

  if (error) {
    throw new KhataServiceError(
      "CUSTOMERS_READ_FAILED",
      "Unable to load store customers.",
      500,
    );
  }

  return data ?? [];
}

export async function createStoreCustomer(
  supabase: SupabaseClient,
  storeId: string,
  rawInput: CreateCustomerInput,
): Promise<CustomerRecord> {
  await requireAuthenticatedUser(supabase);

  const parsed = createCustomerSchema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    throw new KhataServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid customer details.",
      400,
      fieldErrors,
    );
  }

  const input = parsed.data;
  const cleanPhone = input.phone?.trim() || null;

  const { data, error } = await supabase
    .from("customers")
    .insert({
      store_id: storeId,
      display_name: input.displayName,
      phone: cleanPhone,
      consent_recorded: input.consentRecorded,
      consent_recorded_at: input.consentRecorded
        ? new Date().toISOString()
        : null,
    })
    .select(
      "id, store_id, display_name, phone, consent_recorded, consent_recorded_at, created_at, updated_at",
    )
    .single<CustomerRecord>();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new KhataServiceError(
        "DUPLICATE_CUSTOMER_PHONE",
        "A customer with this phone number already exists in your store.",
        409,
        { phone: "Phone number already exists." },
      );
    }
    if (error?.code === "42501") {
      throw new KhataServiceError(
        "FORBIDDEN",
        "Active store membership is required to add customers.",
        403,
      );
    }
    throw new KhataServiceError(
      "CUSTOMER_CREATE_FAILED",
      "Unable to create customer.",
      500,
    );
  }

  return data;
}

export async function getCustomerKhata(
  supabase: SupabaseClient,
  storeId: string,
  customerId: string,
): Promise<CustomerKhataSummary> {
  await requireAuthenticatedUser(supabase);

  const [customerRes, entriesRes] = await Promise.all([
    supabase
      .from("customers")
      .select(
        "id, store_id, display_name, phone, consent_recorded, consent_recorded_at, created_at, updated_at",
      )
      .eq("id", customerId)
      .eq("store_id", storeId)
      .maybeSingle<CustomerRecord>(),
    supabase
      .from("khata_entries")
      .select(
        "id, store_id, customer_id, entry_type, amount, reference_order_id, reference_counter_sale_id, payment_method, note, actor_profile_id, idempotency_key, created_at",
      )
      .eq("store_id", storeId)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .returns<KhataEntryRecord[]>(),
  ]);

  if (customerRes.error || entriesRes.error) {
    throw new KhataServiceError(
      "KHATA_READ_FAILED",
      "Unable to load customer Khata ledger.",
      500,
    );
  }

  if (!customerRes.data) {
    throw new KhataServiceError(
      "CUSTOMER_NOT_FOUND",
      "Customer not found in this store.",
      404,
    );
  }

  const entries = (entriesRes.data ?? []).map((e) => ({
    ...e,
    amount: Number(e.amount),
  }));
  const summary = computeKhataSummary(entries);

  return {
    customer: customerRes.data,
    ...summary,
    entries,
  };
}

export async function recordCustomerKhataPayment(
  supabase: SupabaseClient,
  storeId: string,
  customerId: string,
  rawInput: RecordKhataPaymentInput,
) {
  await requireAuthenticatedUser(supabase);

  const parsed = recordKhataPaymentSchema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    throw new KhataServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid repayment payload.",
      400,
      fieldErrors,
    );
  }

  const input = parsed.data;
  const { data, error } = await supabase.rpc("record_khata_payment", {
    p_store_id: storeId,
    p_customer_id: customerId,
    p_amount: input.amount,
    p_payment_method: input.paymentMethod,
    p_note: input.note || null,
    p_idempotency_key: input.idempotencyKey || null,
  });

  if (error) {
    const msg = error.message ?? "";
    if (msg.includes("OVERPAYMENT_REJECTED")) {
      throw new KhataServiceError(
        "OVERPAYMENT_REJECTED",
        "Repayment exceeds the customer's current outstanding Khata balance.",
        409,
        { amount: "Cannot exceed current balance due." },
      );
    }
    if (msg.includes("CUSTOMER_NOT_FOUND")) {
      throw new KhataServiceError(
        "CUSTOMER_NOT_FOUND",
        "Customer does not belong to this store.",
        404,
      );
    }
    if (msg.includes("FORBIDDEN")) {
      throw new KhataServiceError(
        "FORBIDDEN",
        "Active store membership is required to record repayments.",
        403,
      );
    }
    throw new KhataServiceError(
      "KHATA_PAYMENT_FAILED",
      "Unable to record Khata repayment.",
      500,
    );
  }

  return data as {
    entry: KhataEntryRecord;
    balanceBefore: number;
    balanceAfter: number;
    idempotentReplay: boolean;
  };
}
