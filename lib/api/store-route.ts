import { z } from "zod";
import { CatalogServiceError } from "@/features/catalog/service";
import { CopilotServiceError } from "@/features/copilot/service";
import { CounterSaleServiceError } from "@/features/counter-sales/service";
import { HealthServiceError } from "@/features/health/service";
import { InventoryServiceError } from "@/features/inventory/service";
import { KhataServiceError } from "@/features/khata/service";
import { PurchaseServiceError } from "@/features/purchases/service";
import { StorefrontServiceError } from "@/features/storefront/service";
import { StoreServiceError } from "@/features/stores/service";
import { errorResponse } from "@/lib/api/response";
import { FileValidationError } from "@/lib/security/file-upload";
import { SupabaseConfigError } from "@/lib/supabase/config";

const uuidSchema = z.string().uuid();

export function isValidUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}

export function handleStoreRouteError(
  error: unknown,
  fallbackMessage: string,
) {
  if (error instanceof SupabaseConfigError) {
    return errorResponse(
      "SUPABASE_NOT_CONFIGURED",
      "Supabase environment variables are not configured.",
      503,
    );
  }
  if (error instanceof FileValidationError) {
    return errorResponse(error.code, error.message, error.statusCode);
  }
  if (
    error instanceof CatalogServiceError ||
    error instanceof InventoryServiceError ||
    error instanceof CounterSaleServiceError ||
    error instanceof PurchaseServiceError ||
    error instanceof KhataServiceError ||
    error instanceof StoreServiceError
  ) {
    return errorResponse(
      error.code,
      error.message,
      error.statusCode,
      error.fieldErrors,
    );
  }
  if (
    error instanceof CopilotServiceError ||
    error instanceof HealthServiceError ||
    error instanceof StorefrontServiceError
  ) {
    return errorResponse(error.code, error.message, error.statusCode);
  }
  return errorResponse("INTERNAL_ERROR", fallbackMessage, 500);
}
