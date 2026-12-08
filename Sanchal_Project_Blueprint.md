# Sanchal — Product, Engineering & AI-Assisted Build Blueprint

> **Primary brand line:** *Intelligence for Every Local Business.*  
> **Supporting campaign line:** *Parampara Dukaan Ki, Technology Kal Ki.*  
> **Category:** AI-first, vernacular operating system for neighbourhood retail  
> **Primary beachhead:** Independent kirana stores in India  
> **Document status:** v2.1 build-freeze blueprint — product and engineering scope frozen; current user-selected project name is Sanchal (provisional pending brand clearance)  
> **Prepared / last revised:** 8 December 2026  
> **Target event:** Build to Lead Challenge 2026–27; Round 1 submission target: 20 December 2026; offline finale target: 9 January 2027

---

## 0. How to use this document

**Implementation note:** This single file is the reviewable master blueprint. Do not paste all 1,700+ lines into every coding-agent request. As implementation starts, create small, maintained extracts under `docs/` (for example `docs/decisions.md`, `docs/data-model.md`, and `docs/api-contracts.md`) only when useful; link each extract back to this master and update the decision log when a rule changes. The extracts are working aids, not competing sources of truth.

This file is the current single source of truth for product scope, engineering decisions, data design, AI behaviour, milestones and validation. It is intentionally more detailed than a pitch deck. It is a scaffold and decision record, not proof that every feature or business assumption has already been validated.

### Decision labels

- **DECIDED** — the recommended default for the first build. Change only when there is a concrete reason.
- **PROVISIONAL** — a sensible starting assumption that must be tested with shopkeepers or in the prototype.
- **LATER** — deliberately excluded from the first usable version.
- **VALIDATE** — do not present as a fact until evidence is collected.

### 8 December 2026 review amendments — current controlling decisions (v2.1 build freeze)

The following decisions supersede any conflicting wording in older sections of this document:

| Severity | Review finding | Updated decision |
|---|---|---|
| Critical | Walk-in counter sales were not captured | Add a minimal Quick Sale flow before advanced Copilot/storefront work; count it in sales and deduct stock through the batch ledger. |
| Critical | Invoice quantities lacked pack conversion | Store canonical base units and review `purchase_unit × units_per_purchase_unit = base_quantity` on every invoice line. |
| High | Batch model allowed stock without a batch | All stock is held in a batch. New products receive a zero-quantity `DEFAULT_MANUAL` batch; `stock_ledger.batch_id` is NOT NULL. |
| High | Reservations and available quantity were ambiguous | Reserve at product level; allocate physical batches FEFO when an accepted order is completed. `quantity_available` is always derived, never stored. |
| High | RLS tests could be bypassed by a server secret key | Merchant requests use a user-scoped client; privileged transactional RPCs validate `auth.uid()` and store membership internally. Public reads expose a sanitised surface only. |
| Medium | Khata sales lacked a customer link | Add `customer_id` to both `orders` and `counter_sales`; it is mandatory whenever `payment_mode = KHATA` and must reference a customer in the same store. |
| High | Khata could only increase balances | Keep Khata out of Round 1. For the finale, support both `CREDIT_GIVEN` and `PAYMENT_RECEIVED`; derive balance as credits minus repayments. If both flows cannot be completed and tested, disable Khata entirely. |
| High | OCR job processor had no deployable runtime | Round 1 uses a persisted job plus an explicitly invoked, bounded processing route; the UI polls the job row. For finale/pilot, run a same-repo Node worker on a worker-capable host if route timeouts/reliability are inadequate. No detached background promises. |
| Medium | Health Score could lack reorder thresholds in a new store | Reorder level is captured during invoice/product review; the repeatable demo store is seeded with clearly labelled sample thresholds and expiry data. Incomplete real data produces an incomplete score, never fabricated values. |
| Medium | Quick Sale Khata path did not create a credit event | A KHATA counter sale creates `CREDIT_GIVEN` in the same transaction; KHATA is disabled unless the full repayment path is also enabled. |
| Low | Default opening-stock batch could be consumed after newer stock | Permit expiry date on manually entered opening stock; where expiry is unknown, treat `DEFAULT_MANUAL` as oldest among no-expiry batches. |
| Low | One-SKU Quick Sale was awkward for real counter baskets | Finale target is a minimal multi-line basket (add item, edit quantity, confirm) if the 21–23 December checkpoint is green; keep Round 1 Quick Sale one-SKU or omit it if OCR proof is at risk. |
| Medium | GST / purchase-cost basis was undefined | Prototype stock cost uses the invoice line's payable total (tax-inclusive) divided by confirmed base quantity; tax fields are stored as invoice data, not used for tax advice or ITC calculations. |
| Medium | OCR could block a request | Upload → queued job → `PROCESSING` → poll → review → confirm. Limit the first live flow to single-page invoices. |
| Scope | Feature set exceeded the calendar | Round 1 is a narrow proof; finale prioritises invoice intake, Quick Sale, inventory integrity and read-only vernacular Copilot. Full PWA installability, Copilot writes and advanced Khata are cut. |

The user-selected working brand is **Sanchal**. Brand clearance is **not complete**. A preliminary web check found an adjacent Indian provider using **Biz Sanchal** for AI, business automation, billing and stock tools for small businesses, including shops. Treat Sanchal as a provisional challenge/project name until the conflict and trademark checks in Section 21.3 are completed.

### Review rules

1. Preserve the product's core positioning: **AI-first kirana operating system**, not another grocery marketplace or only a storefront builder.
2. Do not turn every roadmap idea into an MVP feature. The first goal is one reliable end-to-end workflow.
3. Distinguish working features from mocked screens, assumptions and future plans in every demo and pitch.
4. For the event MVP, keep Copilot read-only. Any future write-capable assistant must propose an action; trusted application logic must validate it, the merchant must confirm it, and the backend must execute it transactionally.
5. Every financial or stock movement must be traceable to an event in an immutable ledger. Every sellable unit of stock must belong to an inventory batch, including manually entered or unattributed stock.
6. Walk-in counter sales are first-class sales events. Do not calculate stock health or sales from storefront orders alone.
7. Product quantities are stored in a canonical base unit. Pack/case conversion must be reviewed before a purchase invoice can be confirmed.
8. When changing a decision, record **what changed, why, impact, and date** in the decision log near the end of this file.
9. **Build freeze:** stop broad blueprint rewrites. Start implementation from the critical path; make further edits only for a concrete implementation blocker, verified evidence, or a decision-log entry. Keep the coding agent context focused by sharing only the relevant `docs/` extracts or sections, not this entire file every time.

---

# 1. Executive product brief

## 1.1 The product in one sentence

**Sanchal is an AI-powered, vernacular-first retail operating system that helps neighbourhood shops digitise inventory, manage customer credit, understand store performance and accept direct local orders without surrendering control of their customer relationships.**

## 1.2 The problem we are solving

Many neighbourhood retailers still manage important parts of the shop through a mix of memory, paper bills, notebooks, calculator entries and messaging apps. This can make it difficult to keep stock accurate, notice expiry risk, track informal credit, understand daily performance and respond to digital ordering expectations.

The product hypothesis is not that every kirana has the same problem or wants a complex ERP. The hypothesis is that a lightweight, affordable tool that works in the retailer's familiar language and fits into existing shop routines can reduce repetitive work and improve visibility.

### Problem hypotheses to validate in the field

| Hypothesis | What to ask / observe | Evidence to collect |
|---|---|---|
| Stock updates are repetitive and often delayed | How is a new wholesale purchase added to stock today? | Observe a real purchase-to-shelf workflow; time it |
| Paper/WhatsApp bills are difficult to convert into usable stock records | Can the retailer show a recent supplier invoice? | Test OCR with permission; count corrections needed |
| Expiry and low-stock items are easy to miss | How are expiry and reorder decisions made? | Examples of missed expiry, stock-outs or emergency purchases |
| Credit balances need frequent manual checking | How is customer udhaar / Khata recorded and reconciled? | Existing notebook/app workflow; privacy concerns |
| Most digital storefront tools add another workflow | How do customers currently place orders? | Number of calls/messages, repeat orders, missed requests |
| English-first forms create friction for some users | Which language would the shopkeeper naturally use? | Let the retailer complete tasks in Marathi/Hindi/English |

**Important:** Do not quote invented market sizes, margin losses, commission rates or adoption percentages. Collect primary evidence and cite a credible public source before putting a statistic in the pitch.

## 1.3 Mission

Empower neighbourhood retailers with accessible technology and practical AI so they can simplify daily operations, make better stock decisions and participate in digital commerce on their own terms.

## 1.4 Vision

A trusted digital operating layer for India's local commerce ecosystem — beginning with kirana stores and later extending to pharmacies, stationery shops, hardware stores and other independent retailers.

## 1.5 Product positioning

> India's neighbourhood shops do not need another marketplace that takes control of their customers. They need practical technology that helps them run, understand and grow their own businesses.

### Positioning statement

For independent neighbourhood retailers who need a simpler way to manage everyday shop operations, Sanchal is an AI-first retail operating system that combines verified inventory workflows, vernacular business assistance, customer Khata and a direct-order storefront. Unlike a listing-only marketplace or a standalone ledger, it connects shop operations into one merchant-controlled workflow.

## 1.6 What Sanchal is — and is not

| Sanchal is | Sanchal is not |
|---|---|
| A merchant operating system | A grocery delivery company in the MVP |
| A stock and purchase workflow | A promise of fully automatic stock accuracy |
| A read-only vernacular assistant in the event MVP | An autonomous agent allowed to change financial records |
| A direct-to-shop local storefront (later customer channel) | A marketplace that must own the customer relationship |
| A vernacular-first product | A translation-only English app |
| A system with explainable recommendations | A black-box score that claims to predict business success |

---

# 2. Users, jobs and value proposition

## 2.1 Primary user: shop owner / proprietor

**Needs:** See today's business position quickly; add stock without retyping every line; know which items are low or near expiry; manage regular customers' credit; receive and fulfil local orders.

**Constraints:** Limited time, variable digital confidence, noisy shop environment, low tolerance for long forms, mixed-quality supplier bills, patchy connectivity and a need to retain control of business records.

**Value proposition:** Spend less time on repetitive recording and more time serving customers, while keeping the final say on stock, credit and orders.

## 2.2 Secondary user: shop assistant / cashier

**Needs:** Search products, update stock with permission, accept orders and view only the information required for their role.

**Value proposition:** Fast routine workflows with clear permissions and fewer accidental changes.

## 2.3 Customer

**Needs:** Find the shop's available items, place a repeat order easily, choose pickup or an agreed fulfilment method, and know the payment / order state.

**Value proposition:** A fast mobile web link or QR code without requiring a separate customer app installation.

## 2.4 Future ecosystem users

- Distributor / wholesaler: receive structured replenishment requests with retailer approval.
- Retail association / business network: help onboard stores and provide training.
- Multi-store owner: compare stores and manage shared catalogue / permissions.

These are later personas, not MVP commitments.

## 2.5 Jobs to be done

1. **When I receive a supplier bill**, help me turn it into a proposed stock update without manually entering every line.
2. **When I am busy serving customers**, let me ask a short question in my own language and get a useful business answer.
3. **When stock is low or near expiry**, bring the issue to my attention with a clear reason and suggested next step.
4. **When a regular customer orders**, let them order directly from my shop and let me approve fulfilment.
5. **When a customer asks about their credit**, show the correct ledger balance with a clear transaction history and privacy controls.

---

# 3. Product principles and non-goals

## 3.1 Product principles

1. **Merchant control first:** A merchant can inspect, correct, reject and reverse supported actions.
2. **Vernacular from the start:** Marathi, Hindi and English are first-class interaction languages, not a final translation pass.
3. **Human verification for uncertain data:** OCR and AI output are suggestions, not accounting truth.
4. **One action, one clear result:** Avoid long ERP-style forms and confusing dashboards.
5. **Explainable intelligence:** Every alert or score shows the inputs and reason behind it.
6. **Low-friction customer access:** A responsive mobile web page via QR/link is enough for the first customer experience; PWA installability is not required.
7. **Trust over automation theatre:** No invented stock, payment confirmation, customer identity or credit balance.
8. **Progressive enhancement:** Core workflows should remain usable when voice, AI or network access is unavailable.

## 3.2 MVP non-goals

- No rider fleet or guaranteed delivery logistics.
- No full multi-vendor marketplace.
- No automatic distributor ordering without merchant confirmation.
- No automated credit scoring or lending.
- No GST filing, accounting certification or tax advice.
- No autonomous price changes.
- No AI-generated stock quantity committed without confirmation.
- No complex multi-branch ERP in the first version.
- No public customer directory exposing phone numbers, Khata balances or order history.

---

# 4. Product scope and feature specification

## 4.1 Product modules

### A. Merchant workspace

**Purpose:** Give the shop owner one reliable home for daily operations, based on recorded events rather than inferred activity.

**MVP cards:**
- Today's recorded sales, combining Quick Sale counter transactions and completed online orders. Label the metric **“Sanchal-recorded sales”**, not total shop turnover.
- Current sellable stock and low-stock products.
- Near-expiry batches.
- Invoice uploads awaiting processing or merchant review.
- A small Store Health summary based only on supported data.

**Acceptance criteria:**
- Dashboard is scoped to one selected store.
- Today's recorded sales include Quick Sale counter transactions and completed online orders only if the optional online-order module is later enabled.
- No card implies that every physical shop transaction is automatically known; display a clear data-coverage note.
- All metrics show a date window and last-updated time.

### B. Product catalogue, inventory batches and Quick Sale

**Purpose:** Keep stock useful and reasonably current by capturing the shop's most frequent movement: walk-in counter sales.

**MVP functions:**
- Add/edit product name, category, base selling unit, selling price, optional barcode and reorder threshold.
- Store stock in a canonical base unit such as `packet`, `piece`, `gram` or `ml`.
- Give every product a zero-quantity `DEFAULT_MANUAL` batch at creation. Opening stock entered manually is added to this batch with an `OPENING` / `ADJUSTMENT` ledger event; allow the merchant to enter an opening-stock expiry date when known.
- Every supplier receipt creates a received batch, even when the supplier does not print a lot code or expiry date. Such a batch is marked as unlabelled / no-lot-data rather than being omitted.
- Quick Sale: choose products, enter quantities, review the itemised amount and confirm. Round 1 may use a one-SKU transaction; the finale target is a minimal multi-line basket (add line, edit quantity, confirm) if the 21–23 December checkpoint is green. Barcode scanning remains later.
- On Quick Sale, deduct stock atomically from eligible batches using FEFO (first-expiry-first-out). Known, valid expiry dates are consumed earliest first. For batches with no expiry, consume `DEFAULT_MANUAL` opening stock first (treated as oldest), then other no-expiry purchase batches by oldest `received_at`.
- Manual stock adjustment with mandatory reason for damage, spoilage, breakage, returns or correction.
- Product search, stock movement history, low-stock threshold and product archive.
- A simple stock-count reconciliation is required before a real pilot: counted quantity versus system quantity creates a reviewed adjustment event. It is lower priority than Quick Sale for the event demo.

