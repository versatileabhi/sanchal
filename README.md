# Sanchal — AI-First Vernacular Retail OS for Neighbourhood Kirana Stores

> **Brand status:** **Sanchal** is a provisional working project name pending IP India trademark searches and legal clearance (see [`Sanchal_Project_Blueprint.md`](./Sanchal_Project_Blueprint.md) Section 21.3).  
> **Primary line:** *Intelligence for Every Local Business.* · *Parampara Dukaan Ki, Technology Kal Ki.*

## Feature Status Matrix

| Capability | Status | Notes |
|---|---|---|
| Single-store Auth, Onboarding & User-Scoped RLS | **LIVE** | Email/password auth via `@supabase/ssr`, `create_store_with_owner`, `mr` / `hi` / `en` switcher |
| Catalogue, `DEFAULT_MANUAL` Batches & Append-Only Ledger | **LIVE** | Canonical base units, derived availability, mandatory-reason adjustments |
| Quick Sale (Walk-In Counter POS + FEFO) | **LIVE** | Atomic FEFO deduction, idempotency keys, Cash / UPI (`INITIATED` vs `MERCHANT_MARKED_RECEIVED`) / Khata |
| Async Invoice OCR & First-Invoice Onboarding | **LIVE** | Private `invoices` bucket, `202` queued job, bounded Round 1 processor, human conversion confirmation |
| Read-Only Vernacular Copilot (*Sanchal Saathi*) | **LIVE** | 4 allowlisted read tools (`mr`/`hi`/`en`), Devanagari/Latin transliteration, ambiguity prompts |
| Two-Component Store Health Score (`/insights`) | **LIVE** | Stock readiness + expiry exposure only; explicitly marked provisional when data is incomplete |
| Public QR Store Catalogue (`/store/[slug]`) | **LIVE** | Sanitised read-only catalogue (shop info, `₹` prices, availability status only) |
| Minimal Customer Khata (`/khata`) | **LIVE** | Store-scoped `CREDIT_GIVEN` + `PAYMENT_RECEIVED`, derived balance, overpayment rejection |
| Online Checkout, Order Reservations, Delivery & WhatsApp | **ROADMAP** | Deliberately excluded from event MVP |
| Multi-store ERP, GST/ITC Advice, Autonomous AI Writes | **ROADMAP** | Out of scope |

## Prerequisites

- **Node.js:** `24` LTS (pinned in `.nvmrc`; Node 26 LTS also supported once verified)
- **Supabase project** (PostgreSQL + Auth + Storage)
- **AI provider API key** (`AI_PROVIDER=gemini` or `openai`, `AI_API_KEY`, `AI_MODEL_INVOICE`) for invoice OCR extraction

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy environment placeholders:
   ```bash
   cp .env.example .env.local
   ```
   Fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (and `AI_PROVIDER` / `AI_API_KEY` for OCR). Keep `SUPABASE_SECRET_KEY` unset unless running local demo seed/reset scripts.
3. Apply SQL migrations in `supabase/migrations/` in chronological order:
   - `20261208000001_identity_tenancy_rls.sql`
   - `20261208000002_catalog_batches_ledger.sql`
   - `20261208000003_counter_sales_fefo.sql`
   - `20261208000004_purchases_ocr_storage.sql`
   - `20261208000005_copilot_and_health.sql`
   - `20261208000006_public_catalogue_and_khata.sql`
4. Start the development server:
   ```bash
   npm run dev
   ```

## Repeatable Demo Seed & Reset (Local / Test Only)

`scripts/seed-demo.ts` and `scripts/reset-demo.ts` populate `[DEMO] Laxmi Kirana & General Stores` (`/store/demo-laxmi-kirana`) with clearly labelled `[DEMO]` reorder levels, known expiry dates, sample counter sales, and a sample Khata customer.

Both scripts refuse to run when `NODE_ENV=production` or when `NEXT_PUBLIC_APP_URL` is non-local. For a remote non-production test Supabase project, explicitly set `SANCHAL_DEMO_CONFIRM_NONPROD=true`:

```bash
# Requires NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY
npm run db:seed
npm run db:reset
```

## Verification Commands

```bash
npm run lint
npm run typecheck
npm test
npm run build

# End-to-end browser tests (install Chromium binary once first):
npx playwright install chromium
npm run test:e2e
```
