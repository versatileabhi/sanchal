# GallaFlow — API & Action Contracts Extract

> **Canonical source of truth:** [`Sanchal_Project_Blueprint.md`](../Sanchal_Project_Blueprint.md) (Section 10 & Section 8.1).  
> All merchant routes authenticate via Supabase Auth session cookies, use a user-scoped Supabase client (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` + user JWT), and enforce store membership + role server-side.

## 1. Response Envelope & Error Rules ([Section 10.8](../Sanchal_Project_Blueprint.md#108-api-response-conventions))

- **Success:** `{ "ok": true, "data": {}, "requestId": "<server-id>" }`
- **Error:** `{ "ok": false, "error": { "code": "INSUFFICIENT_STOCK", "message": "...", "fieldErrors": {} }, "requestId": "<server-id>" }`
- Never return raw DB errors, stack traces, secrets, provider credentials, or private customer/supplier details to the client.

## 2. Route Surface by Release Phase

### Merchant & Store ([Section 10.1](../Sanchal_Project_Blueprint.md#101-merchant--store))
- `GET /api/health` — liveness/readiness check (no secrets).
- `GET /api/me` — authenticated profile and permitted stores.
- `GET /api/stores/:storeId` — merchant store overview.
- `PATCH /api/stores/:storeId` — owner/manager-controlled store settings.

### Catalogue, Inventory & Quick Sale ([Section 10.2](../Sanchal_Project_Blueprint.md#102-catalogue-inventory-and-quick-sale))
- `GET /api/stores/:storeId/products?query=&category=`
- `POST /api/stores/:storeId/products` — creates product + zero-quantity `DEFAULT_MANUAL` batch atomically.
- `PATCH /api/stores/:storeId/products/:productId`
- `POST /api/stores/:storeId/inventory/adjustments` — reason required; posts ledger delta to selected/default batch.
- `GET /api/stores/:storeId/inventory/availability?productId=` — derived availability only.
- `GET /api/stores/:storeId/inventory/ledger?productId=&from=&to=`
- `GET /api/stores/:storeId/inventory/alerts` — low stock & near-expiry alerts.
- `POST /api/stores/:storeId/counter-sales` — Quick Sale (idempotent, atomic FEFO deduction; `KHATA` allowed only when same-store `customer_id` + full Khata repayment loop are enabled).
- `GET /api/stores/:storeId/counter-sales?from=&to=`
- `POST /api/stores/:storeId/stock-counts` — pilot stock reconciliation.

### Invoices & Async OCR Jobs ([Section 10.3](../Sanchal_Project_Blueprint.md#103-invoices--ocr-jobs))
- `POST /api/stores/:storeId/invoices` — validate file type/magic bytes/size, store in private bucket, create `purchase_invoices` metadata.
- `POST /api/stores/:storeId/invoices/:invoiceId/extract` — persist `ocr_jobs` row and return **`202 Accepted`** with job/process reference (never block on full OCR inside upload).
- `POST /api/stores/:storeId/ocr-jobs/:jobId/process` — Round 1 bounded processor route (claims job under lock, runs extraction within host timeout, stores redacted error codes; no detached promises).
- `GET /api/stores/:storeId/invoices/:invoiceId` & `GET /api/stores/:storeId/invoices/:invoiceId/status` — polled by UI (`QUEUED` | `PROCESSING` | `NEEDS_REVIEW` | `FAILED`).
- `PATCH /api/stores/:storeId/invoices/:invoiceId/lines` — save merchant line review (`purchase_unit_label`, `units_per_purchase_unit`, cost/tax, batch/expiry, optional new product + `reorder_level`).
- `POST /api/stores/:storeId/invoices/:invoiceId/confirm` — idempotent transaction creating new products (if any), `purchases`, `inventory_batches`, and `stock_ledger` rows.
- `POST /api/stores/:storeId/invoices/:invoiceId/reject`

### Read-Only Copilot ([Section 10.6](../Sanchal_Project_Blueprint.md#106-read-only-copilot))
- `POST /api/stores/:storeId/copilot/query` — classifies Marathi/Hindi/English intent and invokes allowlisted read-only domain queries (`get_today_recorded_sales`, `get_low_stock_products`, `get_near_expiry_batches`, `get_store_health_summary`). Returns date window/timestamp; surfaces ambiguous entity matches. No write endpoints in event MVP.

### Public Catalogue & LATER Orders ([Section 10.4](../Sanchal_Project_Blueprint.md#104-public-store--optional-online-orders--later-except-catalogue-reads))
- `GET /api/public/stores/:slug` & `GET /api/public/stores/:slug/products` — **Finale stretch only** (sanitised view/RPC: shop info, public product name, selling price, availability only; never `inventory_batches` or purchase cost).
- `POST /api/public/stores/:slug/orders` & `GET /api/public/orders/:publicToken` — **LATER** (do not scaffold in event MVP).

### Minimal Khata ([Section 10.5](../Sanchal_Project_Blueprint.md#105-minimal-khata-finale-only-all-or-nothing))
- **Finale-only, all-or-nothing:** `GET/POST /api/stores/:storeId/customers`, `GET /api/stores/:storeId/customers/:customerId/khata`, `POST /api/stores/:storeId/customers/:customerId/khata-entries`. Disabled unless both `CREDIT_GIVEN` and `PAYMENT_RECEIVED` are active.

## 3. Privilege & Validation Rules ([Section 10.7](../Sanchal_Project_Blueprint.md#107-public-and-privileged-data-access-rules))
- Validate all payloads with Zod schemas at the boundary; recompute totals, unit conversions, and stock deductions deterministically on the server.
- Protect cookie-authenticated mutations against CSRF; enforce rate limits on auth, OCR, Copilot, and public routes.
- Never allow `SUPABASE_SECRET_KEY` in browser code or routine merchant route handlers.