**Why Quick Sale is non-negotiable:** Most kirana sales happen at the counter. Without a counter-sale event, stock remains unchanged after a sale; reorder alerts, expiry exposure, sales summaries and AI answers then become misleading. Quick Sale is more important to stock integrity than advanced Copilot actions or PWA installability.

**Batch rule:** All stock lives in `inventory_batches`. `stock_ledger.batch_id` is NOT NULL. A product with only hand-entered or unattributed stock still has a default batch. A batch with unknown expiry is not assigned an invented expiry date.

**Acceptance criteria:**
- A confirmed counter sale creates a sale record and one or more negative stock-ledger entries in one database transaction.
- Batch allocation never sells more than the product's derived available quantity.
- The same idempotency key cannot create a duplicate sale.
- The dashboard's recorded sales total includes Quick Sale transactions.
- A product never has a stock movement without a batch reference.

### C. First invoice onboarding — wholesale bill to inventory (OCR)

**Purpose:** Make the first supplier invoice the fastest way to digitise an otherwise empty store catalogue.

**First-store experience:** When a new store has no catalogue, the primary call to action is **“Scan your first supplier bill”**. For every unmatched invoice line, the merchant can create a product from the reviewed line. Confirming the invoice creates the product, a received inventory batch and stock-ledger event together. The merchant does not need to pre-build a full catalogue before seeing value.

**Flow:**
1. Merchant uploads a supported photo or single-page PDF.
2. Server validates the file and stores it in a private bucket.
3. API creates an invoice record and durable OCR job, returns `202 Accepted`, and sets status to `PROCESSING`.
4. Round 1 processing route (or finale Node worker) extracts supplier, invoice date, line descriptions, quantities, purchase units, unit rates, tax amounts, line totals, MRP, batch/expiry when visibly present.
5. UI polls invoice/job status with backoff. Once processing completes, the invoice becomes `NEEDS_REVIEW`.
6. Catalogue matching proposes an existing product or marks the line as a new product.
7. Merchant reviews the unit conversion, calculated base quantity, product match, price, tax and batch/expiry fields. For new products, the review form also asks for an optional reorder level (in base units); the merchant may leave it unconfigured, in which case that product is excluded from stock-readiness scoring.
8. Merchant confirms. Backend creates product(s) where necessary, purchase, batch(es) and stock-ledger entries in one idempotent transaction.
9. UI displays exactly what changed and the updated stock.

**Pack / unit conversion is mandatory:**

Every product has a canonical `base_unit_label`. Each purchase line records:

- `quantity_purchased` — e.g. `2`;
- `purchase_unit_label` — e.g. `case` / `box` / `dozen`;
- `units_per_purchase_unit` — e.g. `24`;
- `base_unit_label` — e.g. `packet`;
- `quantity_base_units` — calculated as `quantity_purchased × units_per_purchase_unit`, e.g. `2 cases × 24 packets = 48 packets`.

The conversion factor is proposed from a product default or learned supplier/product mapping, but must be visible and confirmed by the merchant when uncertain. A missing factor blocks invoice confirmation for that line; the system must never guess that `2 cases` means `2 packets`.

**Purchase-cost / tax convention for the prototype:**
- Store invoice `line_net_amount`, extracted tax rate/amount and `line_total_payable` separately.
- For operational stock valuation in this prototype, `inventory_unit_cost` is `line_total_payable ÷ confirmed quantity_base_units` (tax-inclusive payable cost per base unit).
- Invoice-level subtotal, tax total, charges/discounts and grand total are preserved as extracted / reviewed invoice data. A mismatch is flagged; it is not silently corrected.
- This is an operational prototype convention, not GST accounting, input-tax-credit advice, tax filing or a statement of the merchant's legal tax treatment.

**OCR safety rules:**
- Missing or unclear unit, conversion, quantity, rate, tax or expiry returns `null` / `needs_review`.
- Never invent a batch number or expiry date.
- Preserve raw extraction and source file reference in private storage / database.
- Use line-level confidence and warnings.
- Fuzzy matching proposes candidates only; it never silently merges products.
- Reconcile line totals with invoice totals using a documented rounding tolerance; out-of-tolerance totals require human review.
- Merchant confirmation is mandatory before stock changes.

**MVP acceptance criteria:**
- Collect a permissioned test set of 10 varied real invoices by 12 December where feasible; redact personal identifiers before using examples in presentations. Record the actual number and quality of invoices obtained.
- Support a constrained first set: single-page photo/PDF invoices; multi-page and complex handwritten invoices are later work.
- Review table visibly shows purchase quantity, purchase unit, conversion factor, calculated base quantity, base unit, cost and tax/total fields.
- A first invoice can create new catalogue products and stock without prior product setup.
- Confirmed invoice updates stock once; retrying upload or confirmation does not duplicate it.

### D. Sanchal Saathi — read-only vernacular Copilot

**Purpose:** Demonstrate that a shopkeeper can ask simple questions in familiar language and get answers grounded in live store data.

**Finale MVP scope:** Text-first, read-only Copilot with 2–3 supported questions, for example:
- “Aaj kitni sale hui?” — reads Quick Sale + completed online orders for the current local date.
- “Kontya items cha stock kami aahe?” — lists products below their configured reorder threshold.
- “Kaunse items expiry ke paas hain?” — lists batches within the configured expiry window.

Marathi / Hindi / English and code-mixed wording are supported only for the tested intents. Voice input is a stretch goal; typed input remains available.

**Vernacular matching requirements:**
- Store canonical product/customer names separately from aliases.
- Use transliteration-aware normalisation and candidate ranking for Devanagari, Latin transliteration and code-mixed text.
- Test examples such as `Ramesh` / `रमेश`, Marathi inflections and common product abbreviations using real consented phrases.
- If more than one candidate is plausible, ask the merchant to select; never choose a customer or product silently.

**Explicitly out of MVP:** Copilot stock writes, Khata writes, price changes, order mutations, direct SQL generation and autonomous actions. The model only selects from allowlisted read tools. It must not receive raw unrestricted database credentials.

**Acceptance criteria:**
- At least 2–3 read-only intents return results from live data, not canned demo text.
- Each result includes a date window or data timestamp.
- Ambiguous entity matches are surfaced to the user.
- Unknown requests return a clear unsupported response rather than fabricated data.

### E. Store Health Score — two measurable components

**Purpose:** Explain two operational signals without pretending to predict profit or overall business quality.

**Finale demo score:** Use only:
1. **Stock readiness** — share of configured priority products whose derived available quantity is at or above their reorder threshold.
2. **Expiry exposure** — share/value of tracked stock in batches approaching expiry within a configurable window.

Use a simple 50/50 score only when both components have enough data; otherwise show the available component and clearly state that the overall score is provisional / incomplete. A product is a priority product when it has a merchant-configured `reorder_level`; invoice review prompts for this value but does not invent one. For the repeatable demo, seed a clearly labelled demo store with at least three products with explicitly labelled demo reorder levels and known expiry dates so both components render. Never pass synthetic demo values off as live retailer data. Display reasons, source rows, time window and last updated timestamp.

Do not include purchase hygiene, order response time or Khata hygiene in the event score. Do not describe the score as creditworthiness, solvency, profitability or a business certification.

### F. Direct local storefront — mobile web link / QR

**Purpose:** Provide a simple shop catalogue reached by QR or shareable URL, without customer app installation.

**Finale stretch scope:**
- Public shop name and opening/contact/pickup information.
- Public product name, selling price and availability only.
- Catalogue-only public view for the event. Order requests, checkout and order status remain later.

Do not expose batch-level purchase costs, supplier information, expiry details, customer records or exact private stock ledgers. Do not require PWA installability, offline support or a service worker for the challenge. A responsive mobile web page reached through a QR/link is sufficient.

### G. Orders and product-level reservations — later than Quick Sale

**Rules if the storefront order flow is implemented:**
- Public submission creates `PENDING`; it does not reserve stock.
- Merchant acceptance checks availability and creates a **product-level** reservation under a database lock.
- Reservations are not pinned to a batch. On completion, the system allocates physical stock from batches using FEFO and writes the corresponding stock-ledger entries.
- A cancellation releases the product-level reservation.
- All order transitions are timestamped and attributable to a user/system actor.
- For `payment_mode = KHATA`, `customer_id` is mandatory and must belong to the same store. A free-text customer name/phone is not enough to authorise Khata credit.

If product-level reservations are too much for the remaining time, do not ship storefront checkout. Keep the customer-facing QR as a catalogue-only view and focus on Quick Sale.

### H. Minimal Khata — finale-only, all-or-nothing

Khata is excluded from Round 1. Do not ship a one-sided credit ledger. The finale may include a deliberately small but complete repayment loop only after the inventory workflows are stable:
- Store-scoped customer record.
- `CREDIT_GIVEN`: records additional amount owed by the customer.
- `PAYMENT_RECEIVED`: records a repayment and reduces the outstanding balance.
- All amounts are positive; the event type defines direction. Derived balance = `SUM(CREDIT_GIVEN.amount) - SUM(PAYMENT_RECEIVED.amount)`.
- Record a repayment against the selected customer; for the MVP, reject a payment larger than the current outstanding balance rather than silently creating customer credit.
- No edit/delete of historical entries, adjustment UI, reversal UI, reminders or accounting claims. Corrections require a documented compensating event and are outside this first Khata slice.

Khata remains private merchant-customer data. No public storefront or unauthenticated endpoint can retrieve a customer's balance. A `KHATA` Quick Sale or order must have a valid same-store `customer_id` and create exactly one `CREDIT_GIVEN` entry in the same transaction. If the repayment screen and both transaction paths are not implemented and tested, disable `KHATA` as a payment mode everywhere; do not expose a credit-only feature.

### I. Notifications / WhatsApp — later

- In-app alerts first.
- WhatsApp only after opt-in, template and current policy checks.
- Do not make WhatsApp the source of truth for inventory, orders, payment or Khata.

# 5. MVP definition and release boundaries

## 5.1 Round 1 proof — 8 to 20 December 2026

The Round 1 judging rubric and exact submission format have not been provided in this blueprint. Check the official challenge instructions before assuming a full production app is required. The working plan is a compact proof plus discovery evidence.

**P0 Round 1 deliverables:**
1. One merchant account and one store, with store membership / isolation working.
2. Product catalogue, canonical base units, default batch per product and append-only stock ledger.
3. Invoice upload → asynchronous OCR job → review table → pack conversion confirmation → purchase confirmation.
4. First-invoice onboarding path that creates unmatched products as part of confirmation.
5. At least 5 shopkeeper discovery conversations, ideally 8, documented with consent and specific workflow evidence; do not fabricate interviews.
6. A small invoice evaluation set, target 10 real permissioned invoices; report exact coverage and extraction errors.
7. Pitch/demo material that labels each feature LIVE, PROTOTYPE or ROADMAP.

**Round 1 stretch only if the above is stable or the official rubric requires it:** one-SKU Quick Sale with atomic FEFO deduction. Do not let it delay the first-invoice OCR/review/confirmation loop.

**Do not build for Round 1:** storefront checkout, full PWA, Khata, Copilot writes, advanced Health Score, distributor integration, festival intelligence or multi-store discovery.

## 5.2 Finale live MVP — 9 January 2027

Prioritise in this order:

1. Auth + one-store merchant workspace + RLS-safe data path.
2. Catalogue + canonical units + all-stock-in-batches rule + immutable stock ledger.
3. Reliable Quick Sale and stock adjustment / count reconciliation.
4. Async invoice OCR, first-invoice product creation, unit conversion and human verification.
5. Read-only vernacular Copilot for 2–3 tested queries.
6. Two-component Store Health Score (stock readiness + expiry exposure).
7. Responsive public catalogue via QR/link only. Online checkout and order requests remain later and are not a finale success prerequisite.
8. Minimal Khata only if the core loop is stable: both `CREDIT_GIVEN` and `PAYMENT_RECEIVED`, derived balance, same-store customer checks and atomic posting from KHATA counter sales. Otherwise disable Khata completely.

## 5.3 Explicit cuts for the finale

- No Copilot writes or autonomous inventory/Khata actions.
- No full PWA installability, service worker or offline promise; use responsive mobile web.
- No multi-page OCR until single-page invoices are reliable.
- Round 1 may use one-SKU Quick Sale. A minimal multi-line POS basket is a finale target only if the 21–23 December checkpoint is green; otherwise retain one-SKU transactions.
- No advanced Khata adjustment/reversal/reminder UI. The minimal repayment action (`PAYMENT_RECEIVED`) is mandatory if Khata is enabled; otherwise Khata is disabled.
- No delivery fleet, distributor automation, multi-branch ERP, predictive demand forecasting or festival recommendation engine.
- No microservices. Round 1 uses the bounded OCR processing route. A finale OCR worker may run as a separate process from the same repository on a worker-capable host, sharing the same domain code and database contract.

## 5.4 Critical path priority

**Store/auth/RLS → catalogue + base units + default batches → immutable stock ledger → Quick Sale → asynchronous invoice OCR + conversion + review → testing/evidence → read-only Copilot → Health Score → QR catalogue → optional complete Khata (credit + repayment) only if all core workflows are stable.**

Why this order: stock truth is the dependency for every dashboard, alert, AI answer and storefront availability claim. A simple counter sale corrects the core product gap. The OCR journey creates initial catalogue data. Advanced AI and customer-facing order features must not displace these operational foundations.

# 6. End-to-end demonstration story

## 6.1 Demo narrative

Start with a newly created kirana store whose catalogue is empty. The shopkeeper scans the first wholesale invoice. Sanchal extracts proposed product lines, highlights a case/packet conversion, and asks the shopkeeper to verify it. The merchant approves new products and the converted base quantities. The system creates received batches and stock-ledger entries. Later, a walk-in customer buys one item at the counter; the cashier records it through Quick Sale and stock decreases from the correct batch. The dashboard reflects both the purchase and the counter sale. Saathi can then answer a small number of live read-only questions, such as today's recorded sales or low-stock items.

The story deliberately demonstrates both sides of stock movement: **stock arriving through a supplier invoice and stock leaving through a walk-in sale**. A storefront QR/catalogue is an optional supporting screen, not the source of stock truth.

## 6.2 Demo sequence

| Step | Actor | Action | Visible proof |
|---|---|---|---|
| 1 | Merchant | Sign in and open a new store | One store, empty catalogue and clear first-invoice onboarding |
| 2 | Merchant | Upload supplier invoice | Private upload reference; API returns processing state |
| 3 | Worker / Sanchal | Extract invoice asynchronously | `PROCESSING` status followed by review-ready state |
| 4 | Merchant | Review one case conversion, e.g. `2 CS × 24 = 48 packets` | Conversion factor and base quantity are visible/editable |
| 5 | Merchant | Confirm invoice and create new products | Purchase, batches and ledger appear exactly once |
| 6 | Cashier | Record a walk-in sale using Quick Sale | Sale record + negative stock ledger movement + reduced availability |
| 7 | Merchant | Inspect dashboard | Today's recorded sales includes the counter sale; stock is current |
| 8 | Merchant | Ask one tested Marathi/Hindi/English read-only question | Answer comes from a live query and displays date/window |
| 9 | Optional customer | Scan QR and browse public catalogue | Only public name, price and availability are visible |

