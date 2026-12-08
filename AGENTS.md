# Sanchal — Engineering & AI Contributor Guardrails (`AGENTS.md`)

You are contributing to **Sanchal** (provisional working brand name pending IP India clearance), an AI-first, vernacular-first retail operating system for Indian neighbourhood kirana stores.

- Canonical specification: [`Sanchal_Project_Blueprint.md`](./Sanchal_Project_Blueprint.md) (v2.1 build freeze).
- Working extracts (keep synced with master): [`docs/decisions.md`](./docs/decisions.md), [`docs/data-model.md`](./docs/data-model.md), [`docs/api-contracts.md`](./docs/api-contracts.md).
- Read only the blueprint sections relevant to the task (see Blueprint Section 17.6 context map). Do not rewrite unrelated modules or expand scope into unrequested features.

## Stack & Structure Rules

- Use **TypeScript**, **Next.js App Router**, **Tailwind CSS**, and **Supabase (PostgreSQL + Auth + private Storage)** as a single modular-monolith repository.
- `app/` owns routing and UI composition; `features/` owns domain use cases, validation, and service contracts; `lib/` owns infrastructure adapters and shared utilities; `components/ui/` owns shared accessible primitives.
- Do not add dependencies, microservices, ORMs, or new abstractions without an explicit, measured trade-off.
- Never put secrets in client code or `NEXT_PUBLIC_*` environment variables.

## Controlling Security, Tenancy & RLS Invariants

- **User-scoped Supabase client + real RLS:** Merchant routes and actions must use a user-scoped server client carrying the signed-in user's JWT and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- **Never use `SUPABASE_SECRET_KEY` for routine merchant CRUD or RLS tests:** `SUPABASE_SECRET_KEY` bypasses RLS. Keep it isolated strictly for a trusted finale OCR worker or explicit admin path that performs independent authorisation.
- **`SECURITY DEFINER` RPCs:** Every `SECURITY DEFINER` database function must set `SET search_path = ''`, use fully schema-qualified table names, revoke default `PUBLIC` and `anon` execute grants, grant execute only to intended roles, and check `auth.uid()`, active store membership, and role internally. Never trust client-supplied `store_id`, `profile_id`, or `role` claims without server-side verification.
- **Public surface sanitisation:** Public storefront/catalogue endpoints must never expose purchase costs, `inventory_batches`, supplier invoices, customer records, or Khata balances.

## Controlling Inventory, Batch & Ledger Invariants

- **Default batch & non-null `batch_id`:** Every product is created atomically with a zero-quantity `DEFAULT_MANUAL` batch. Every `stock_ledger` row must reference a non-null `batch_id` and record an append-only movement (`quantity_delta_base_units`).
- **Derived availability:** `quantity_available` is always derived (`SUM(eligible inventory_batches.quantity_on_hand) - SUM(active inventory_reservations.quantity_base_units)`), never stored as a mutable column.
- **No direct projection edits:** `inventory_batches.quantity_on_hand` is a cached projection maintained atomically inside the same database transaction as the `stock_ledger` insert; UI/API routes must never edit it directly.
- **Quick Sale (P0):** Confirmed walk-in counter sales must deduct stock atomically via **FEFO** (earliest known valid expiry first; for no-expiry batches, `DEFAULT_MANUAL` first, then other no-expiry batches by ascending `received_at`) and update Sanchal-recorded sales in the same transaction with idempotency.

## Controlling Invoice OCR & Unit Conversion Invariants

- **Persisted async job contract:** Invoice extraction persists an `ocr_jobs` row and returns `202 Accepted` immediately. Round 1 invokes a bounded processing route (`POST /api/stores/:storeId/ocr-jobs/:jobId/process`) while the UI polls job status (`QUEUED` -> `PROCESSING` -> `NEEDS_REVIEW` / `FAILED`). Never launch detached background promises inside a request; finale/pilot may run the same processor from `scripts/ocr-worker.ts` on a worker-capable host.
- **Mandatory human conversion confirmation:** Every invoice line must visibly verify `quantity_purchased × units_per_purchase_unit = quantity_base_units` (in the product's canonical `base_unit_label`) before purchase confirmation. Never silently default unknown conversions to `1` or invent batch/expiry values.
- **Tax/cost convention:** Operational `inventory_cost_per_base_unit` uses `line_total_payable ÷ confirmed quantity_base_units` (tax-inclusive payable basis). Do not implement GST filing, ITC calculations, or tax advice.

## Controlling AI, Payments & Khata Invariants

- **Read-only Copilot (event MVP):** Sanchal Saathi may only invoke allowlisted, store-scoped read-only queries (`get_today_recorded_sales`, `get_low_stock_products`, `get_near_expiry_batches`, `get_store_health_summary`). No Copilot writes, direct SQL generation, or unconfirmed mutations. Surface ambiguous transliteration/entity matches for user selection.
- **Honest payment states:** Keep UPI `INITIATED`, `MERCHANT_MARKED_RECEIVED`, and provider `VERIFIED` strictly separate. Never mark a payment `VERIFIED` from a UPI app launch or browser redirect.
- **Minimal Khata (finale-only, all-or-nothing):** Excluded from Round 1. If enabled for finale, both `CREDIT_GIVEN` and `PAYMENT_RECEIVED` must be implemented and tested; derived balance = `SUM(CREDIT_GIVEN) - SUM(PAYMENT_RECEIVED)`; `payment_mode = 'KHATA'` requires a valid same-store `customer_id` and atomic `CREDIT_GIVEN` posting. Otherwise keep `KHATA` disabled everywhere.

## Delivery & Verification Rules

- Do not fabricate data, market stats, interviews, competitor claims, screenshots, or passing test results.
- Keep `Sanchal-recorded sales` and incomplete Store Health Scores honestly labelled; never invent reorder thresholds or expiry dates for real stores.
- Before finishing any slice, run `npm run lint`, `npm run typecheck`, relevant tests, and `npm run build`, and report exactly what ran and what passed or failed.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
