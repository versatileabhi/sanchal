# GallaFlow — Data Model & Invariants Extract

> **Canonical source of truth:** [`Sanchal_Project_Blueprint.md`](../Sanchal_Project_Blueprint.md) (Section 9).  
> Conventions: UUID primary keys, `numeric/decimal` for money & fractional quantities, UTC timestamps rendered in `Asia/Kolkata`, currency `INR`.

## 1. Core Domains & Tables

### Identity & Tenancy
- **`profiles`**: `id` (equals Supabase Auth `uid`), `display_name`, optional verified `phone`, `preferred_language` (`mr` | `hi` | `en`).
- **`stores`**: `id`, unique `slug`, `name`, `owner_profile_id`, `phone`, `address_text`, optional `upi_vpa`, `currency` (`INR`), `timezone` (`Asia/Kolkata`), `is_open`, `is_public`.
- **`store_members`**: `id`, `store_id`, `profile_id`, `role` (`OWNER` | `MANAGER` | `STAFF`), `status` (`INVITED` | `ACTIVE` | `REVOKED`), unique (`store_id`, `profile_id`).

### Catalogue & Multilingual Matching
- **`categories`**: `id`, `store_id`, `name`, `sort_order`, `is_active`.
- **`products`**: `id`, `store_id`, `name`, `normalized_name`, optional `brand`, `category_id`, `barcode`, canonical `base_unit_label` (`packet`, `piece`, `gram`, `ml`, etc.), optional `default_purchase_unit_label` / `default_units_per_purchase_unit`, `selling_price`, optional `mrp`, optional `reorder_level`, `is_active`.
- **`product_aliases`**: `id`, `store_id`, `product_id`, `alias_text`, `normalised_alias`, `language` (`mr` | `hi` | `en` | `mixed`), `source` (`MERCHANT` | `OBSERVED` | `AI_SUGGESTED`).

### Inventory Batches, Ledger & Reservations
- **`inventory_batches`**: `id`, `store_id`, `product_id`, `batch_kind` (`DEFAULT_MANUAL` | `PURCHASE`), `is_default_batch`, optional `batch_code`, `manufactured_at`, `expiry_date`, `source_purchase_id`, `quantity_received_base_units`, `quantity_on_hand` (cached projection only), `purchase_cost_per_base_unit`, `mrp`, `received_at`, `status` (`ACTIVE` | `DEPLETED` | `EXPIRED` | `RECALLED`).
- **`stock_ledger`** (append-only): `id`, `store_id`, `product_id`, **`batch_id NOT NULL`**, `movement_type` (`OPENING` | `PURCHASE` | `COUNTER_SALE` | `ONLINE_SALE` | `RETURN` | `ADJUSTMENT` | `DAMAGED` | `EXPIRED`), signed `quantity_delta_base_units`, optional `unit_cost`, `reference_type`, `reference_id`, `reason`, `actor_profile_id`, `idempotency_key`, `created_at`.
- **`inventory_reservations`** (product-level only, for optional LATER online orders): `id`, `store_id`, `product_id`, `order_item_id`, `quantity_base_units`, `status` (`ACTIVE` | `CONSUMED` | `RELEASED` | `EXPIRED`), `expires_at`.

### Counter Sales & Stock Counts
- **`counter_sales`**: `id`, `store_id`, `sale_number`, `status` (`COMPLETED` | `VOIDED`), `subtotal`, `discount_total`, `grand_total`, `payment_mode` (`CASH` | `UPI` | `KHATA`), `payment_status`, optional `customer_id` (mandatory + same-store when `KHATA`), `actor_profile_id`, `idempotency_key`, `created_at`.
- **`counter_sale_items`**: `id`, `counter_sale_id`, `product_id`, `product_name_snapshot`, `quantity_base_units`, `unit_price_snapshot`, `line_total`.
- **`stock_counts` / `stock_count_lines`** (pilot reconciliation): counted vs system variance reviewed into `ADJUSTMENT` ledger events.