## 6.3 Demo reliability rules

- Use one prepared store and a known resettable seed state.
- Prepare at least two permissioned invoices: one clean and one deliberately ambiguous. Redact private supplier/contact details in any screenshot used publicly.
- Have at least one invoice line with a case/box conversion and a known factor.
- Show one Quick Sale after the invoice has populated stock.
- Keep a fallback recording for network / provider failure, and label it as a recording rather than a live system.
- Do not show fake payment success based on opening a UPI app.
- Do not claim a voice or language is supported until tested with actual phrases.
- Do not claim complete shop turnover; say “sales recorded in Sanchal” because unrecorded counter activity remains outside the system.

# 7. Recommended technology stack

## 7.1 Stack decision

**Recommended MVP stack: one TypeScript repository using Next.js App Router, Tailwind CSS, Supabase (PostgreSQL + Auth + private Storage), server-side route handlers / server actions, and a persisted OCR job contract. For Round 1, a bounded processing route executes one single-page extraction inline; for the finale/pilot, move processing to a same-repository Node worker on a worker-capable host if route timeouts or reliability require it.**

This is a deliberate modular-monolith choice. It avoids deploying and debugging a separate frontend, Express API, authentication service, database and file server before the team has proven the core user journey.

| Layer | Choice | Why this choice | Why not the common alternative for the MVP |
|---|---|---|---|
| Language | TypeScript | Shared types across UI, API contracts and validation reduce avoidable integration errors | Plain JavaScript makes larger AI-generated changes harder to review safely |
| Web framework | Next.js App Router | One framework for public storefront, merchant workspace, server rendering and route handlers | Separate React + Express creates two deployments and more API/auth plumbing |
| UI styling | Tailwind CSS + accessible component primitives | Fast iteration and consistent responsive UI; useful for design-system consistency | Large custom CSS from day one slows iteration; a heavy UI theme can look generic |
| Backend shape | Modular monolith inside Next.js | One deployable application with clear domain boundaries; suitable for a small hackathon team | Microservices add networking, deployment and observability overhead without demonstrated scale needs |
| Database | Supabase PostgreSQL | Relational integrity suits stock, orders and ledgers; managed Postgres reduces operations work | Firestore/document DB makes relational ledger constraints and multi-record transactions less natural |
| Auth | Supabase Auth with `@supabase/ssr` | Managed sessions and integration with Next.js reduce custom password/token code | Hand-rolled OTP/JWT creates security and delivery work unrelated to the product's differentiator |
| File storage | Supabase private Storage bucket | Keeps invoice images outside public web paths and supports access policies | Local disk storage is fragile across deploys and unsuitable for private multi-user files |
| Database access | Supabase client + SQL migrations + generated TypeScript types | Keeps RLS and database policies close to the data; avoids adding an ORM layer to the first build | Multiple data-access abstractions can confuse a new team; introduce an ORM only if it clearly improves maintainability |
| Validation | Zod (or equivalent schema validator) | Runtime validation for forms, API requests and model output | TypeScript types disappear at runtime and cannot validate external input alone |
| AI integration | Provider adapter around one multimodal model API | Makes it possible to swap model vendors and test cost/quality without rewriting domain logic | Scattering provider SDK calls across components causes lock-in and difficult testing |
| Voice | Browser speech capabilities where supported; optional server STT adapter | Fast prototype path; graceful fallback to text input | Do not block core usage on speech support, browser or language limitations |
| Customer web | Responsive mobile catalogue + QR/link; no service worker required | Customers can view the shop catalogue without installing an app; avoids PWA edge cases during the sprint | Checkout, online orders, native apps and PWA offline/installability do not validate the core inventory workflow |
| Payments | UPI intent / QR initiation; cash / approved Khata option | Lets the shop initiate a UPI payment without building a payment gateway first | A full payment gateway adds onboarding, reconciliation and compliance complexity |
| Hosting | Managed Next.js-capable host + Supabase | Fewer infrastructure tasks for a small team | Self-managed servers / Kubernetes are unnecessary for the first prototype |
| Testing | Vitest or Jest for units, Playwright for user journeys | Test business rules and full critical workflows | Manual demo-only testing is too fragile for stock and ledger changes |

### Runtime and version policy checked 8 December 2026

- **Node.js 26.x is listed as LTS** by the official Node.js release page. Node 24.x is also listed as LTS. Use Node 26 only after the chosen Next.js/Supabase packages have passed a clean install and build; otherwise use Node 24 LTS, which is also supported. Pin the exact patch in `.nvmrc` and re-check before deployment. Do not use Node 27 alpha.
- **PostgreSQL 19.0 was released on 19 November 2026** and the upstream versioning page lists 19 and 18 as supported. This corrects the older wording that called 19 merely “announced”. However, upstream release status does not prove that a particular managed Supabase project offers version 19. Use the exact version shown by the selected provider; prefer the provider default unless there is a tested reason to change it. Do not perform a major database upgrade during the event sprint.
- Use a stable Next.js release and commit the lockfile. Avoid canary builds and unreviewed framework upgrades during the event sprint.
- Pin exact package versions only after a clean local install and a successful production build.

## 7.2 Architecture choice: modular monolith, not microservices

A modular monolith means one primary application codebase and database, with domain modules that have explicit ownership and contracts. The OCR job schema and API contract are stable across two execution modes: (1) Round 1 uses a bounded processing route explicitly invoked after the upload endpoint creates the job; the job status is persisted and the UI polls it while that processing request runs; (2) the finale/pilot can run `scripts/ocr-worker.ts` as a separate Node process on a worker-capable host. The worker is not a microservice and reuses the same purchase/invoice domain logic. Never rely on a detached promise or an untracked background task inside a serverless request.

**Why it fits now:**
- The team needs a functioning end-to-end prototype quickly.
- Most core actions require atomic database operations across a small number of tables.
- Debugging a single app is easier than tracing network calls across multiple services.
- Domain boundaries can later be extracted if real traffic, separate teams or integration needs justify it.

**When to split services later:**
- OCR request latency/timeouts or retry needs exceed the bounded processing route; move the existing job contract to a separate Node worker on a worker-capable host or managed queue.
- Notifications need scheduled retries and a separate delivery pipeline.
- Analytics workloads affect the transactional database.
- Multiple engineering teams need separate ownership and release cycles.

## 7.3 Why not build native mobile apps first?

The primary merchant workflow can be tested on a mobile-responsive web app, while customers can open a store link or QR without installing an app. For this challenge, do not implement PWA installability, a service worker or offline caching: they do not validate the critical inventory loop and add test surface. Reconsider PWA/native capabilities only after real usage demonstrates a browser, offline or device-integration need.

---

# 8. High-level system architecture

```mermaid
flowchart TD
    M[Merchant phone / desktop] --> MW[Next.js Merchant Workspace]
    C[Customer phone via QR / link] --> SF[Responsive Public Store Page]
    MW --> API[Next.js Route Handlers / Server Actions]
    SF --> API
    API --> AUTH[Supabase Auth session]
    API --> USERDB[User-scoped Supabase client + RLS]
    USERDB --> RPC[Guarded transactional RPCs]
    RPC --> DB[(Supabase PostgreSQL)]
    API --> FILES[Private invoice storage]
    API --> Q[OCR job queue table]
    Q --> PROC[Round 1: bounded processing route]
    PROC --> AI[Multimodal OCR provider]
    PROC --> DB
    Q -. Finale/pilot: separate runtime .-> WORKER[Same-repo Node OCR worker]
    WORKER --> AI
    RPC --> INV[Products, batches, stock ledger]
    RPC --> POS[Quick Sale]
    RPC --> ORD[Optional orders + product reservations]
    RPC --> KH[Minimal Khata]
    API --> COP[Read-only Copilot orchestrator]
    COP --> READTOOLS[Allowlisted read-only queries]
    READTOOLS --> DB
    API --> HEALTH[Two-component Health Score]
```

## 8.1 Request path and privilege model

1. Browser sends a request to a Next.js page, server action or route handler.
2. Server validates the Supabase Auth session and resolves the caller's profile, store membership and role.
3. Merchant reads use a **user-scoped Supabase client** carrying the merchant's access token and publishable key. RLS applies to the same request path used by the application.
4. Sensitive multi-table writes call narrowly scoped PostgreSQL RPCs. Any `SECURITY DEFINER` function re-checks `auth.uid()`, active store membership and role internally; it does not trust a caller-supplied profile or store membership claim.
5. A privileged Supabase secret key is not used for routine merchant CRUD or the Round 1 user-triggered processing route. A secret key may be isolated to a trusted finale OCR worker or admin operation only when needed, with a dedicated server-side worker identity, job-claim authorisation and no browser exposure.
6. Public storefront reads use a sanitised view/RPC that exposes only public store identity, product name, selling price and availability. They never query raw `inventory_batches` or expose purchase cost, batch details, supplier data or customer information.
7. Public order creation (if shipped) is handled server-side, rate-limited, validates current price and stock, and writes through a narrow public order RPC / domain function.
8. Important mutations write ledger and audit events in the same transaction.

## 8.2 Domain boundaries

- `auth`: session, user profile, store membership and role resolution.
- `stores`: store profile, hours, settings and public slug.
- `catalog`: product catalogue, canonical units and multilingual aliases.
- `inventory`: batches, derived availability, Quick Sale, stock count and stock ledger.
- `purchases`: invoice uploads, OCR jobs, line verification, unit conversion and purchase confirmation.
- `orders`: order states, product-level reservations and FEFO allocation on completion.
- `payments`: UPI initiation and independently verified / merchant-marked payment states.
- `khata`: minimal customer credit entry and derived balance.
- `copilot`: read-only intent parsing and allowlisted query tools.
- `health`: two-component score calculation and explanation.

A domain service must not write directly to another domain's tables from arbitrary UI code. Use a documented use-case function or database RPC that enforces the owning domain's invariants.

# 9. Data model and database design

## 9.1 Database principles

- Use UUID primary keys and `numeric/decimal` for money and fractional quantities.
- Every tenant-owned business record must be store-scoped directly or through a protected parent relationship.
- Store timestamps in UTC; render in `Asia/Kolkata` for the initial market.
- Use `INR` explicitly for the prototype.
- Use `CHECK`, `NOT NULL`, unique constraints, composite foreign keys and indexes for critical invariants.
- Stock ledger and Khata events are append-only. Corrections are new compensating events; do not edit historical movement rows.
- `inventory_batches.quantity_on_hand` is a cached projection maintained atomically with the ledger. Reconciliation must verify it equals the sum of ledger deltas for that batch.
- `quantity_available` is **derived**, not stored: total eligible batch on-hand minus active product-level reservations.
- All stock movement rows must have a non-null `batch_id`.
- Merchant transactional operations use the signed-in user's RLS-aware client and narrowly scoped RPCs. Do not write application tests that pass only because a secret key bypasses RLS.

## 9.2 Recommended tables

### Identity and tenancy

**`profiles`**
- `id` UUID primary key, equals Supabase Auth user ID.
- `display_name`, optional verified `phone`, `preferred_language` (`mr`, `hi`, `en`), timestamps.

**`stores`**
- `id`, unique `slug`, `name`, `owner_profile_id`, `phone`, `address_text`, optional `upi_vpa`, `currency` default `INR`, `timezone` default `Asia/Kolkata`, `is_open`, `is_public`, timestamps.

**`store_members`**
- `id`, `store_id`, `profile_id`, `role` (`OWNER`, `MANAGER`, `STAFF`), `status` (`INVITED`, `ACTIVE`, `REVOKED`); unique (`store_id`, `profile_id`).

### Catalogue and multilingual matching

**`categories`**
- `id`, `store_id`, `name`, `sort_order`, `is_active`.

**`products`**
- `id`, `store_id`, `name`, `normalized_name`, optional `brand`, optional `category_id`, optional `barcode`.
- `base_unit_label` — canonical sellable/counting unit, e.g. `packet`, `piece`, `gram`, `ml`.
- Optional `default_purchase_unit_label` and `default_units_per_purchase_unit` for a common pack conversion; line-level conversion can override it.
- `selling_price`, optional `mrp`, optional `reorder_level`, `is_active`, timestamps.
- The UI displays and sells quantities in the product's base unit. All stock ledger quantities use that same unit.

**`product_aliases`**
- `id`, `store_id`, `product_id`, `alias_text`, `normalised_alias`, `language` (`mr`, `hi`, `en`, `mixed`), optional `source` (`MERCHANT`, `OBSERVED`, `AI_SUGGESTED`).
- Unique per product/normalised alias. AI-suggested aliases require review before becoming trusted matches.

### Inventory batches and stock ledger

**`inventory_batches`**
- `id`, `store_id`, `product_id`, `batch_kind` (`DEFAULT_MANUAL`, `PURCHASE`), `is_default_batch`.
- Optional `batch_code`, `manufactured_at`, `expiry_date`, `source_purchase_id`. `DEFAULT_MANUAL` batches may carry an expiry date when the merchant knows it.
- `quantity_received_base_units` and `quantity_on_hand` (cached projection; not directly editable by the UI).
- `purchase_cost_per_base_unit` nullable, `mrp` nullable, `received_at`, `status` (`ACTIVE`, `DEPLETED`, `EXPIRED`, `RECALLED`).
- Each product is created with one zero-quantity `DEFAULT_MANUAL` batch. Opening or unattributed hand-entered stock is posted to this batch. Every later supplier receipt creates a new `PURCHASE` batch, even when lot/expiry data is absent.

**`stock_ledger` — append-only source of truth**
- `id`, `store_id`, `product_id`, **`batch_id NOT NULL`**.
- `movement_type` (`OPENING`, `PURCHASE`, `COUNTER_SALE`, `ONLINE_SALE`, `RETURN`, `ADJUSTMENT`, `DAMAGED`, `EXPIRED`).
- `quantity_delta_base_units` signed numeric; positive adds physical stock, negative removes physical stock.
- Optional `unit_cost`, `reference_type`, `reference_id`, `reason`, `actor_profile_id`, `idempotency_key`, `created_at`.
- The database transaction inserts the ledger row and updates the corresponding batch's cached `quantity_on_hand` together. No other code path may update the projection.

**`inventory_reservations` — product-level only, for optional online orders**
- `id`, `store_id`, `product_id`, `order_item_id`, `quantity_base_units`, `status` (`ACTIVE`, `CONSUMED`, `RELEASED`, `EXPIRED`), `expires_at`, timestamps.
- Reserve against a product total, not a physical batch. On order completion, allocate the actual physical quantity from batches FEFO and write per-batch sale movements. This avoids pinning an order to a batch too early.

**Derived availability rule:**

`product_available_base_units = SUM(active eligible inventory_batches.quantity_on_hand) - SUM(active inventory_reservations.quantity_base_units)`.

This value is computed in a view/query or a carefully tested database function. It is never a stored `quantity_available` column. Product-level reservations are locked/checked atomically to avoid two orders reserving the same stock.

