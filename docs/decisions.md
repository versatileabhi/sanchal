# Sanchal — Working Decisions & Scope Extract

> **Canonical source of truth:** [`Sanchal_Project_Blueprint.md`](../Sanchal_Project_Blueprint.md) (v2.1 build freeze, revised 8 December 2026 — see Sections 0, 5, 7, 18, 21.3, 27).  
> This extract is a concise working aid; update the master blueprint's Decision Log (Section 27) whenever a rule changes.

## 1. Release Boundaries & Critical Path

- **Critical path order (Section 5.4):**
  `Store / Auth / RLS` → `Catalogue + base units + DEFAULT_MANUAL batches` → `Immutable stock_ledger` → `Quick Sale (FEFO)` → `Async invoice OCR + pack conversion + confirmation` → `Testing & evidence` → `Read-only Copilot` → `2-component Health Score` → `QR catalogue (read-only)` → `Optional complete Khata (credit + repayment)`.
- **Round 1 Proof (target 20 Dec 2026 — Section 5.1):**
  - P0: Single-store merchant auth + user-scoped RLS; product catalogue with canonical base units, `DEFAULT_MANUAL` batch, append-only `stock_ledger`; async single-page invoice upload → `202` job → bounded processing → pack-conversion review → idempotent confirmation (including first-invoice new-product creation).
  - Stretch only if P0 is green: one-SKU Quick Sale with atomic FEFO deduction.
  - Explicitly out of Round 1: storefront checkout, full PWA/service worker, Khata, Copilot writes, advanced Health Score, distributor/festival modules.
- **Finale MVP (target 9 Jan 2027 — Sections 5.2–5.3):**
  - Adds reliable Quick Sale (conditional multi-line basket only if 21–23 Dec checkpoint is green), stock count reconciliation, read-only vernacular Copilot (2–3 live queries), two-component Health Score (stock readiness + expiry exposure), and optional responsive QR catalogue (read-only).
  - **Minimal Khata (all-or-nothing):** Excluded unless *both* `CREDIT_GIVEN` and `PAYMENT_RECEIVED` + same-store `customer_id` validation are built and tested.

## 2. Controlling Engineering & Product Decisions (v2.1 Freeze)

| Topic | Controlling Decision | Blueprint Ref |
|---|---|---|
| Architecture | Single TypeScript repo: Next.js App Router modular monolith + Tailwind + Supabase (PostgreSQL, Auth, private Storage). No microservices or ORM initially. | [Section 7](../Sanchal_Project_Blueprint.md#7-recommended-technology-stack) |
| Runtime | Node 24 LTS or tested Node 26 LTS (`.nvmrc` pins `24`; avoid Node 27 alpha). Managed Supabase Postgres version as provisioned. | [Section 7.1](../Sanchal_Project_Blueprint.md#71-stack-decision) |
| Tenancy & RLS | User-scoped Supabase client (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` + user JWT) for merchant routes and RLS tests. Never use `SUPABASE_SECRET_KEY` for routine CRUD. `SECURITY DEFINER` RPCs enforce `auth.uid()`, active store membership, role, and `SET search_path = ''`. | [Section 8.1](../Sanchal_Project_Blueprint.md#81-request-path-and-privilege-model), [Section 12.1](../Sanchal_Project_Blueprint.md#121-authentication-rls-and-privileged-rpcs) |
| Inventory & Batches | Every product gets a zero-quantity `DEFAULT_MANUAL` batch. Every `stock_ledger` row has `batch_id NOT NULL`. `quantity_available` is always derived, never stored. | [Section 4.B](../Sanchal_Project_Blueprint.md#b-product-catalogue-inventory-batches-and-quick-sale), [Section 9.2](../Sanchal_Project_Blueprint.md#92-recommended-tables) |
| Counter Sales | Quick Sale deducts stock atomically via FEFO (earliest known valid expiry first; then `DEFAULT_MANUAL` before other no-expiry batches by `received_at`) and updates `Sanchal-recorded sales`. | [Section 4.B](../Sanchal_Project_Blueprint.md#b-product-catalogue-inventory-batches-and-quick-sale), [Section 9.2](../Sanchal_Project_Blueprint.md#92-recommended-tables) |
| Invoice OCR | Persisted `ocr_jobs` (`202 Accepted`) + bounded Round 1 processing route + client polling; never detached promises. Finale may use same-repo `scripts/ocr-worker.ts` on a worker-capable host. | [Section 7.2](../Sanchal_Project_Blueprint.md#72-architecture-choice-modular-monolith-not-microservices), [Section 9.2](../Sanchal_Project_Blueprint.md#92-recommended-tables) |
| Pack Conversion & Tax | Mandatory human review of `quantity_purchased × units_per_purchase_unit = quantity_base_units`. Stock unit cost uses `line_total_payable ÷ quantity_base_units` (prototype convention, not tax/ITC advice). | [Section 4.C](../Sanchal_Project_Blueprint.md#c-first-invoice-onboarding--wholesale-bill-to-inventory-ocr) |
| Copilot | Read-only allowlisted queries (`get_today_recorded_sales`, `get_low_stock_products`, `get_near_expiry_batches`, `get_store_health_summary`). Ambiguous transliterations prompt user selection. | [Section 4.D](../Sanchal_Project_Blueprint.md#d-sanchal-saathi--read-only-vernacular-copilot), [Section 11](../Sanchal_Project_Blueprint.md#11-ai-system-design-and-guardrails) |
| Health Score | Two components only: Stock readiness + Expiry exposure (50/50 when both have data; otherwise incomplete/provisional). Never fabricate reorder thresholds or expiry dates on real stores. | [Section 4.E](../Sanchal_Project_Blueprint.md#e-store-health-score--two-measurable-components) |
| Payments | Separate `INITIATED`, `MERCHANT_MARKED_RECEIVED`, and provider `VERIFIED`. Opening UPI never marks paid. | [Section 9.2](../Sanchal_Project_Blueprint.md#92-recommended-tables), [Section 13.1](../Sanchal_Project_Blueprint.md#131-upi-scope--optional-not-a-p0-dependency) |
| Brand Status | **Sanchal** is **PROVISIONAL / HIGH REVIEW PRIORITY** pending IP India clearance due to adjacent **Biz Sanchal** overlap; keep branding pluggable/easy to rename. | [Section 21.3](../Sanchal_Project_Blueprint.md#213-brand-and-trademark-review--sanchal) |