### Purchases & Async OCR
- **`suppliers`**: `id`, `store_id`, `name`, optional `phone`, `notes`.
- **`purchase_invoices`**: `id`, `store_id`, optional `supplier_id`, `invoice_number`, `invoice_date`, private `storage_path`, `raw_extraction` jsonb, `status` (`UPLOADED` | `PROCESSING` | `NEEDS_REVIEW` | `CONFIRMED` | `FAILED` | `REJECTED`), `created_by`, optional `confirmed_by`.
- **`ocr_jobs`**: `id`, `store_id`, `invoice_id`, `status` (`QUEUED` | `PROCESSING` | `COMPLETED` | `FAILED`), `attempt_count`, `max_attempts`, `run_after`, `locked_until`, `worker_id` / `processor_request_id`, `last_error_code`.
- **`purchase_invoice_lines`**: `id`, `invoice_id`, `line_number`, `raw_description`, optional `matched_product_id`, `proposed_product_name`, `quantity_purchased`, `purchase_unit_label`, `units_per_purchase_unit`, `base_unit_label`, `quantity_base_units`, nullable cost/tax fields (`unit_rate_ex_tax`, `tax_rate_percent`, `tax_amount`, `line_net_amount`, `line_total_payable`, `inventory_cost_per_base_unit`), optional `mrp`, `batch_code`, `expiry_date`, `confidence`, `review_status` (`ACCEPTED` | `EDITED` | `REJECTED` | `NEEDS_REVIEW`), `warnings` jsonb.
- **`purchases`**: `id`, `store_id`, optional `supplier_id` / `invoice_id`, `purchase_date`, `subtotal`, `tax_total`, `charges_total`, `discount_total`, `grand_total`, `created_by`, `created_at`.

### Customers, Orders (LATER), Payments & Minimal Khata
- **`customers`**: `id`, `store_id`, `display_name`, optional `phone`, consent metadata (never public).
- **`orders` / `order_items`** (LATER): `customer_id` mandatory + composite same-store FK when `payment_mode = 'KHATA'`.
- **`payment_events`**: `id`, `store_id`, optional `order_id` / `counter_sale_id`, `provider`, `provider_reference`, `amount`, `currency`, `status` (`CREATED` | `INITIATED` | `VERIFIED` | `MERCHANT_MARKED_RECEIVED` | `FAILED` | `REFUNDED` | `RECONCILIATION_REQUIRED`), `verification_source`.
- **`khata_entries`** (finale-only, append-only): `id`, `store_id`, `customer_id`, `entry_type` (`CREDIT_GIVEN` | `PAYMENT_RECEIVED`), positive `amount`, optional `reference_order_id` / `reference_counter_sale_id` (with partial unique indexes), `payment_method`, `note`, `actor_profile_id`, `created_at`.

### Audit, Copilot & Health
- **`copilot_query_logs`**, **`audit_logs`**, **`store_health_snapshots`**, **`notifications`** (later).

## 2. Critical Invariants (See [Section 9.3](../Sanchal_Project_Blueprint.md#93-critical-database-invariants))

1. **All stock in batches:** Every product starts with a zero-quantity `DEFAULT_MANUAL` batch; `stock_ledger.batch_id` is `NOT NULL`.
2. **Ledger = source of truth:** `inventory_batches.quantity_on_hand` is updated only inside the same DB transaction as `stock_ledger` inserts and must reconcile to `SUM(quantity_delta_base_units)`.
3. **Derived availability:** `product_available_base_units = SUM(eligible active inventory_batches.quantity_on_hand) - SUM(active inventory_reservations.quantity_base_units)`. Never store `quantity_available`.
4. **FEFO allocation:** Exclude `EXPIRED` / `RECALLED` / expired-by-date batches → consume batches with known valid `expiry_date` ascending → consume `DEFAULT_MANUAL` no-expiry stock first → consume other no-expiry `PURCHASE` batches by ascending `received_at`. Fail cleanly if insufficient stock.
5. **Pack conversion & idempotency:** `quantity_base_units = quantity_purchased × units_per_purchase_unit`. Invoice confirmation and Quick Sale are atomic and idempotent.
6. **Khata safety:** Derived balance = `SUM(CREDIT_GIVEN.amount) - SUM(PAYMENT_RECEIVED.amount)`. Reject repayments exceeding outstanding balance; lock/serialise concurrent repayments; disable `KHATA` mode everywhere unless both event types are active.
7. **RLS & `SECURITY DEFINER`:** All tenant tables enforce RLS on user-scoped queries. `SECURITY DEFINER` RPCs verify `auth.uid()`, active store membership, and role with `SET search_path = ''` and explicit grants.