**Batch allocation rule (FEFO):**
1. Exclude recalled, expired or otherwise unsellable batches.
2. Consume all batches with known, valid expiry dates in ascending expiry order (including `DEFAULT_MANUAL` when its opening-stock expiry is known).
3. For no-expiry stock, consume `DEFAULT_MANUAL` first because hand-entered opening stock is presumed oldest; then consume other no-expiry purchase batches by ascending `received_at`.
4. Lock the selected product and batch rows during the transaction; fail cleanly if stock is insufficient.

### Counter sales and stock counts

**`counter_sales`**
- `id`, `store_id`, `sale_number`, `status` (`COMPLETED`, `VOIDED`), `subtotal`, `discount_total`, `grand_total`, `payment_mode` (`CASH`, `UPI`, `KHATA`), `payment_status`, optional `customer_id`, `actor_profile_id`, `idempotency_key`, `created_at`.
- Round 1 may use one SKU per sale. The finale target is a minimal multi-line cart using `counter_sale_items` if the 21–23 December checkpoint is green.
- If `payment_mode = KHATA`, `customer_id` is mandatory and must belong to the same store. The transaction also inserts one `CREDIT_GIVEN` Khata event atomically. If complete Khata repayment support is not enabled, reject `KHATA` as a payment mode.

**`counter_sale_items`**
- `id`, `counter_sale_id`, `product_id`, `product_name_snapshot`, `quantity_base_units`, `unit_price_snapshot`, `line_total`.
- Physical batch allocation is represented by the stock-ledger rows referencing the sale/item; do not store one arbitrary batch on the sale item if a sale spans multiple batches.

**`stock_counts` / `stock_count_lines`** (pilot requirement, lower priority for event)
- Store a counted stock snapshot per product and the resulting variance.
- Merchant reviews the variance; confirmation creates an `ADJUSTMENT` event against the default/unattributed batch or a selected batch. Never silently overwrite current stock.

### Purchases and asynchronous OCR

**`suppliers`**
- `id`, `store_id`, `name`, optional `phone`, `notes`.

**`purchase_invoices`**
- `id`, `store_id`, optional `supplier_id`, `invoice_number`, `invoice_date`, private `storage_path`, `raw_extraction` jsonb.
- `status` (`UPLOADED`, `PROCESSING`, `NEEDS_REVIEW`, `CONFIRMED`, `FAILED`, `REJECTED`), `created_by`, optional `confirmed_by`, timestamps.

**`ocr_jobs`**
- `id`, `store_id`, `invoice_id`, `status` (`QUEUED`, `PROCESSING`, `COMPLETED`, `FAILED`), `attempt_count`, `max_attempts`, `run_after`, `locked_until`, `worker_id` or `processor_request_id`, `last_error_code`, timestamps.
- Round 1: the upload/extract API persists the job and returns `202`; the client then invokes the job's bounded processing endpoint while separately polling the status endpoint. The processing endpoint claims the row under a lock, updates status before calling the OCR provider, enforces the host's configured maximum duration, stores redacted failure codes and returns. Do not launch detached promises.
- Finale/pilot: if provider latency, host limits or retries make inline processing unreliable, run the same job-claim logic from `scripts/ocr-worker.ts` on a dedicated worker-capable host. The UI and job-state contract do not change.

**`purchase_invoice_lines`**
- `id`, `invoice_id`, `line_number`, `raw_description`, optional `matched_product_id`, optional `proposed_product_name`.
- `quantity_purchased`, `purchase_unit_label`, `units_per_purchase_unit`, `base_unit_label`, `quantity_base_units`.
- `unit_rate_ex_tax` nullable, `tax_rate_percent` nullable, `tax_amount` nullable, `line_net_amount` nullable, `line_total_payable` nullable, `inventory_cost_per_base_unit` nullable.
- Optional `mrp`, `batch_code`, `expiry_date`, `confidence`, `review_status` (`ACCEPTED`, `EDITED`, `REJECTED`, `NEEDS_REVIEW`), `warnings` jsonb.
- The purchase unit and conversion factor are line snapshots so supplier pack sizes can change without rewriting product history.

**`purchases`**
- `id`, `store_id`, optional `supplier_id` / `invoice_id`, `purchase_date`, `subtotal`, `tax_total`, `charges_total`, `discount_total`, `grand_total`, `created_by`, `created_at`.
- `line_total_payable` and invoice totals are compared within a small documented currency-rounding tolerance; otherwise confirmation is blocked for review.

### Orders, customers and payments

**`customers`**
- `id`, `store_id`, `display_name`, optional `phone`, consent metadata, timestamps.
- Unique scoped phone where available and appropriate. Customer data is never public.

**`orders`**
- `id`, `store_id`, store-scoped `order_number`, optional `customer_id`, minimal `customer_name_snapshot` / `customer_phone_snapshot`, `status`, totals, `payment_mode`, `payment_status`, notes and timestamps.
- `customer_id` is **mandatory when `payment_mode = 'KHATA'`**. Enforce this with a database constraint and a composite same-store foreign key, not just a UI check.

**`order_items`**
- `id`, `order_id`, `product_id`, `product_name_snapshot`, `quantity_base_units`, `unit_price_snapshot`, `line_total`.
- Store-level product FK / RPC validation prevents cross-store item references.

**`payment_events`**
- `id`, `store_id`, optional `order_id` / `counter_sale_id`, `provider`, `provider_reference`, `amount`, `currency`, `status` (`CREATED`, `INITIATED`, `VERIFIED`, `MERCHANT_MARKED_RECEIVED`, `FAILED`, `REFUNDED`, `RECONCILIATION_REQUIRED`), `verification_source`, timestamps.
- Opening a UPI app is only `INITIATED`. Manual merchant acknowledgement is `MERCHANT_MARKED_RECEIVED`, not provider-verified payment. Set `VERIFIED` only from a trusted provider status / reconciliation path.

### Minimal Khata

**`khata_entries` — append-only**
- `id`, `store_id`, `customer_id`, `entry_type` (`CREDIT_GIVEN`, `PAYMENT_RECEIVED`), `amount` positive numeric, optional `reference_order_id`, optional `reference_counter_sale_id`, optional `payment_method`, `note`, `actor_profile_id`, `created_at`.
- Derived balance due = `SUM(CREDIT_GIVEN.amount) - SUM(PAYMENT_RECEIVED.amount)` for that customer. Reject `PAYMENT_RECEIVED` greater than the current balance for the MVP; allow neither update nor delete of historical rows.
- Add partial unique indexes so one order or counter sale cannot post duplicate credit entries. A KHATA order or counter sale must reference a valid same-store customer and create exactly one `CREDIT_GIVEN` event in the same transaction. A manual repayment creates one `PAYMENT_RECEIVED` event transactionally after validating the outstanding balance.
- If the full credit + repayment loop is not implemented, disable Khata entirely rather than shipping a credit-only balance.

### Copilot, audit and analytics

**`copilot_query_logs`**
- `id`, `store_id`, `actor_profile_id`, `detected_language`, `intent_name`, safe/redacted input representation, `tool_name`, status, `created_at`.
- Store only the minimum data needed for debugging/evaluation; avoid retaining sensitive conversations unnecessarily.

**`audit_logs`**
- `id`, `store_id`, `actor_profile_id`, `action`, `entity_type`, `entity_id`, redacted before/after state, `request_id`, `created_at`.

**`store_health_snapshots`**
- `id`, `store_id`, `score`, two-component scores, reasons, data window and calculation time.

**`notifications`** (later)
- `id`, `store_id`, recipient, channel, status, provider reference and timestamps.

## 9.3 Critical database invariants

- No stock mutation without a corresponding stock-ledger row referencing a non-null batch.
- No manual UI or API path can directly edit `inventory_batches.quantity_on_hand`.
- The batch on-hand projection equals the sum of its stock-ledger deltas; reconciliation test must prove this.
- `quantity_available` is derived from eligible batch on-hand minus active product-level reservations.
- Every product begins with a zero-quantity `DEFAULT_MANUAL` batch.
- Quick Sale (including every line in a multi-line basket) and invoice confirmation are idempotent and transactional; either all sale lines and stock movements commit, or none do.
- Concurrent Khata repayments lock the customer balance / serialise against the latest ledger total so two requests cannot both pass an outdated balance check.
- No sale or completed order can drive product availability negative.
- Product-level reservations are allocated to physical batches FEFO only on completion.
- Every KHATA order or counter sale must carry a same-store `customer_id` and create one `CREDIT_GIVEN` event atomically. KHATA must remain disabled unless `PAYMENT_RECEIVED` is also available.
- No invoice can be confirmed more than once.
- No public response exposes purchase cost, private batch records, customer data, invoices or Khata balances.
- No member can access another store's data by changing an ID in a URL.
- No payment is marked `VERIFIED` based only on a browser return URL or a user opening a UPI app.
- Every `SECURITY DEFINER` function has a fixed safe `search_path`, fully qualified relation names, explicit execute grants and internal membership/role checks.

# 10. API and action contract

The routes below are a proposed contract. Preserve server-side validation and database invariants even if route names change.

## 10.1 Merchant / store

- `GET /api/me` — profile and permitted stores.
- `GET /api/stores/:storeId` — merchant store view.
- `PATCH /api/stores/:storeId` — owner/manager-controlled settings.

## 10.2 Catalogue, inventory and Quick Sale

- `GET /api/stores/:storeId/products?query=&category=`
- `POST /api/stores/:storeId/products` — creates product and its zero-quantity default batch atomically.
- `PATCH /api/stores/:storeId/products/:productId`
- `POST /api/stores/:storeId/inventory/adjustments` — reason required; posts against a selected/default batch.
- `GET /api/stores/:storeId/inventory/availability?productId=` — derived quantity only.
- `GET /api/stores/:storeId/inventory/ledger?productId=&from=&to=`
- `GET /api/stores/:storeId/inventory/alerts`
- `POST /api/stores/:storeId/counter-sales` — confirm a Quick Sale; Round 1 may use one SKU, while the finale target is a multi-line cart. Uses atomic FEFO deduction and idempotency. KHATA mode requires a same-store customer and atomically posts `CREDIT_GIVEN` only when Khata is enabled.
- `GET /api/stores/:storeId/counter-sales?from=&to=`
- `POST /api/stores/:storeId/stock-counts` — lower-priority pilot reconciliation flow.

## 10.3 Invoices / OCR jobs

- `POST /api/stores/:storeId/invoices` — authorise private upload and create invoice metadata.
- `POST /api/stores/:storeId/invoices/:invoiceId/extract` — persist OCR job and return `202 Accepted` with the job/process URL; do not run extraction to completion inside the upload request. The client then starts the bounded processing request and polls job status independently.
- `GET /api/stores/:storeId/invoices/:invoiceId` — invoice plus current extraction status.
- `GET /api/stores/:storeId/invoices/:invoiceId/status` — poll `QUEUED` / `PROCESSING` / `NEEDS_REVIEW` / `FAILED`.
- `POST /api/stores/:storeId/ocr-jobs/:jobId/process` — Round 1 bounded processing endpoint invoked after job creation; UI polls status concurrently. In finale, this dispatch contract may instead signal the separate Node worker.
- `PATCH /api/stores/:storeId/invoices/:invoiceId/lines` — save merchant review, including purchase unit and conversion factor.
- `POST /api/stores/:storeId/invoices/:invoiceId/confirm` — idempotent product creation + purchase + batch + stock-ledger transaction.
- `POST /api/stores/:storeId/invoices/:invoiceId/reject`

## 10.4 Public store / optional online orders — LATER except catalogue reads

The event MVP may expose a sanitised catalogue read only. Do not build public order creation, order status or checkout for Round 1/finale unless the team explicitly reopens scope after the core inventory loop is stable.

- `GET /api/public/stores/:slug` — sanitised public store details (finale stretch).
- `GET /api/public/stores/:slug/products` — public name, selling price and availability only (finale stretch).
- `POST /api/public/stores/:slug/orders` — **LATER**: server-side validation, IP/device rate limit and safe order RPC.
- `GET /api/public/orders/:publicToken` — **LATER**: unguessable token; minimal status only.
- Merchant accept/reject/complete routes are **LATER** and must not be scaffolded for the current event build.

## 10.5 Minimal Khata (finale-only; all-or-nothing)

- `GET /api/stores/:storeId/customers`
- `POST /api/stores/:storeId/customers`
- `GET /api/stores/:storeId/customers/:customerId/khata` — derived credits-minus-repayments balance and history.
- `POST /api/stores/:storeId/customers/:customerId/khata-entries` — accepts `CREDIT_GIVEN` for a KHATA sale or `PAYMENT_RECEIVED` for repayment; validates same-store customer, amount and outstanding balance. KHATA routes must be disabled until both event types are available.

## 10.6 Read-only Copilot

- `POST /api/stores/:storeId/copilot/query` — parse one allowlisted intent and call a read-only domain query.
- No Copilot write / confirmation endpoints in the event MVP.

## 10.7 Public and privileged data access rules

- Merchant requests use a user-scoped client with the signed-in user's JWT and publishable key.
- Transactional writes use carefully defined RPCs. `SECURITY DEFINER` functions must check `auth.uid()` and current membership/role internally, use `SET search_path = ''`, fully qualify table names, revoke default `PUBLIC`/`anon` execute rights and grant only the roles that need them.
- Public read RPCs return an allowlisted set of non-sensitive fields. Do not return `inventory_batches` rows or raw purchase prices.
- Public order creation is rate-limited at the route and validates item IDs, current prices, store visibility and stock again inside the database transaction.
- Supabase secret keys bypass RLS. Do not use them for ordinary merchant domain-service calls or run RLS tests with them. Keep a separate secret-key client only for trusted worker/admin paths that independently validate the job/operation.

## 10.8 API response conventions

Successful response:

```json
{
  "ok": true,
  "data": {},
  "requestId": "server-generated-id"
}
```

Error response:

```json
{
  "ok": false,
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "The requested quantity is no longer available.",
    "fieldErrors": {}
  },
  "requestId": "server-generated-id"
}
```

Never return raw database errors, secrets, stack traces, provider credentials or private customer fields to the browser.

# 11. AI system design and guardrails

## 11.1 Architecture: model proposes a query, software controls the data

```mermaid
flowchart TD
    INPUT[Merchant text in Marathi / Hindi / English] --> DETECT[Language + intent classification]
    DETECT --> SCHEMA[Validate structured intent]
    SCHEMA --> RESOLVE[Resolve store from authenticated session]
    RESOLVE --> TOOLS[Allowlisted read-only tool registry]
    TOOLS --> POLICY[Permission + input checks]
    POLICY --> READ[Read-only domain query]
    READ --> FORMAT[Format grounded result]
    FORMAT --> RESPONSE[Answer with date window / timestamp]
```

For this event, Copilot is read-only. It cannot mutate stock, orders, payments or Khata. Invoice OCR is a separate pipeline: the OCR worker extracts invoice data into a draft, and a merchant reviews the draft before the normal purchase-confirmation transaction. OCR output is not a Copilot write.

The model never receives a database password, Supabase secret key, arbitrary SQL path or unrestricted table access. The backend resolves the store from the authenticated session, checks the user's membership and calls only typed, allowlisted query functions.

