# GallaFlow

**An offline-tolerant counter app for Indian Kirana stores: voice billing, split payments, and expiry-aware inventory.**

[Live demo](https://gallaflow.vercel.app) · Try `/dashboard?demo=1` (no account or Supabase keys needed)

---

## The problem

Kirana counters are busiest exactly when software is slowest. Staff type product names on small screens, customers split a bill across cash, UPI, and udhaar, the ledger lives in a notebook, and stock expires on back shelves unnoticed. Cloud-only tools stall when the connection drops.

## What GallaFlow does

| Feature | What it does | How it works |
|---|---|---|
| **Bol Ke Bill** | Speak an order in Marathi, Hindi, or English and get a draft cart to confirm | Browser Web Speech API (`mr-IN`, `hi-IN`, `en-IN`) with typed fallback; a local deterministic parser (`parseVoiceOrder`) handles synonyms, Indic number words, units, and fuzzy product/customer matching. Parsing takes under 12 ms on our 15-SKU demo catalog (parsing step only, excluding speech recognition). |
| **SplitPay** | One bill across Cash + UPI + Khata | Allocations validated in integer paise on the client; a single Postgres function `create_counter_sale` records the sale. UPI must be explicitly marked received by the merchant. Only the credit share posts to the Khata ledger. |
| **FEFO inventory** | Stock deducts from the earliest-expiring batch first | Done inside the same atomic transaction as the sale. |
| **Expiry Rescue** | Suggests clearance discounts for near-expiry batches | 4 to 7 days left: 5%. 0 to 3 days: 10 to 20%, scaled by projected unsold stock. Offers can be shared on WhatsApp. |
| **Mausam Margin** | Flags demand shifts from weather and festivals | OpenWeatherMap if a key is set, otherwise keyless Open-Meteo; static Indian festival calendar for 2024 to 2026. |
| **Sasta Supplier** | Shows procurement price changes | Reads merchant-confirmed purchase-invoice lines. The Purchases flow extracts invoice lines with a vision model (Gemini or OpenAI); a DB trigger fills `supplier_price_history` for confirmed lines (confidence ≥ 0.8). |
| **Galla Twin** | Keeps selling when the network drops | Sales and Khata entries queue in browser IndexedDB and replay with exponential backoff (1.2 s doubling to a 30 s cap, 5 attempts). A diagnostics drawer shows queue state and allows manual flush. |
| **WhatsApp receipts** | Share an itemised bill with payment split and running Khata balance | Built client-side into a `wa.me` link. No WhatsApp Business API or tokens; works with or without a saved phone number. |

Three languages (English, Marathi, Hindi), installable PWA manifest, 390×844-first layout.

## Architecture

```mermaid
graph TD
    subgraph Browser["Browser (Next.js App Router, React 19)"]
        UI["POS / Dashboard / Khata UI"]
        Voice["Web Speech API"] --> Parser["parseVoiceOrder<br/>(local, deterministic)"]
        Parser --> Cart["Draft cart (merchant confirms)"]
        UI --> Cart
        Cart --> Q["IndexedDB: gallaflow_offline_db<br/>stores: snapshots, sync_queue"]
    end
    Q -->|"flush on submit or via Diagnostics<br/>idempotency_key per mutation"| API["Next.js API routes<br/>/api/stores/[storeId]/..."]
    subgraph Supabase["Supabase Postgres (RLS per store)"]
        API --> RPC["create_counter_sale()<br/>one transaction"]
        RPC --> A["Idempotency check<br/>unique(store_id, idempotency_key)"]
        RPC --> B["FEFO deduction<br/>inventory_batches + stock_ledger"]
        RPC --> C["counter_sales, counter_sale_items,<br/>counter_sale_payments"]
        RPC --> D["khata_entries (credit share)"]
    end
    Cart -->|"wa.me link"| WA["WhatsApp share"]
```

**Duplicate handling:** a replayed sale with the same `idempotency_key` returns `200` with `idempotentReplay: true` and writes nothing. HTTP `409` is used for business conflicts such as `INSUFFICIENT_STOCK`. The client also keeps a per-mutation fingerprint (a deterministic string, not a cryptographic hash) so Galla Twin can check that a `409` matches the original payload before marking it Synced or Conflict.

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16.5.1 (App Router), React 19.3.1, TypeScript 5 |
| Styling | Tailwind CSS 4.3.3 |
| Backend | Supabase (Postgres, RLS, `@supabase/supabase-js` 2.x, `@supabase/ssr`) |
| Client storage | Raw IndexedDB mirrored to localStorage |
| Voice | Browser Web Speech API + local TypeScript parser |
| OCR | Gemini / OpenAI vision (Purchases flow, server-side) |
| Weather | OpenWeatherMap or Open-Meteo |
| Tests | Vitest 4.1.12 |

## Data model (22 tables)

`profiles`, `stores`, `store_members`, `categories`, `products`, `product_aliases`, `inventory_batches`, `stock_ledger`, `counter_sales`, `counter_sale_items`, `counter_sale_payments`, `customers`, `khata_entries`, `suppliers`, `purchase_invoices`, `purchase_invoice_lines`, `purchases`, `ocr_jobs`, `batch_clearance_offers`, `supplier_price_history`, `copilot_query_logs`, `store_health_snapshots`.

**Money:** SplitPay allocations (`counter_sale_payments.amount_paise`) and `supplier_price_history.unit_price_paise` are `bigint` paise. Sale totals, Khata entries, and product prices are stored as `numeric(12,2)` rupees.

## Tests

96 unit tests across 11 suites (`npm test`): `auth-and-tenancy`, `bol-ke-bill`, `catalog-inventory`, `copilot-and-health`, `counter-sales-fefo`, `mausam-margin`, `offline-sync-and-demo`, `public-khata-demo`, `purchases-ocr`, `sasta-supplier`, `splitpay-expiry-galla-twin`.

6 live-database RLS integration suites (tenancy isolation, FEFO and idempotency replay, concurrent oversell block, Khata, purchases storage, copilot) are skipped unless a Supabase instance is configured.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000/dashboard?demo=1
npm test
npm run typecheck
npm run build
```

Demo mode (`?demo=1`) runs from a seeded snapshot with no Supabase env vars. Mutations persist in browser storage. For the full stack, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` and apply `supabase/migrations/`.

## Known limitations

- No service worker: the app is installable (manifest and icons), but a cold reload while offline will not load. Offline selling works while the app is already open.
- Queue replay runs on submit or manual flush from Galla Twin Diagnostics. There is no background sync.
- Speech recognition quality depends on the user's browser vendor.
- Voice orders always go to a draft cart for merchant confirmation.
- Sasta Supplier depends on merchant-confirmed invoices; it does not run OCR itself.