## 11.2 Read-only tool registry for the event MVP

| Tool | Purpose | Required inputs | Data rule |
|---|---|---|---|
| `get_today_recorded_sales` | Sum Quick Sale and completed online sales for the local business date | Authenticated store context, local date window | Label as Sanchal-recorded sales, not total shop turnover |
| `get_low_stock_products` | List products below configured reorder threshold | Authenticated store context | Uses derived available quantity, not a stored quantity field |
| `get_near_expiry_batches` | List eligible batches within expiry window | Authenticated store context, day threshold | Excludes batches with unknown expiry from expiry claims |
| `get_store_health_summary` | Explain the two supported Health Score components | Authenticated store context | Return score reasons and calculation timestamp |

`get_customer_ledger_summary` is disabled for the event unless minimal Khata has been built and role-tested. No draft write, notification send, stock adjustment, price mutation or Khata write tool is included.

## 11.3 Structured intent output

```json
{
  "intent": "get_low_stock_products",
  "language": "mr",
  "arguments": {
    "category_query": null
  },
  "missing_fields": []
}
```

This structure is only a request to run a known read tool. It does not authorise data access by itself. The backend validates the schema, resolves the store from the authenticated session (not from model-supplied IDs), checks permissions and runs the domain query. Unknown intents return an unsupported response.

## 11.4 Vernacular and transliteration matching

- Maintain canonical product names plus reviewed aliases in `product_aliases`.
- Normalise Unicode, whitespace, punctuation and common transliteration variants.
- Keep candidate ranking separate from final selection. Never silently bind an ambiguous query to a customer or product.
- Evaluate Marathi Devanagari, Hindi Devanagari, Latin transliteration and code-mixed text.
- Start with a small consented phrase set collected during shopkeeper conversations; do not claim general Marathi/Hindi understanding from a few prompts.

## 11.5 OCR extraction contract — purchase line conversion fields

Example shape (illustrative only):

```json
{
  "supplier_name": { "value": "Example Wholesale", "confidence": 0.94 },
  "invoice_number": { "value": "INV-1042", "confidence": 0.91 },
  "invoice_date": { "value": "2026-12-07", "confidence": 0.87 },
  "currency": "INR",
  "lines": [
    {
      "raw_description": "Amul Taaza 500 ml",
      "proposed_product_name": "Amul Taaza 500 ml",
      "quantity_purchased": 2,
      "purchase_unit_label": "case",
      "units_per_purchase_unit": 24,
      "base_unit_label": "packet",
      "quantity_base_units": 48,
      "unit_rate_ex_tax": 520,
      "tax_rate_percent": null,
      "tax_amount": null,
      "line_net_amount": null,
      "line_total_payable": null,
      "mrp": 25,
      "batch_code": null,
      "expiry_date": null,
      "confidence": 0.86,
      "warnings": ["conversion_requires_merchant_review", "expiry_not_visible"]
    }
  ],
  "totals": {
    "subtotal": null,
    "tax_total": null,
    "charges_total": null,
    "discount_total": null,
    "grand_total": null
  },
  "needs_review": true
}
```

Important: the model may propose `units_per_purchase_unit`, but a human must confirm it whenever the product/supplier mapping is not already trusted. `quantity_base_units` is recalculated by deterministic backend code after the merchant approves the factor. Model arithmetic is never authoritative.

The extraction adapter validates output against a strict runtime schema. Invalid output is retried within a limit or marked failed / needs review. Do not coerce arbitrary strings into numeric values.

## 11.6 Model selection and evaluation

- Start with one multimodal provider for invoice extraction and one lightweight text model endpoint for intent classification if needed.
- Put calls behind provider adapters; do not scatter vendor SDK calls across UI code.
- Measure exact field accuracy, line-item recall, conversion proposal accuracy, correction rate, unsupported-value hallucinations, latency and cost per successful invoice.
- Test real Marathi/Hindi product terms, mixed English brand names, Roman transliteration and ambiguous customer/product names.
- Keep all arithmetic, conversion, price/tax checks, stock, payment, balance and permission rules in deterministic application/database code.
- Never claim a model is 100% accurate.

## 11.7 AI evaluation dataset

Maintain a private, permissioned dataset with human-verified ground truth:
- Clean printed single-page invoice.
- Low-resolution / angled photo.
- Thermal bill.
- Similar product names with different pack sizes.
- Case/box/dozen conversion examples.
- Missing or obscured expiry date.
- Discount / tax / total mismatch.
- Marathi/Hindi notes mixed with English product names.
- A small query set for `Ramesh` / `रमेश` and other transliteration pairs.

For every example, record whether it is real or synthetic. Synthetic examples test edge handling but do not count as field evidence. Do not train on supplier or customer data without permission and a data-handling review.

# 12. Security, privacy and trust requirements

## 12.1 Authentication, RLS and privileged RPCs

- Use Supabase Auth and verify sessions on the server.
- Merchant reads and actions use a **user-scoped server client** carrying the current user JWT; test this exact path.
- Every merchant request resolves `auth.uid()`, `store_id` membership and role server-side. Do not trust a browser-supplied user ID, role or store ID.
- RLS is enabled on every tenant-owned exposed table. Negative tests must attempt cross-store reads/writes through the same client used by the application.
- For multi-table atomic operations, use narrowly scoped `SECURITY DEFINER` RPCs that themselves check `auth.uid()`, active membership and role. Fix `search_path` to empty, schema-qualify all relations, revoke execute from `PUBLIC` and `anon` by default, and grant only the intended role.
- **Do not use `SUPABASE_SECRET_KEY` for routine merchant domain services.** Supabase secret keys / legacy `service_role` bypass RLS. Reserve them for a trusted worker/admin process only when necessary, with independent authorisation and isolated credentials. RLS tests must not use that path.
- Use least-privilege roles for admin and background work.

## 12.2 File uploads

- Allow only supported file extensions and validate actual content type / magic bytes.
- Enforce file size and page-count limits.
- Generate storage names server-side; never trust the original filename as a path.
- Store invoices in a private bucket.
- Use short-lived signed URLs where needed.
- Limit access to authorised store members.
- Consider malware scanning / image re-encoding as deployment maturity grows.
- Never put private invoice files in a public bucket.

## 12.3 Sensitive information

- Khata balances, customer phone numbers, invoice images and purchase prices are private business data.
- Collect only what is necessary for the workflow.
- Add a clear privacy notice and retention / deletion process before any real pilot.
- Redact phone numbers and secrets from logs.
- Restrict access by role and log sensitive record reads where practical.
- Do not use identifiable customer or retailer data in AI prompts unless necessary and authorised; prefer minimised payloads.

## 12.4 Financial and inventory safeguards

- Use decimal types for money.
- Recompute totals server-side; never trust a client-provided order total.
- Use idempotency keys for invoice confirmations, order completion and payment callbacks.
- Use atomic transactions for inventory and ledger updates.
- Make corrections through reversals / compensating events.
- Separate payment initiated from payment verified.
- Quick Sale records stock and sale details only after explicit cashier confirmation.
- For UPI intent, distinguish `INITIATED` from `MERCHANT_MARKED_RECEIVED` and provider `VERIFIED`; test the real QR / intent with GPay, PhonePe and Paytm before relying on it. For the demo, a displayed shop QR plus a clearly labelled merchant confirmation may be more reliable than deep-link automation.
- For a `KHATA` transaction, require a same-store `customer_id`; no free-text name match can authorise credit.
- Require merchant confirmation before recording cash collected or a Khata credit event.

## 12.5 API security checklist

- Object-level authorisation on every ID-based route.
- Function-level role checks for privileged actions.
- Input validation and output shaping.
- Rate limits for login, OCR, public order submission and Copilot endpoints.
- Request size / time limits.
- CSRF protection appropriate to cookie-authenticated mutations.
- Safe error handling.
- Audit logs for sensitive operations.
- Dependency and secret scanning in CI.

Use the OWASP API Security Top 10 as a review checklist, especially broken object-level authorisation, broken authentication, unrestricted resource consumption and unsafe API consumption.

---

# 13. Payments, UPI and messaging

## 13.1 UPI scope — optional, not a P0 dependency

- Do not make UPI intent integration a Round 1 or core inventory dependency.
- Test the existing merchant QR and any intent deep link on real GPay, PhonePe and Paytm installations; app behaviour can differ.
- For a reliable demo, displaying the merchant's existing QR and recording a clearly labelled `MERCHANT_MARKED_RECEIVED` state may be more dependable than relying on a deep-link callback.
- Do not assume that opening/returning from a UPI app proves payment. Use `INITIATED` / `AWAITING_CONFIRMATION` until independently reconciled.
- Set `VERIFIED` only when a trusted payment provider or reconciliation source verifies the payment.
- Keep cash as the straightforward Quick Sale demo mode; Khata is optional and constrained.

**Pricing statement:** “Zero commission” means Sanchal does not charge a platform transaction commission in the stated plan. It does not mean payment-provider, bank, messaging, hosting or other third-party costs are zero.

## 13.2 WhatsApp scope

WhatsApp is an optional notification channel, not the source of truth for inventory or orders.

Before launch:
- Record user opt-in by message category.
- Use the correct approved templates and current provider pricing.
- Provide opt-out and suppression handling.
- Keep message delivery state separate from order/payment state.
- Avoid unsolicited bulk promotional messages.

For the hackathon MVP, in-app notifications and shareable links are enough. Add Cloud API only after a real merchant workflow requires it.

---

# 14. UI / UX direction

## 14.1 Design intent

The interface should feel like a modern, trustworthy business tool without overwhelming a busy shopkeeper. Use clear hierarchy, large tap targets, concise labels, accessible contrast and responsive layouts. Avoid dense ERP tables as the default mobile experience.

## 14.2 Main navigation

Merchant workspace:
- Home
- Quick Sale (prominent primary action)
- Inventory
- Purchases / Invoices
- Orders (later / optional)
- Khata (later / optional)
- Insights
- Settings

Saathi should be available as a persistent, clearly-labelled assistant entry point, not a separate maze of screens.

Customer catalogue (finale stretch only):
- Shop header
- Search / categories
- Product list

Cart, checkout, online order status and payment/order webhooks are **LATER**. Do not scaffold or present them as part of the event MVP.

## 14.3 Language UX

- Language selector available from first launch.
- Save preferred language per profile; allow a quick switch.
- Avoid hard-coded strings in components; use translation dictionaries.
- Keep product names and brands as entered by the shopkeeper; translate navigation and instruction text, not branded catalogue names.
- Test Marathi/Hindi line wrapping and numeric formats on small screens.
- Text is the required MVP input. Voice is an optional stretch feature and must show an editable transcript before any future action; it is not a dependency for the finale.

## 14.4 Accessibility and poor-network handling

- Keyboard focus states and semantic controls.
- Screen-reader labels for icon buttons.
- Useful empty/loading/error states.
- The event MVP does not promise offline operation or installability.
- Show clear network / processing states; never display an uncommitted write as saved.

---

# 15. Repository scaffold

Recommended single-repository structure:

```text
sanchal/
├── app/
│   ├── (auth)/
│   │   ├── login/
│   │   └── onboarding/
│   ├── (merchant)/
│   │   ├── dashboard/
│   │   ├── inventory/
│   │   ├── quick-sale/
│   │   ├── purchases/
│   │   ├── insights/
│   │   └── settings/
│   ├── store/[slug]/                 # FINALE stretch: public catalogue only
│   ├── api/
│   │   ├── me/route.ts
│   │   ├── stores/[storeId]/...
│   │   ├── public/stores/[slug]/...
│   │   └── health/route.ts
│   ├── layout.tsx
│   └── globals.css
├── components/
│   ├── ui/                           # shared accessible primitives
│   ├── layout/
│   ├── merchant/
│   ├── inventory/
│   ├── invoice-review/
│   ├── copilot/
│   ├── storefront/
│   └── forms/
├── features/
│   ├── auth/
│   ├── stores/
│   ├── catalog/
│   ├── inventory/
│   ├── counter-sales/
│   ├── purchases/
│   ├── payments/
│   ├── copilot/
│   └── health/
├── lib/
│   ├── supabase/
│   │   ├── browser.ts
│   │   ├── server.ts
│   │   └── middleware.ts
│   ├── ai/
│   │   ├── provider.ts
│   │   ├── schemas.ts
│   │   ├── prompts/
│   │   └── adapters/
│   ├── validation/
│   ├── security/
│   ├── observability/
│   └── utils/
├── supabase/
│   ├── migrations/
│   ├── seed.sql
│   └── tests/                        # RLS and DB policy tests
├── public/
│   ├── icons/
│   └── images/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── scripts/
│   ├── seed-demo.ts
│   ├── reset-demo.ts
│   ├── evaluate-invoices.ts
│   └── ocr-worker.ts                 # FINALE/PILOT only, if a separate worker is needed
├── docs/
│   └── demo-assets/                  # screenshots / non-sensitive demo material only
├── .env.example
├── .gitignore
├── .nvmrc
├── AGENTS.md
├── README.md
├── package.json
└── tsconfig.json
```

### Structure rules

- `app/` owns routing and page composition; keep complex business logic out of page components.
- `features/` owns domain use cases, validation and service contracts.
- `lib/` owns infrastructure adapters and shared utilities.
- Do not create a generic `helpers/` folder full of unrelated functions.
- Avoid circular imports between domains.
- UI components call a feature action/API; they do not mutate database tables directly.

---

# 16. Environment and setup scaffold

## 16.1 Local prerequisites

- Git
- Node.js 26 LTS or Node.js 24 LTS, whichever passes the clean dependency/build test; pin the exact patch
- npm (use the package-lock committed to the repository)
- Supabase project or local Supabase CLI environment
- AI provider API key for invoice extraction / Copilot development
- Optional: Playwright browser dependencies

## 16.2 Environment variables

Create `.env.example` with placeholders only. Use Supabase publishable/secret key names; never copy an AI-generated example key into Git:

```dotenv
# App
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Supabase — publishable key is browser-safe when RLS is configured correctly
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=

# Server-only elevated key; bypasses RLS. Do not use in ordinary merchant requests.
# Keep unset unless the isolated OCR worker/admin path genuinely needs it.
SUPABASE_SECRET_KEY=

# AI provider — server only
AI_PROVIDER=
AI_API_KEY=
AI_MODEL_INVOICE=
AI_MODEL_COPILOT=

# Optional notifications
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_VERIFY_TOKEN=

# Optional payments provider, only after integration is implemented
PAYMENT_PROVIDER_KEY=
PAYMENT_PROVIDER_SECRET=
```

Do not add actual credentials to Git, screenshots, prompts, public demos or this blueprint. Check the selected Supabase project's current key format and use the current official naming; never rely on a key name to decide whether it is safe to expose.

## 16.3 Setup checklist

1. Create the Next.js app with TypeScript and App Router.
2. Install and configure Tailwind and shared accessible UI primitives.
3. Create Supabase project and record the actual managed Postgres version exposed by the provider dashboard. Use a stable supported version; do not major-upgrade during the event sprint.
4. Enable email/password or email OTP for the first test cohort. Add phone OTP only after SMS provider and deliverability are confirmed.
5. Install Supabase JS and SSR packages; implement browser and server clients using current official instructions.
6. Add first migration for profiles, stores and membership.
7. Add RLS policies and tests before building store data screens.
8. Add private `invoices` storage bucket with explicit object policies.
9. Add typed validation schemas and error envelope.
10. Create demo seed data and reset script.
11. Deploy a private preview and test on real mobile devices.

## 16.4 Required first scripts

- `dev` — local development server.
- `build` — production build.
- `start` — run production build locally.
- `lint` — static linting.
- `typecheck` — TypeScript type-check.
- `test` — unit and integration tests.
- `test:e2e` — critical browser journeys.
- `db:reset` / `db:seed` — reproducible demo database setup (use only local/test environments).

---

# 17. AI-assisted engineering workflow

## 17.1 Working principle

Use AI as a **pair programmer, reviewer and test assistant**, not as an unquestioned source of architecture or truth. A coding agent can generate code quickly, but the team remains responsible for understanding, running, reviewing and testing it.

## 17.2 Recommended agent roles

| Agent role | Responsibility | Must not do |
|---|---|---|
| Product analyst | Convert user problem and requirements into acceptance criteria | Invent user research or market statistics |
| Architect | Review boundaries, data flow, failure modes and trade-offs | Introduce microservices / extra tools without a measured need |
| UI engineer | Implement responsive screens from documented UX states | Create fake live functionality behind polished UI |
| Backend engineer | Implement domain services, validation and transactions | Bypass business rules or RLS |
| AI integration engineer | Implement provider adapters, structured output and evaluations | Let the model execute arbitrary SQL or unreviewed writes |
| QA engineer | Generate test cases, edge cases and regression checks | Treat generated tests as proof if they are not executed |
| Security reviewer | Review tenant isolation, secrets, uploads, PII and payment flow | Approve a design based only on happy-path tests |

## 17.3 Task cycle for every AI coding session

1. **Context:** This is intentionally one canonical Markdown blueprint, but it is too large to paste into every coding prompt. Give the agent the folder tree, the task-specific section numbers listed below and only relevant source files. Never ask it to reread every section for a small change.
2. **Plan first:** Ask it to explain the proposed change, files touched, data impact and edge cases before coding.
3. **Small patch:** Implement one feature slice at a time; avoid rewriting unrelated files.
4. **Contracts:** Require typed inputs/outputs, validation and documented error states.
5. **Tests:** Ask for unit, integration and/or E2E tests matching acceptance criteria.
6. **Run:** Execute install/build/typecheck/lint/tests locally; do not accept “should work”.
7. **Review:** Ask a second agent or human to look for security flaws, tenant leaks and hidden assumptions.
8. **Commit:** Commit a working state with a focused message; update this blueprint only if a decision changed.

## 17.4 Suggested `AGENTS.md` instructions

Put a short version of the following at repository root:

```text
You are contributing to Sanchal, an AI-assisted retail operating system for Indian neighbourhood shops.
Read only the blueprint sections relevant to the task; preserve the blueprint's current controlling decisions.
Use TypeScript, Next.js App Router and the existing modular-monolith structure.
Do not add dependencies, services or abstractions without explaining the trade-off.
Never put secrets in client code or public environment variables.
Merchant requests must use a user-scoped Supabase client and real RLS; do not use the Supabase secret key for ordinary merchant CRUD.
Every store-owned query must enforce tenant isolation and have an RLS / authorization test using the same user-scoped path as the app.
Every product has a default inventory batch. Every stock movement must reference a non-null batch and create an append-only ledger event in the same transaction.
All quantities use a product's canonical base unit. Invoice pack conversion must be visible and approved before confirmation.
Quick Sale is P0: a confirmed walk-in sale must reduce stock through FEFO batch allocation and update recorded sales.
Invoice OCR uses a persisted async job contract: upload returns 202; Round 1 invokes a bounded processing route and polls job state; finale may move the same processor to a separate Node worker. Never use detached promises or exceed the host maximum duration.
Copilot is read-only for the event MVP; it cannot mutate stock, payments, orders or Khata.
No public query may expose purchase prices, raw inventory batches, invoice content or Khata/customer data.
Never claim payment is complete based only on a UPI app launch or client-side status.
Do not fabricate data, integrations, test results, competitor facts or screenshots.
Before finishing, run relevant tests, typecheck and build; report exactly what ran and what failed.
Prefer the smallest coherent patch and preserve existing working behaviour.
```

## 17.5 Master prompt for an AI coding assistant

Copy this prompt into the coding agent after opening the repository. Then append only the task-relevant blueprint sections from the context map in Section 17.6.

```text
You are the senior full-stack engineer helping build Sanchal.
The canonical product/engineering blueprint is Sanchal_Project_Blueprint.md.
First inspect the repository and summarise its current state. Do not modify files yet.

Current MVP priorities:
1. One-store authentication and user-scoped RLS.
2. Product catalogue, canonical base units, default batch and append-only stock ledger.
3. Quick Sale for walk-in counter sales; one SKU per transaction is enough initially.
4. Asynchronous single-page invoice OCR with human-reviewed case/pack conversion and first-invoice catalogue creation.
5. Read-only vernacular Copilot for 2–3 supported queries.
6. Two-component Health Score. QR catalogue and minimal Khata are optional later slices.

Engineering constraints:
- TypeScript + Next.js App Router; modular monolith.
- Supabase PostgreSQL, Auth and private Storage.
- Merchant domain requests use the authenticated user's scoped client. The Supabase secret key bypasses RLS and is not for routine merchant actions.
- SECURITY DEFINER RPCs must verify auth.uid(), active store membership and role internally; set search_path safely; restrict execute grants.
- Every product has a zero-quantity DEFAULT_MANUAL batch. Every stock-ledger row has a NOT NULL batch_id.
- quantity_available is derived; do not store it.
- Product-level reservations only if online orders are implemented; allocate physical batches FEFO on completion.
- Invoice OCR must persist a job and return 202; Round 1 then invokes a bounded processing route with a separately polled status. Do not assume a long-lived worker exists on a Next.js host; move to a separate Node worker on a worker-capable host for finale/pilot when required.
- Review purchase_unit, units_per_purchase_unit and calculated base quantity before purchase confirmation.
- Store operational stock cost using the documented tax-inclusive invoice payable basis; do not implement GST advice, filing or ITC logic.
- Copilot is read-only for this event. No Copilot writes.
- UPI initiated, merchant-marked received and provider-verified are separate states.

For the task I give you:
1. Restate the exact acceptance criteria.
2. Identify files and database objects that need changes.
3. Explain the approach and risks before editing.
4. Implement the smallest complete vertical slice.
5. Add tests for success, failure, permission denial and edge cases.
6. Run relevant lint, typecheck, tests and build commands.
7. Report changed files, commands run, test results, known limitations and follow-up risks.

Do not invent APIs, environment variables, business rules, test results or provider capabilities. Ask before changing a DECIDED architecture choice. Do not rewrite unrelated modules.
```

## 17.6 Recommended AI build order

**Do not prompt an AI to “build the whole app”.** Use small vertical slices in this order:

1. App shell, responsive merchant layout and design tokens.
2. Supabase Auth session, one store, membership and user-scoped RLS tests.
3. Product catalogue with canonical base units, multilingual aliases and zero-quantity default batch.
4. Stock ledger RPCs, batch projection reconciliation and manual adjustments.
5. Quick Sale: select product(s), set quantities, confirm; begin with one SKU, then add a minimal multi-line basket for the finale only if the 21–23 December checkpoint is green; test FEFO, sale record and idempotency.
6. Invoice upload, persisted OCR job, Round 1 bounded processing route and status polling; move the same processor to a separate Node worker for finale if hosting limits require it.
7. Invoice review table with purchase-unit conversion, new-product creation, cost/tax display and confirm transaction.
8. Integration tests proving invoice receipt increases stock and Quick Sale decreases it.
9. Read-only Copilot for 2–3 tested intents and transliteration-aware matching.
10. Two-component Store Health Score.
11. Responsive public catalogue by QR/link; keep it catalogue-only for the event.
12. Minimal Khata only if time remains and both credit + repayment are implemented; otherwise disable Khata.
13. Multi-line Quick Sale basket for the finale if the 21–23 December checkpoint is green; otherwise retain the one-SKU sale UI.
13. End-to-end rehearsals, demo reset, security and visual polish.

**AI agent context map (send only the relevant sections):**

| Task | Blueprint sections to include |
|---|---|
| Auth / tenancy / RLS | 7, 8, 9.1–9.2 Identity, 10.7, 12.1, 15–16 |
| Inventory / batches / Quick Sale | 4.B, 5, 6, 9.1–9.3 inventory + counter sales, 10.2, 12.4, 19 |
| Invoice OCR / worker | 4.C, 7.2, 8, 9.2 purchases/OCR, 10.3, 12.2, 18 |
| Copilot | 4.D, 8.2, 11, 12, 19 |
| Storefront / orders | 4.F–G, 8.1, 9.2 orders/payments, 10.4, 12, 13 |
| Pitch / business | 1–6, 20–25, 28 |

Keep the single master blueprint as the source of truth. If a future coding agent needs a smaller context file, create a temporary task brief from these sections; do not silently split or fork the canonical product decisions.

---

# 18. Delivery roadmap and milestones

## 18.1 Calendar reality and planning assumptions

From 8 December 2026 to Round 1 on 20 December there are 12 calendar days. From 8 December to the offline finale on 9 January 2027 there are 32 calendar days. This is a narrow product proof, not enough time for a broad production-grade retail OS. Team size and the official Round 1 submission rubric are not yet specified in this blueprint; reallocate tasks once those are known.

### Phase 1 — Round 1 proof (8–20 December 2026)

| Dates | Focus | Exit condition |
|---|---|---|
| Dec 8–9 | Lock rubric; shopkeeper discovery; collect invoice samples | Official deliverable format confirmed; interview script ready; first 5–10 permissioned invoice examples requested/collected |
| Dec 10–11 | Repo, one-store Auth, tenant model and first migration | App runs; one merchant can sign in; one store; RLS tests use user-scoped client |
| Dec 12–14 | Catalogue, base units, default batches and immutable stock ledger | Add product; establish opening stock; verify batch and ledger invariants with tests |
| Dec 15–17 | Async invoice upload/OCR/review/conversion/confirmation | `202 Accepted` job flow; line review shows pack conversion; confirm purchase creates products/batches/ledger once |
| Dec 18–19 | Reliability, evaluation evidence and submission assets | Run clean + ambiguous invoice tests; show first-invoice onboarding; document interviews and limitations; freeze Round 1 demo |
| Dec 20 | Round 1 submission | Submit exactly what the official rubric asks for; don't add untested features on submission day |

**If Round 1 is primarily a deck/video:** prioritise discovery evidence, clear differentiation, real invoice OCR review and a concise recording of the first-invoice journey. Keep code scope to the smallest credible proof. If the rubric requires a deployed workflow, prioritise the P0 feature list in Section 5.1; add Quick Sale only if it is explicitly required or the core invoice path is already stable. Do not assume the format until the official instructions are checked.

**Invoice data collection deadline:** Aim to secure 10 permissioned, varied invoices by 12 December. If 10 cannot be obtained, state the real sample size; do not substitute synthetic invoices and call them field data. Redact supplier/customer identifiers in public demo assets.

### Phase 2 — Finale product hardening (21 December 2026–5 January 2027)

| Dates | Focus | Exit condition |
|---|---|---|
| Dec 21–23 | Fix invoice/ledger/Quick Sale defects; stock count reconciliation | No unexplained stock drift in test flow; count variance posts an adjustment event |
| Dec 24–26 | Read-only Copilot + Marathi/Hindi/English test set | 2–3 live queries; aliases/transliteration test with real consented phrases; no writes |
| Dec 27–29 | Two-component Health Score; optional complete Khata | Seed a labelled demo fixture; add credit + repayment only if core workflows remain stable |
| Dec 30–Jan 1 | Responsive QR catalogue only | Public reads expose only safe fields; checkout/order creation stays later unless scope is formally reopened |
| Jan 2–3 | Security, RLS, integration and E2E pass | Cross-store negative tests; job retry/idempotency tests; no false payment-success claim |
| Jan 4–5 | Demo freeze | One repeatable script and seeded reset state; all live/mocked/roadmap labels accurate |

### Phase 3 — Presentation hardening (6–8 January 2027)

- Freeze features; only fix critical bugs.
- Test on real Android phones and a desktop browser.
- Test UPI QR/intent behaviour on GPay, PhonePe and Paytm. If behaviour differs, use the shop's QR and a clearly labelled merchant-confirmation state; do not imply provider verification.
- Rehearse poor-network fallback and OCR-provider failure.
- Finalise the deck/video and prepare answers on counter-sale accuracy, pack conversion, brand clearance, AI accuracy, RLS, payments and unit economics.

### 9 January 2027 — Offline finale

Demonstrate: first supplier invoice → product/batch creation → verified pack conversion → Quick Sale → accurate recorded stock/sales → read-only vernacular query. QR catalogue is optional. Keep a local/recorded fallback, labelled as such.

## 18.2 Definition of done for a feature

A feature is done only when:
- Acceptance criteria pass on the actual user-scoped / worker path that will run in production.
- Loading, empty, error and permission-denied states exist.
- Server-side validation and role checks exist.
- Database invariants are preserved and ledger projections reconcile.
- Unit / integration / E2E tests relevant to the risk pass.
- Mobile view is usable.
- Logs do not expose secrets, invoices, customer phone numbers or Khata details.
- Documentation and the decision log reflect the final behaviour.

# 19. Testing and quality plan

## 19.1 Testing pyramid

**Unit tests** — deterministic business rules:
- Base-unit conversion and invoice line arithmetic.
- Stock quantity / reorder threshold and FEFO batch selection.
- Counter-sale total and stock-deduction logic.
- Expiry window logic and two-component Health Score.
- Order state / product-level reservation rules if orders are enabled.
- Minimal Khata balance calculation if Khata is enabled.
- Copilot read-only intent schema and tool routing.

**Integration tests** — database invariants:
- Invoice confirmation creates products (when new), purchases, batches and stock ledger atomically.
- Duplicate invoice confirmation and Quick Sale are idempotent.
- Counter Sale deducts stock from the correct batches exactly once.
- Batch cached on-hand projections reconcile to append-only stock ledger totals.
- Product-level reservations and FEFO completion work if online orders are enabled.
- Khata credit and repayment entries and derived balance stay consistent if Khata is enabled; otherwise tests assert KHATA payment mode is rejected.
- User-scoped RLS denies access to another store; SECURITY DEFINER RPCs deny non-members / wrong roles.

**E2E tests** — real user journeys:
- Merchant login → create new store → first invoice → verify product match and pack conversion → confirm → stock updated.
- Cashier opens Quick Sale → selects one product → confirms walk-in sale → batch stock decreases → recorded sales updates.
- Merchant asks Saathi a tested read-only Marathi/Hindi/English query → live database-grounded result appears.
- Public QR catalogue is tested only if included in the finale build; it must not expose private stock/batch/purchase fields.

## 19.2 Minimum edge cases

- Walk-in counter sale reduces stock and updates today's recorded sales.
- Two concurrent Quick Sales cannot oversell the same product.
- Every product has a default batch; every stock-ledger row has a non-null batch ID.
- Batch projection equals the sum of immutable ledger movements.
- Invoice `2 cases × 24 packets` creates 48 base packets only after factor review.
- Unknown pack conversion blocks confirmation rather than defaulting to 1.
- New-store first invoice creates catalogue products and purchase batches atomically.
- OCR route returns `202`; polling observes QUEUED → PROCESSING → NEEDS_REVIEW or FAILED.
- Processing-route retry / duplicate dispatch does not duplicate extraction or stock confirmation; a worker lease prevents concurrent job claims.
- Same name in Latin / Devanagari transliteration is tested; ambiguous matches require selection.
- KHATA counter sale/order without `customer_id` is rejected; cross-store customer ID is rejected. A KHATA sale creates one `CREDIT_GIVEN` entry atomically.
- `PAYMENT_RECEIVED` reduces the derived Khata balance; repayment above outstanding balance is rejected. Duplicate credit posting is prevented by unique references. If repayment is unavailable, KHATA mode is unavailable.
- Public catalogue never exposes purchase price or batch records.
- RLS tests run with a real user-scoped client, not a secret key.
- `SECURITY DEFINER` functions reject non-members and wrong roles.

- Two products with similar names / different pack sizes.
- Invoice line has quantity but no price.
- Invoice image is rotated / blurry / unsupported.
- Same invoice is submitted twice.
- User loses session during confirmation.
- Two customers order the last unit simultaneously (only if the optional storefront order workflow is enabled).
- Merchant changes a product price after customer adds it to cart (only if checkout is enabled).
- Order is cancelled after reservation (only if orders are enabled).
- Staff user attempts to view owner-only information.
- Public customer manipulates the cart total or store ID.
- AI query contains an unknown intent or ambiguous product/customer alias; it must not guess.
- UPI app opens but no payment is received.
- WhatsApp send fails or user has opted out.

## 19.3 Quality metrics

| Area | Metric |
|---|---|
| Invoice OCR | Field exact-match rate, line-item recall, correction rate, high-risk hallucination count |
| Copilot | Intent accuracy, tool-selection accuracy, clarification rate, unsafe-action attempts blocked |
| Core workflow | Invoice-to-stock completion time, Quick Sale completion success rate, stock-ledger reconciliation success |
| Later online orders | Order acceptance/completion success rate (measure only if online ordering is actually shipped) |
| Reliability | Duplicate mutation count, stock-ledger reconciliation failures, API error rate |
| UX | Task completion rate, time to add a purchase, language preference and task success |
| Business | Weekly active merchants, repeat usage, paid conversion, churn, support time per merchant |

Do not optimise only for AI response quality. The most important metric is successful, trusted completion of a real shop task.

---

# 20. Business model and unit economics

## 20.1 Proposed pricing — hypothesis, not validated pricing

| Plan | Indicative price | Proposed inclusions |
|---|---:|---|
| Basic | ₹0 / month | Basic catalogue, QR share link, manual stock and Quick Sale |
| Smart | ₹99 / month | Complete Digital Khata (credit + repayment), Store Health Score; reminders/repeat-order tools are later |
| AI Copilot | ₹149 / month | Limited invoice scans, vernacular Copilot queries, expiry / reorder alerts |
| Business Plus | ₹299 / month | Higher usage limits, staff roles, advanced analytics and future integrations |

**Pricing risks:** “Unlimited OCR” or “unlimited AI” at low monthly prices can create unpredictable costs. Use reasonable quotas, fair-use controls, visible usage and a clear upgrade path. Confirm willingness to pay with real retailers before presenting these as final prices.

## 20.2 Revenue options

1. Merchant SaaS subscription.
2. Optional premium features / higher usage plans.
3. Distributor workflow or software partnerships, where commercially and operationally justified.
4. Clearly labelled brand promotions only if they do not compromise merchant trust or ranking fairness.
5. Future analytics tools for merchant groups, with privacy-safe aggregation and consent.

Do not rely on brand advertising or distributor commissions as the first revenue proof. First prove repeated merchant use and retention.

## 20.3 Unit economics framework

Calculate with observed data:

- `Monthly revenue per merchant (MRPM)` = subscription revenue + other attributable revenue.
- `Variable cost per merchant` = AI inference + storage + messages + payment fees borne by platform + support attributable to merchant.
- `Gross profit per merchant` = MRPM − variable cost per merchant.
- `Gross margin %` = gross profit / MRPM × 100.
- `CAC` = sales + onboarding + marketing cost / new paying merchants acquired.
- `Monthly churn` = paying merchants lost in month / paying merchants at start of month.
- `LTV` = use a conservative gross-profit-based retention model; do not use a precise LTV until cohort retention is observed.
- `Payback period` = CAC / monthly gross profit per merchant.

Every investor / jury-facing scenario should show inputs and label assumptions. Do not present unsupported inference cost, margin or 10,000-store revenue as actual results.

## 20.4 Validation questions

- Which task is painful enough that a shopkeeper will use the product every day?
- Will they pay ₹99, ₹149 or ₹299? What specific value makes the price worthwhile?
- Does OCR save time after correction effort is included?
- Does a store want a customer-facing web catalogue, or do phone/WhatsApp orders already work well enough?
- Does the merchant trust a digital Khata ledger and how would they reconcile it with a notebook?
- What onboarding or support is required for a merchant to become active?

---

# 21. Competitor and alternatives framework

Do not claim that a competitor lacks a feature or charges a specific fee unless the current official plan / terms have been checked on the date of the pitch. Feature sets and pricing can change.

## 21.1 Alternatives and direct competitors to study

- **Vyapar (existing billing / inventory software):** a direct adjacent competitor in the billing / inventory category. Its official product material describes billing, stock/inventory, unit conversion, purchase/sales and business reports. Do not claim that Sanchal is the first Indian small-business app with inventory, billing or unit conversion. The differentiator to test is the specific first-invoice onboarding + read-only vernacular workflows + integrated counter-sale stock loop.
- **Dukaan and other storefront builders:** storefront/catalogue/order setup.
- **Digital Khata products such as Khatabook:** credit-ledger workflows.
- **Zero-commission / local-ordering products:** direct ordering and merchant economics.
- **ONDC seller applications / seller network providers:** participation in a broader digital commerce network.
- **WhatsApp, notebooks, calculator entries and spreadsheets:** the real substitute for many daily tasks.

## 21.2 Differentiation to prove

1. First-invoice onboarding: a new store can create its first catalogue from a supplier invoice, with verified pack conversion.
2. Complete stock movement loop: purchases add stock, Quick Sale captures walk-in sales, adjustments/counts reconcile shrinkage, and ledger projections can be audited.
3. Vernacular read-only Copilot answers operational queries from live data, with transliteration-aware matching.
4. Batch/expiry awareness and an explainable two-component operational score.
5. Responsive local catalogue as a supporting channel, not the product's core identity.

The differentiator must be demonstrated with observed time saved / fewer entry errors / improved visibility. Do not claim basic inventory, billing, stock reports, unit conversion, QR ordering or Khata are unique.



### 21.3 Brand and trademark review — Sanchal

The user has selected **Sanchal** as the working project name. The word is inspired by *sanchalan* — operation, management or the act of running something. The intended brand architecture is:

- **Platform / master brand:** Sanchal
- **AI product:** Sanchal AI
- **Merchant workspace:** Sanchal Business
- **Customer-facing local catalogue (later):** Sanchal Local
- **Read-only vernacular assistant:** Sanchal Saathi
- **Primary brand line:** *Intelligence for Every Local Business.*
- **Supporting campaign line:** *Parampara Dukaan Ki, Technology Kal Ki.*

**Important preliminary collision finding (checked 8 December 2026):** A live Indian business named **Biz Sanchal** publicly describes itself as providing “Automation and AI for small business.” Its own website lists AI helper, customer list, quotes and bills, stock and expenses, and identifies shops and traders among the businesses it serves. Its software-engineering page describes CRM, billing, stock and follow-up tools for shop owners and other small businesses. This is a meaningful adjacent-market naming concern, not proof of trademark infringement or a legal conclusion. Sources: [Biz Sanchal — Careers](https://bizsanchal.com/careers) and [Biz Sanchal — Software Engineer role / product description](https://bizsanchal.com/careers-software-engineer), checked 8 December 2026.

A third-party trademark index also surfaced exact **SANCHAL** records in multiple classes, including Class 9, but that result has not been independently verified against the official register and must be treated only as a search lead, not as a legal finding. The official IP India portal provides trademark public-search access; use it to verify exact, contains and phonetic matches and inspect proprietor, status and goods/services descriptions. Sources: [IP India — Search Existing Trademarks](https://ipindia.gov.in/trade-marks-before-you-apply-search-existing-trademarks) and [IP India — E-Services / Public Search](https://www.ipindia.gov.in/pages/e-services). A preliminary web check is not trademark clearance.

**Decision:** Keep **Sanchal** as the user's selected internal working name for this build, but mark brand status **PROVISIONAL / HIGH REVIEW PRIORITY**. Do not buy long-term domains, commission a full identity system, announce a commercial launch, incorporate under the name, or file based only on this blueprint. Before public use:

1. Run exact, contains and phonetic searches for `SANCHAL`, `BIZ SANCHAL`, `SANCHAL AI`, `SANCHAL BUSINESS`, `SANCHAL LOCAL` and relevant spelling / transliteration variants in the official IP India search portal.
2. Have a trademark professional assess relevant Nice classes for downloadable software / SaaS and business / retail services (commonly consider Classes 9, 35 and 42, but confirm the correct classes against the actual goods and services).
3. Check company names, domains, app stores, social handles and common-law use; specifically assess whether **Biz Sanchal** creates a practical likelihood of confusion for the intended audience.
4. If the professional view is adverse or the overlap cannot be resolved, select a more distinctive coined name before external launch. Keep the architecture and codebase brand-neutral enough that a later rename is inexpensive.

**Current status:** Sanchal is the user-selected working project name; an adjacent **Biz Sanchal** business has been found; official trademark search and legal clearance are **not completed**. Do not say “Sanchal is available” or “trademark-cleared.”
## 21.4 Competitor research table to complete before pitch

| Competitor / alternative | Verified features | Current price / fees | Merchant onboarding friction | Relevant gap | Evidence URL + checked date |
|---|---|---|---|---|---|
| Dukaan | To research | To verify | To research | To research | Add official source |
| Vyapar | Official material lists billing, inventory, unit conversions and business reports; verify current product/plan details | To verify on pitch date | To research | Adjacent feature overlap; differentiation must be proved beyond basic inventory/billing | Official Vyapar product material; checked 8 Dec 2026 |
| Khatabook | To research | To verify | To research | To research | Add official source |
| ONDC seller apps | To research | To verify | To research | To research | Add official source |
| Local WhatsApp / notebook workflow | Interview evidence | Usually existing habit, quantify locally | Low initial setup, manual effort | Connected stock / insight gap hypothesis | Interview notes |

---

# 22. Go-to-market and pilot plan

## 22.1 Start narrow

- Start with one town / locality and a small group of willing kirana owners.
- Onboard stores personally; observe the actual purchase, stock and order workflow.
- Use the retailer's existing product names and units; do not force a perfect catalogue before value is shown.
- Provide a QR code and a short shopkeeper walkthrough.
- Measure repeated weekly use, not just account creation.

## 22.2 Pilot stages

**Stage 1 — Discovery:** Interview shopkeepers; map current workflows and objections.  
**Stage 2 — Concierge pilot:** Help a few shops add initial catalogue and use invoice OCR with direct support.  
**Stage 3 — Repeatability:** Measure whether they independently perform the workflow after onboarding.  
**Stage 4 — Paid test:** Offer a real paid plan to a small cohort and measure willingness to pay.  
**Stage 5 — Local network:** Only after retention is credible, test merchant associations and distributor partnerships.

## 22.3 Pilot success criteria — proposed

- At least 5 active pilot shops use the core workflow repeatedly (target to revise based on recruitment reality).
- At least 3 shops complete multiple invoice-to-stock updates without a team member entering data for them.
- At least 3 shops record representative walk-in sales and can explain how they reconcile unrecorded movements / physical counts.
- Storefront order conversion is a later metric, not a finale success prerequisite; do not build checkout to measure it in this challenge.
- Shopkeepers can explain the value in their own words.
- No cross-store data leak, duplicate stock event or false payment-success event.

These are pilot targets, not claims of current traction.

---

# 23. Pitch deck outline (7 slides)

1. **Title & vision:** Sanchal — *Intelligence for Every Local Business.* Use *Parampara Dukaan Ki, Technology Kal Ki* as the supporting campaign line; explain the AI-first vernacular retail OS in one sentence.
2. **Problem:** Show actual observed shop workflows / interview evidence. Use no unsupported national statistics.
3. **Why existing alternatives are incomplete for this use case:** Competitor matrix with current official evidence and checked dates.
4. **Solution:** Snap first supplier bill → verify pack conversion → create product/batch; record a walk-in sale → stock stays current.
5. **Intelligence and trust:** Two-component Health Score; expiry/low-stock insight; read-only vernacular Copilot grounded in live records.
6. **Architecture and demo proof:** Next.js modular monolith, PostgreSQL, Auth/RLS, private invoice storage, AI adapter; show what is live vs roadmap.
7. **Business model and roadmap:** Pricing hypotheses, unit-economics method, pilot plan and next milestones.

**Deck rule:** Each slide must answer one jury question. Include Vyapar as an adjacent product competitor and disclose the Biz Sanchal naming overlap; explain Sanchal’s evidence-backed product differentiation without claiming brand clearance. Avoid filling the deck with feature names; show a working purchase-to-counter-sale loop and field evidence.

---

# 24. Risks and mitigations

| Risk | Why it matters | Mitigation / decision |
|---|---|---|
| OCR errors on real invoices | Wrong stock or purchase cost destroys trust | Human review, field-level confidence, permissioned invoice test set, no silent commits |
| Counter sales are not recorded | Stock, sales and alerts drift after a busy day | Quick Sale is P0; reconcile counts periodically; label metrics as Sanchal-recorded activity |
| Case / pack conversion is wrong | Invoice quantity may be off by 6x, 12x or 24x | Base units; review purchase unit and conversion factor; block unknown conversions |
| Unattributed stock lacks a batch | Ledger becomes incomplete and FEFO logic breaks | Create a default batch for every product; enforce non-null stock-ledger batch ID |
| OCR request times out | Large or slow invoices fail unpredictably | Durable job queue, `202` response, polling, bounded retries; single-page cap initially |
| Brand availability / trademark uncertainty | An indexed-web screen cannot establish legal or digital-asset availability | Search IP India exact/phonetic variants; check domains, app stores and social handles; obtain professional clearance before public launch |
| AI hallucinated answers / wrong entity match | Misleads the merchant or exposes the wrong record | Read-only allowlisted tools, server-side membership, transliteration tests, ambiguity prompts and grounded results |
| Cross-store data leak | Severe privacy and trust failure | User-scoped client + RLS; membership-checking RPCs; negative tests through the real application path |
| Duplicate stock / order events | Bad inventory and financial records | Idempotency keys, transactions, immutable ledger |
| UPI status confusion | False payment confirmation | Separate initiated vs verified; reconciliation before paid status |
| Scope creep | MVP never becomes reliable | Freeze critical path; roadmap features only after core path passes |
| Vendor / API cost | Unit economics may not work | Provider adapter, usage limits, cost per workflow measurement |
| Language / speech errors | Bad voice experience for real users | Transcript review, typed fallback, field tests with real accents |
| Poor connectivity | Shop workflow may fail at busy times | Clear offline state, safe retry, no uncommitted local writes presented as saved |
| WhatsApp policy / cost changes | Notifications may become unreliable or expensive | Optional adapter, opt-in, templates, in-app fallback |
| Retailer onboarding burden | Product may not reach habit formation | Concierge onboarding, simple import, observe real shop behaviour |
| Competition copies surface features | QR/Khata/OCR alone are not defensible | Build retention around connected operational data and workflow quality |

---

# 25. Open decisions and review checklist

These are the remaining decisions that should be resolved before a production pilot. The MVP may proceed with the defaults shown.

| Decision | MVP default | When to revisit |
|---|---|---|
| Primary language at onboarding | Ask preference; offer Marathi, Hindi, English | Pilot interviews show other languages dominate |
| Merchant authentication | Email-based managed auth for prototype; phone OTP only after provider validation | Real merchant usability test requires mobile OTP |
| Database | Supabase PostgreSQL; use the actual stable version offered by the selected project/provider | Major upgrade only after separate compatibility/backup test; upstream PostgreSQL 19 GA does not guarantee provider availability |
| Backend | Next.js route handlers / server actions, domain services | Queue / worker or independent scaling requirement is proven |
| ORM | No ORM initially; typed Supabase client + SQL migrations | Query complexity / team preference justifies a reviewed ORM |
| OCR provider | One multimodal provider behind adapter | Benchmark data shows cost/quality issue |
| Copilot model | Same provider initially if capable | Tool accuracy / latency tests justify a second model |
| Voice | Browser support + text fallback | Field testing shows dependable server STT is necessary |
| Payment status | Initiated / awaiting confirmation unless verified | Payment provider integration and reconciliation are operational |
| Customer identity | Store-scoped `customer_id` for Khata; order contact snapshots only where needed | Secure customer accounts become necessary for repeat orders |
| Stock movement coverage | Quick Sale captures walk-in counter sales; adjustments cover damage/shrinkage; count flow for pilot | Pilot evidence shows different cashier workflow / POS integration needed |
| Unit conversion | Base unit per product; conversion factor reviewed on every invoice line | Supplier/product mapping can prefill trusted repeat conversions |
| Batch reservation | Product-level reservation; FEFO batch allocation on completion | Concurrency tests / real merchant workflow show a different need |
| GST / cost | Inventory cost uses invoice payable total divided by confirmed base units; invoice tax retained as data | Accountant / tax professional review before any accounting/tax claims |
| OCR processing | Round 1 persisted job + bounded processing route + polling; finale may run same-repo Node worker on worker-capable host | Provider/host timeout or retry evidence requires worker/managed queue before finale |
| Brand | Sanchal is a provisional working name; adjacent Biz Sanchal business found; trademark not cleared | IP India exact/phonetic search + professional clearance |
| Store Health formula | Two provisional components; demo seed includes labelled thresholds/expiry data; live products require merchant-entered reorder levels | Real usage validates useful thresholds and score weights |
| Pricing | ₹0 / ₹99 / ₹149 / ₹299 hypothesis | Willingness-to-pay and cost evidence available |

### Pre-build review checklist

- [ ] Product positioning is clear and differentiated from a generic storefront.
- [ ] At least five shopkeeper conversations or a documented reason why discovery is delayed.
- [ ] MVP and roadmap are visibly separated.
- [ ] Store membership and data isolation are designed before business screens.
- [ ] Ledger rules and idempotency are designed before inventory/order writes.
- [ ] Invoice test set and ground truth are prepared, including at least one case/box conversion.
- [ ] Walk-in counter sale is recorded and reduces stock.
- [ ] Every product has a default batch; all stock movements have a batch ID.
- [ ] Quick Sale, invoice confirm and ledger projection reconciliation tests pass.
- [ ] Merchant RLS tests use the user-scoped application client, not a secret key.
- [ ] Public storefront read contract excludes purchase price and raw batches.
- [ ] Any order or counter sale paid via Khata requires a same-store `customer_id`; otherwise Khata is disabled for that transaction.
- [ ] Sanchal / Biz Sanchal naming overlap and unresolved trademark, domain and brand-clearance status are disclosed and not misrepresented.
- [ ] Payment wording is honest about verification.
- [ ] Unit-economics numbers are labelled as assumptions until measured.
- [ ] Competitor pricing / feature claims have current primary-source evidence.
- [ ] Demo flow can be repeated from a known reset state.

---

# 26. Review prompt for another AI / technical mentor

Use this prompt to request a rigorous independent review of this blueprint. Ask the reviewer to challenge it rather than praise it.

```text
Act as a skeptical CTO, product strategist and hackathon jury reviewer.
Review the complete Sanchal blueprint as if you are responsible for preventing a weak or unsafe build.

Do not merely summarise or compliment it. Identify:
1. Contradictions, vague requirements and missing decisions.
2. Features that are too ambitious for a small student team and what to cut.
3. Whether the chosen stack is coherent, current and operationally simple.
4. Potential data-model flaws, transaction problems, tenancy leaks and RLS mistakes, especially any use of a Supabase secret key in ordinary merchant requests.
5. Whether walk-in counter sales are captured and whether sales/stock metrics stay consistent.
6. Whether pack/case/dozen conversion is explicit, reviewed and tested through invoice confirmation.
7. AI/OCR failure modes, asynchronous processing, prompt injection risks, hallucination risks and evaluation gaps.
8. Weaknesses in invoice-to-inventory, batch defaults, product-level reservations, FEFO allocation and Khata linkage.
9. Payment / UPI claims that could be misleading or technically incomplete.
10. Privacy, consent, security and legal/compliance areas that need specialist verification.
11. Business model assumptions that lack evidence and the experiments needed to validate them.
12. Competitive differentiation, including the existing Vyapar product, and the adjacent Biz Sanchal name/business overlap and unresolved trademark status.
13. The highest-risk demo failure points and a fallback plan.
14. A revised priority order for the remaining build schedule.

For every criticism, state severity (Critical / High / Medium / Low), why it matters, the evidence or assumption behind it, and a concrete recommended change. Distinguish verified facts from your own assumptions. Do not invent competitor pricing, market statistics or provider capabilities. If a detail is version-sensitive, cite current official documentation and the date checked.

Finish with:
- Top 10 changes to make before coding further.
- Top 10 tests the team must pass.
- Features to remove from the MVP.
- A realistic end-to-end demo that can be completed by 20 December and then improved by 9 January.
- A short recommendation on whether the Sanchal / Biz Sanchal overlap is a material brand risk, clearly distinguishing preliminary web research from official trademark review and legal clearance.
```

---

# 27. Decision log

Record material changes here instead of silently changing architecture or scope.

| Date | Decision / change | Reason and evidence | Impact |
|---|---|---|---|
| 8 Dec 2026 | Initial working name selected as **VyaparSetu** (superseded) | Initial user selection; superseded after concern about proximity to the established Vyapar brand in the same category | Historical only; superseded by the Sanchal decision below |
| 8 Dec 2026 | Position as an AI-first vernacular retail OS | Differentiates the product from a standalone storefront / marketplace | Product scope prioritises connected shop operations |
| 8 Dec 2026 | Recommend Next.js modular monolith + Supabase PostgreSQL/Auth/Storage | Reduce hackathon infrastructure overhead while retaining relational data, managed auth and private storage | One deployable app, clear domain modules |
| 8 Dec 2026 | AI writes are removed from the event MVP; Copilot is read-only | Scope and data-integrity review; 2–3 live queries are enough to demonstrate vernacular AI | Reduces risk and build time; keep writes for later product iteration |
| 8 Dec 2026 | Quick Sale added as a P0 inventory workflow | Walk-in counter sales are a major stock outflow and were missing | Sales/stock metrics include counter transactions |
| 8 Dec 2026 | All stock must belong to a batch; default batch created with each product | Prevent stock movements without batch lineage | `stock_ledger.batch_id` is NOT NULL |
| 8 Dec 2026 | Base-unit and purchase-pack conversion added to invoice review | Cases/boxes/dozens cannot be counted as single packets | Conversion factor must be reviewed before purchase confirmation |
| 8 Dec 2026 | Product-level reservations with FEFO allocation on completion | Avoid pinning orders to a batch at reservation time | Reservation rows reference products; sale movements reference actual batches |
| 8 Dec 2026 | Merchant access uses user-scoped client + membership-checking RPCs | Supabase secret keys bypass RLS and would make RLS tests unrepresentative | Secret key limited to isolated worker/admin paths |
| 8 Dec 2026 | Khata orders and counter sales require same-store `customer_id`; Khata remains finale-only and all-or-nothing | Prevent credit against ambiguous free-text customer data while ensuring repayment can be recorded | `CREDIT_GIVEN` + `PAYMENT_RECEIVED`, or Khata is disabled |
| 8 Dec 2026 | OCR changed to persisted job/poll flow; first version single-page | Make job state visible and avoid unbounded OCR requests | `202 Accepted`, job row, bounded Round 1 processor route; separate finale worker only if needed |
| 8 Dec 2026 | OCR execution mode clarified: Round 1 bounded processing route; finale worker only if required | A typical Next.js host does not guarantee a long-lived worker; the job contract must have an explicit runtime | Persist job, return `202`, invoke processor route, poll status; never detach promises |
| 8 Dec 2026 | Khata supports `CREDIT_GIVEN` and `PAYMENT_RECEIVED` or is disabled | A credit-only balance cannot record repayment and appears broken to merchants | Derived balance is credits minus repayments; no KHATA payment mode unless the full loop ships |
| 8 Dec 2026 | KHATA Quick Sale posts a credit event atomically | Counter sale cannot update the customer balance separately or asynchronously | Same transaction validates customer, sale, stock and Khata entry |
| 8 Dec 2026 | Health Score demo data readiness made explicit | A first-invoice store may have no reorder thresholds or expiry information | Prompt for reorder levels; seed a clearly labelled repeatable demo fixture; incomplete live data remains incomplete |
| 8 Dec 2026 | `DEFAULT_MANUAL` is oldest among no-expiry batches; opening expiry is supported | Hand-entered opening stock is often older than recently purchased stock | FEFO uses known expiry first, then opening stock before other no-expiry batches |
| 8 Dec 2026 | Multi-line Quick Sale set as conditional finale target | Counter baskets commonly contain several items; schema already supports item rows | Build after 21–23 Dec checkpoint only if OCR, stock and demo stability are green |
| 8 Dec 2026 | Storefront checkout, order status, webhooks and order-conversion metrics are marked LATER | Current event proof is inventory-first; stale scaffold wording could misdirect coding agents | Catalogue-only QR scope; order workflows remain excluded from event MVP |
| 8 Dec 2026 | Interim rename to **GalliGrid** (superseded) | Selected after reconsidering VyaparSetu; user later rejected the name | Historical only; superseded by Sanchal |
| 8 Dec 2026 | Select **Sanchal** as the working project name; keep status provisional | User selected Sanchal. Preliminary web research found adjacent **Biz Sanchal** products in AI/business automation, billing and stock tools for small businesses, including shops; this is a brand-risk signal, not a legal conclusion | Update current project references and use Sanchal internally; prioritise official IP India exact/phonetic searches and professional clearance before external launch; keep codebase easy to rename |

---

# 28. Official technical, competitor and IP references

The version-sensitive references below were checked on 8 December 2026. Provider support and product plans can change; re-check before deployment and on the pitch date.

1. [Next.js App Router documentation](https://nextjs.org/docs/app) — App Router concepts and server/client components.
2. [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers) — server-side request handlers.
3. [Node.js Releases](https://nodejs.org/en/about/previous-releases) — on the check date, Node 26 and Node 24 were listed as LTS; do not use Node 27 alpha.
4. [PostgreSQL Versioning Policy](https://www.postgresql.org/support/versioning/) — upstream status lists PostgreSQL 19 and 18 as supported.
5. [PostgreSQL 19 Press Kit](https://www.postgresql.org/about/press/presskit19/en/) — PostgreSQL 19 GA release date: 19 November 2026.
6. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) — publishable vs secret key roles; secret keys bypass RLS and are intended for trusted server components.
7. [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) — tenant isolation, RLS policies and privileged bypass behaviour.
8. [Supabase Database Functions](https://supabase.com/docs/guides/database/functions) — `SECURITY DEFINER`, safe `search_path` and execute grants.
9. [Supabase server-side Auth for Next.js](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs&router=app) — cookie-based session client setup.
10. [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control) — private bucket/object access.
11. [Supabase platform upgrading guide](https://supabase.com/docs/guides/platform/upgrading) — database upgrades and compatibility cautions; check the actual version shown in the selected project.
12. [Vyapar official product feature overview](https://vyaparapp.in/blog/vyapar-app-features/) — its published feature material describes billing, inventory/stock, units/conversion and reporting; checked 8 December 2026. This establishes that Vyapar is an adjacent competitor; its presence in the category does not imply that Sanchal has a similar name.
13. [IP India — Search Existing Trademarks](https://ipindia.gov.in/trade-marks-before-you-apply-search-existing-trademarks) — official starting point for exact and phonetic trademark searches. This blueprint has **not** completed a trademark clearance search.
14. [MDN: Making PWAs installable](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable) — included as later reference only; installability is not an event MVP requirement.
15. [OWASP API Security Top 10](https://owasp.org/www-project-api-security/) — object-level authorisation and resource-consumption risks.
16. [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) — file validation and secure upload practices.
17. [WhatsApp Business Messaging Policy](https://whatsappbusiness.com/policy/) — opt-in, expectation setting and opt-out principles for any later notification integration.
18. [Biz Sanchal — Careers](https://bizsanchal.com/careers) and [Software Engineer role / product description](https://bizsanchal.com/careers-software-engineer) — first-party descriptions of an Indian AI/business-automation provider serving shops and traders with billing, stock and related tools; checked 8 December 2026. Cited as a brand-conflict signal only, not a legal conclusion.

# 29. Final build rule

**The product is not complete when the screens look finished. It is complete when a shopkeeper can receive stock from a supplier invoice, verify the case/packet conversion, record a one- or multi-item walk-in counter sale, reconcile the resulting stock and understand the recorded result — with every movement linked to a batch and an immutable ledger event. If Khata is enabled, repayment must be recordable; if not, Khata must be absent.**

Build that loop first. Make it trustworthy. Then add a small read-only vernacular Copilot. Then improve the customer-facing experience. Make it beautiful last.
