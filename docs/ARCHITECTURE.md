# Maya Hospital Pharmacy & Inventory — Architecture

| | |
|---|---|
| **Status** | Foundation in place; screens run on a dummy database (`src/lib/demo/`). Local DB wiring, sync worker and command RPCs next |
| **Source** | *Maya Hospital Pharmacy & Inventory App — Engineer Handover* (Dec 6, 2026) |
| **Code contracts** | [`src/lib/contracts/`](../src/lib/contracts/) (zod), the source of truth for §11 |
| **Database** | [`supabase/migrations/`](../supabase/migrations/) |

## Contents

1. [Overview](#1-overview)
2. [Goals and quality targets](#2-goals-and-quality-targets)
3. [System context](#3-system-context)
4. [Architecture principles](#4-architecture-principles)
5. [Technology stack](#5-technology-stack)
6. [Components](#6-components)
7. [Data model](#7-data-model)
8. [Key flows](#8-key-flows)
9. [Offline-first and sync](#9-offline-first-and-sync)
10. [Security and compliance](#10-security-and-compliance)
11. [API contracts](#11-api-contracts)
12. [Background jobs](#12-background-jobs)
13. [Deployment and environments](#13-deployment-and-environments)
14. [Release phases](#14-release-phases)
15. [Decision log](#15-decision-log)
16. [Open questions](#16-open-questions)

---

## 1. Overview

An offline-first pharmacy and inventory app for Maya Hospital & Multi Speciality Centre (India only),
installed on each counter PC as a desktop PWA. It has two modes that share one medicine master and one
stock ledger:

| Mode | Used for | Produces | Effect on stock |
|---|---|---|---|
| **Billing** | Counter sales of medicines | GST invoice: 80 mm thermal, A4 PDF, optional WhatsApp | Down on sale; up on return |
| **Package tab** | Patients on a fixed-price package, and department issues (OT, ICU, wards) | Running tab and closing consumption summary; no invoice | Down on issue; up on return |

**Out of scope:** insurance/TPA claims, full inpatient billing, clinical records, non-India use.

**Users:** pharmacist, storekeeper, admin/owner, accountant/auditor. Each has a personal login; every
action is logged with user, device and time.

## 2. Goals and quality targets

| Goal | Target | How the architecture meets it |
|---|---|---|
| Fast keyboard billing | 5-item bill in < 60 s, keyboard only | F-key shortcuts; all data local; no network on the hot path |
| Instant search | Suggestions < 100 ms after a keypress | In-memory search index built from IndexedDB |
| Fast save | Bill saved < 300 ms, online or offline | One IndexedDB transaction; upload happens later |
| Fast start | App opens < 3 s on a counter PC | Service worker caches the app shell |
| Never stop billing | Works through any internet outage | Local DB + outbox; same code path online and offline |
| No lost or duplicate bills | Every offline bill reaches the cloud exactly once | Device-generated UUIDs + idempotent server commands |
| Always-correct stock | Stock per store and batch, expiries in 90 days | Append-only movement ledger; stock = sum of movements |
| Package visibility | Consumption against price per package | Tab lines valued at MRP and at cost |

Keyboard map: **F2** new bill · **F3** search · **F4** patient · **F6** hold/resume · **F8** payment ·
**F9** save and print · **Esc** close/cancel line.

## 3. System context

```
                         ┌──────────────────────────────┐
  Pharmacist ───────────►│                              │
  Storekeeper ──────────►│  Counter PCs (installed PWA) │──── 80 mm thermal / A4 printer
  Admin / owner ────────►│  1366×768 first; tablets for │──── barcode scanner (keyboard input)
  Accountant ───────────►│  stock counts                │
                         └──────────────┬───────────────┘
                                        │ HTTPS (sync + online-only screens)
                         ┌──────────────▼───────────────┐
                         │   Vercel: Next.js /api/v1    │──── WhatsApp Business Platform
                         └──────────────┬───────────────┘      (provider TBD)
                                        │
                         ┌──────────────▼───────────────┐
                         │ Supabase: Postgres · Auth ·  │◄─── Reception app patient records
                         │ Storage                      │     (UHID; shared project TBD)
                         └──────────────────────────────┘
```

### Container view

```
┌──────────────────────── Counter PC (Chrome / Edge installed PWA) ────────────────────────┐
│  UI layer           Next.js App Router pages, React 19 client components, Tailwind 4     │
│      │              reads/writes ONLY local data on the hot path                         │
│      ▼                                                                                   │
│  Domain engine      pure TypeScript, no I/O: GST maths, FEFO batch pick, search ranking, │
│      │              invoice numbering, validation rules                                  │
│      ▼                                                                                   │
│  Local DB           IndexedDB via Dexie, encrypted at rest:                              │
│      │              master · batches · stock_levels · settings · patients cache ·        │
│      │              held bills · open tabs · OUTBOX · sync_state                         │
│      ▼                                                                                   │
│  Sync worker        push outbox (ordered, idempotent) → pull changes (cursor)            │
│  Service worker     caches app shell; the app opens with no internet                     │
└──────────────────────────────────────────┬───────────────────────────────────────────────┘
                                           │ Bearer = Supabase JWT of the acting user
                                           │ X-Device-Id = registered device
┌──────────────────────────────────────────▼───────────────────────────────────────────────┐
│  Vercel — Next.js Route Handlers                                                         │
│    /api/v1/sync/*        command intake and change feed                                  │
│    /api/v1/*             admin CRUD (online only), reports, exports, PDFs                │
│    /api/cron/*           WhatsApp dispatch, 9 pm digest, expiry quarantine, stale devices│
│    zod validation on every request · server-only secrets                                 │
└──────────────────────────────────────────┬───────────────────────────────────────────────┘
                                           │ supabase-js with the user's JWT → RLS applies
┌──────────────────────────────────────────▼───────────────────────────────────────────────┐
│  Supabase                                                                                │
│    Postgres   tables · stock_movements ledger · apply_command() RPCs · RLS · triggers    │
│    Auth       email + password per staff member                                          │
│    Storage    invoice / credit-note PDFs, import files                                   │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

## 4. Architecture principles

1. **Local first, cloud second.** Counter screens read and write IndexedDB. Only the sync worker and
   online-only admin screens touch the network. Billing never waits on a fetch.
2. **Commands, not rows, cross the wire.** A bill is invoice + lines + payments + stock movements +
   register rows. The device sends one `invoice.create` command; Postgres applies it atomically.
3. **Idempotency by device-generated UUID.** The command id is the primary key of the record it
   creates. Re-sending it is harmless.
4. **Stock is a ledger.** `stock_movements` is append-only (+/− units). Nothing edits a stock total.
   Movements from several offline counters simply add up.
5. **Accept what was issued; flag what is wrong.** An offline bill was already printed and handed over.
   The server never rejects it for business conditions discovered late (stock negative, price changed);
   it stores it and raises a flag. It rejects only malformed, unauthorised or tampered commands.
6. **The database is the authority.** RLS and role checks inside RPCs enforce permissions; the UI only
   hides what a user cannot do.
7. **Never delete legal records.** Bills, credit notes, registers, movements and the audit log are
   cancelled with a reason, never deleted.
8. **No fake numbers.** Anything not connected shows "awaiting configuration".

## 5. Technology stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript | Same stack as reception and founder apps |
| Styling | Tailwind CSS 4, lucide-react | Same look as the reception app: navy `#12314E` / `#123F7A`, soft blue gradients, Cinzel and Montserrat |
| Local storage | IndexedDB via Dexie 4 | Master, stock, tabs, held bills, outbox |
| Offline shell | Service worker (`public/sw.js`) + web manifest | Chrome/Edge "Install app", start at login |
| Validation | zod 4 | Shared by client and server |
| Backend | Supabase: Postgres, Auth, Storage | RLS on every table |
| Hosting | Vercel (Route Handlers + Cron) | `inventory` folder already linked |
| Messaging | WhatsApp Business Platform | Meta Cloud API or an Indian BSP; server-side queue |
| Later option | Tauri wrapper | Only if silent thermal printing or hardware access needs it |

## 6. Components

### 6.1 Client (counter PC)

| Component | Location | Responsibility |
|---|---|---|
| Screens | `src/app/(counter)`, `(admin)`, `(reports)` | Billing, tabs, purchase entry, stock, admin, reports |
| UI kit | `src/components/` | Theme components, status pill, keyboard handling |
| Domain engine | `src/lib/domain/` | `gst.ts`, `invoice-number.ts`, FEFO, search ranking, bill validation |
| Local DB | `src/lib/local-db/` | Dexie schema and repositories |
| Sync worker | `src/lib/sync/` | Outbox writer, push/pull loop, back-off, status store |
| Auth | `src/lib/auth/` | Daily login, encrypted session cache, PIN switch |
| Contracts | `src/lib/contracts/` | zod schemas for every request and command |

### 6.2 Server (Vercel)

| Component | Location | Responsibility |
|---|---|---|
| API routes | `src/app/api/v1/**/route.ts` | Validate, authenticate device and user, call Postgres |
| Cron routes | `src/app/api/cron/**` | Scheduled jobs (§12), protected by `CRON_SECRET` |
| Supabase clients | `src/lib/supabase/` | Per-request client using the caller's JWT; config detection |
| PDF rendering | `src/lib/pdf/` | A4 and 80 mm invoice and credit-note PDFs |
| WhatsApp | `src/lib/whatsapp/` | Provider adapter, template mapping, delivery webhooks |

### 6.3 Database (Supabase Postgres)

| Component | Responsibility |
|---|---|
| Tables | §7 |
| `apply_command(jsonb)` | One SECURITY DEFINER function per command type: role check, validation, atomic multi-table insert, idempotency via `command_log` |
| Triggers | `server_seq` on syncable tables; `stock_levels` maintained from the ledger; immutability guards |
| RLS | Read for active staff; admin-only writes on master tables; narrowed reads on `users` and `audit_log` |
| Views | `stock_levels_from_ledger` (audit recompute), `users_public` (staff list without PIN hashes) |

### 6.4 Folder layout

```
inventory/
├─ docs/ARCHITECTURE.md
├─ supabase/migrations/         SQL schema, RLS, triggers, RPCs
├─ public/                      brand/, sw.js
└─ src/
   ├─ app/
   │  ├─ (counter)/             billing, tabs, purchase, stock
   │  ├─ (admin)/               master, packages, users, settings, approvals
   │  ├─ (reports)/             reports and registers
   │  ├─ api/v1/                Route Handlers (§11)
   │  ├─ api/cron/              scheduled jobs (§12)
   │  └─ manifest.ts
   ├─ components/
   └─ lib/  contracts · domain · local-db · sync · supabase · auth · pdf · whatsapp
```

## 7. Data model

Every table has a UUID primary key (generated on the device for records created there), `created_at`,
`created_by` and `device_id`. Syncable tables also carry `server_seq`.

**Conventions:** money is integer **paise** (`bigint`); GST rate is **basis points** (`1200` = 12%);
quantities are integer **smallest units** (tablet, ml, piece); expiry is stored as the last day of the
month.

| Area | Tables |
|---|---|
| Medicine master | `salts` → `composition_salts` → `compositions` → `products` → `batches`; `product_store_settings` (reorder levels), `nppa_ceiling_prices` |
| Stock | `stock_movements` (ledger), `stock_levels` (trigger-maintained), `stores` |
| Purchasing | `suppliers`, `purchase_orders`, `po_lines`, `goods_receipts`, `grn_lines`, `debit_notes` |
| Billing | `invoices`, `invoice_lines`, `payments`, `credit_notes`, `credit_note_lines`, `shifts`, `walkin_patients` |
| Registers | `h1_register`, `narcotic_register` (running balance per batch) |
| Packages | `packages`, `package_kit_items`, `tabs`, `tab_lines` |
| Stock control | `transfers`, `adjustments`, `stock_counts`, `stock_count_lines` |
| Platform | `users`, `devices`, `counters`, `invoice_series`, `settings`, `whatsapp_messages`, `daily_digests`, `command_log`, `audit_log` |

```
salts ──< composition_salts >── compositions ──< products ──< batches ──< stock_movements >── stores
                                                     │            │
                                         invoice_lines / tab_lines / grn_lines reference batch_id
invoices ──< invoice_lines ──1 h1_register / narcotic_register
invoices ──< payments        invoices ──< credit_notes ──< credit_note_lines
packages ──< package_kit_items        tabs ──< tab_lines
counters ──< invoice_series           counters ──1 devices
```

**Stock rule:** current stock for (batch, store) = Σ `stock_movements.qty_units`. `stock_levels` holds
that sum, kept up to date by a trigger, so it can sync with a cursor; `stock_levels_from_ledger`
recomputes it for audits.

## 8. Key flows

### 8.1 Billing (identical online and offline)

```
F2  new bill → optional patient (UHID / phone / walk-in)
F3  search → pick product → FEFO picks nearest-expiry batch (switchable) → qty in packs or units
    · out of stock → alternatives: tier 1 same composition in stock, tier 2 same salt (confirm),
      tier 3 Jan Aushadhi generic; never auto-substituted; line keeps requested_product_id
    · Schedule H1 / X / NDPS → prescriber name + reg no + patient name + address required
F8  payment → cash / UPI / card / split → change due
F9  save:
      domain.validateBill()    price ≤ MRP, batch not expired/quarantined, discount ≤ user limit
      domain.computeBill()     paise; MRP-inclusive GST; CGST/SGST split; round-off line
      one Dexie transaction    next number in counter series · invoice (pending_sync) ·
                               local −stock movements · outbox.add(invoice.create)
      print 80 mm / A4 from local data
      sync worker wakes → POST /api/v1/sync/push
```

### 8.2 Returns, cancellation, hold, shift close

| Flow | Behaviour |
|---|---|
| Return | `credit_note.create` against the original invoice; stock back into the same batch; reason required; inside admin-set return window |
| Cancel bill | Admin only, online; reason required; number kept and marked cancelled; reversing movements posted |
| Hold / resume (F6) | Draft stored in `held_bills` locally; never synced as a bill |
| Repeat bill | Copy a patient's previous invoice into a new draft |
| Shift close | Counted vs expected per payment mode, variance with note, summary queued to owner |

### 8.3 Purchase entry (GRN)

Supplier invoice entered through the same search; unknown product → `product.quick_add` (provisional
until admin approves). Each line creates or reuses a batch (`product_id + batch_no`) and posts a
`purchase` movement. Optional PO link closes the order fully or partly. NPPA ceiling breach shows a
warning.

### 8.4 Package tab (phase 2)

Open (patient + package, or department) → kit loaded as suggested issue → `tab.issue` lines with FEFO
batches → further issues and returns over the stay → alert at threshold (default 80%) and 100% of
package price, on screen and WhatsApp → `tab.close` locks the tab and freezes the summary (kit planned
vs issued, value vs price).

### 8.5 Expiry and stock control

Daily job quarantines expired batches (cannot be sold or issued) and queues 90/60/30-day alerts.
Adjustments need a reason; above the admin threshold they wait for approval (approver ≠ creator)
before posting a movement. Physical counts post variances as adjustments after approval. Transfers:
requested by receiver → issued by sender → confirmed on receipt.

## 9. Offline-first and sync

### 9.1 What each counter holds

Full medicine master, prices, batches and stock for its store; open tabs, held bills, recent patients
and this counter's last 30 days of invoices; an outbox of everything not yet confirmed by the cloud.

### 9.2 Sync loop

```
Triggers: app start · 'online' event · every 30 s while online · after each local save

1. PUSH   outbox in seq order, batches of ≤ 50
            applied | applied_with_flags | duplicate  → remove from outbox
            rejected | conflict                       → park as "needs attention" (no blind retry)
            network error / 5xx                       → keep; exponential back-off, max 5 min
2. PULL   GET /sync/pull?cursor=… until has_more = false → upsert into Dexie → store cursor
3. STATUS pill: Online · Offline (N waiting, last sync hh:mm) · warning after 24 h without sync
```

**Pull cursor:** every syncable table has `server_seq`, set from one global Postgres sequence by a
trigger on insert/update. Pull returns rows with `server_seq > cursor`, so device clocks never matter.

**Stock shown at the counter** = pulled `stock_levels` + this device's movements still in the outbox;
labelled "as of last sync" while offline.

### 9.3 Conflict rules

| Situation | Rule |
|---|---|
| Two offline counters sell the last unit of a batch | Both bills stand; batch goes negative and is flagged for admin |
| Invoice numbers offline | One series per counter per financial year (`C1/26-27/00001`); one device per counter at a time |
| Price, GST or master change | Admin only, online only; counters receive it on next pull |
| Patient not in local cache | Walk-in name and phone; matched to hospital list after sync |
| WhatsApp messages | Queued locally; sent by the server once online |
| Wrong PC clock | Device time kept on the record; server adds its own `received_at` |
| Same command id, different payload | `conflict`; parked for admin |

## 10. Security and compliance

### 10.1 Roles

| Role | Can | Cannot |
|---|---|---|
| Pharmacist | Bills, credit notes, discounts up to own limit, package tabs | Change prices, edit master, approve adjustments |
| Storekeeper | Purchases, POs, transfers, counts, adjustments | Approve own adjustments, change prices |
| Admin / owner | Everything, incl. cancel bills, approvals, limits | — |
| Accountant / auditor | Read every report and register, export GST | Change any record |

Discount limit, return window and adjustment approval threshold are `settings`, not code.

### 10.2 Controls

| Control | Implementation |
|---|---|
| Authentication | Supabase Auth per staff member; one full login per day per device; 4-digit PIN unlocks that person's cached session at a shared counter |
| Authorisation | `users.role` + `app_role()` used by RLS and inside `apply_command`; transaction tables have no direct write policy |
| Device trust | `devices` row approved by admin; `X-Device-Id` on every request; revoke → `403 device_revoked` and local wipe |
| Data at rest | Sensitive Dexie tables encrypted with a per-device key released by `/devices/me` after login, held in memory only |
| Secrets | Only on Vercel; browser holds the anon key and the user's JWT |
| Audit | Every command and admin edit → `audit_log` (table, row, action, before, after, user, device, device time, server time) |
| Immutability | DB triggers block delete/update on bills, lines, payments, credit notes, movements, registers, audit log; invoices allow only cancellation |

### 10.3 India compliance

- GST invoice: hospital GSTIN and drug licence numbers, HSN per line, CGST/SGST split, amount in words.
- No sale above MRP; MRP is GST-inclusive and tax is worked back from it.
- GSTR-1 export with B2C and HSN-wise summaries.
- Schedule H1 register (prescriber, reg no, patient, drug, qty); Schedule X / NDPS registers with running balance per batch.
- NPPA ceiling prices warn on purchase MRP above ceiling.

## 11. API contracts

### 11.1 Conventions

| Item | Rule |
|---|---|
| Base path | `/api/v1` |
| Auth | `Authorization: Bearer <Supabase access token>` of the acting user |
| Device | `X-Device-Id: <uuid>` on every request |
| IDs | UUID v4 generated on the device for records it creates |
| Money | Integer paise; fields end in `_paise` |
| GST rate | Basis points; fields end in `_bp` |
| Quantity | Integer smallest units; fields end in `_units` |
| Dates | Expiry `YYYY-MM`; timestamps ISO-8601 with offset |
| Pagination | `?cursor=&limit=` → `{ items, next_cursor }` |
| Exports | Report endpoints accept `format=json\|xlsx\|pdf` |
| 🌐 | Online-only. All other writes travel through the offline outbox |
| Roles | **P** pharmacist · **S** storekeeper · **A** admin · **C** accountant |

**Error body (every endpoint):**

```json
{ "error": { "code": "mrp_exceeded", "message": "Line 2 price is above MRP", "details": { "line_id": "…" } } }
```

| HTTP | Codes |
|---|---|
| 400 | `invalid_request` |
| 401 | `unauthenticated` |
| 403 | `forbidden_role`, `device_revoked`, `device_pending_approval`, `discount_above_limit` |
| 404 | `not_found` |
| 409 | `conflict`, `invoice_already_cancelled` |
| 422 | `mrp_exceeded`, `batch_expired`, `batch_quarantined`, `prescriber_required`, `return_window_passed` |
| 500 | `internal` |
| 503 | `awaiting_configuration` |

### 11.2 Endpoint list

#### Sync

| # | Method | Path | Roles | Purpose |
|---|---|---|---|---|
| 1 | POST | `/sync/push` | P S A | Apply a batch of outbox commands |
| 2 | GET | `/sync/pull?cursor=&limit=&store_id=` | all | Changes since cursor (cursor 0 = bootstrap) |
| 3 | GET | `/sync/status` | all | Last push/pull, server cursor, pending flags |

#### Device and session

| # | Method | Path | Roles | Purpose |
|---|---|---|---|---|
| 4 | POST | `/devices/register` | any | Register this PC → `pending` / `approved` |
| 5 | GET | `/devices/me` | any | Device, counter, series, store, revoked/wipe, local key |
| 6 | GET 🌐 | `/devices` | A | All devices with last sync and stale flag |
| 7 | POST 🌐 | `/devices/{id}/approve` | A | Bind to counter and store |
| 8 | POST 🌐 | `/devices/{id}/revoke` | A | Sign out; optional remote wipe |
| 9 | POST | `/auth/pin` | self | Set or change own 4-digit PIN |
| 10 | GET | `/me` | any | User, role, limits, permissions |

#### Master data (🌐 writes are admin-only)

| # | Method | Path | Roles | Purpose |
|---|---|---|---|---|
| 11 | GET / POST / PATCH | `/salts`, `/salts/{id}` | read all · write A | Salts and aliases |
| 12 | GET / POST / PATCH | `/compositions`, `/compositions/{id}` | read all · write A | Salt sets with strengths and form |
| 13 | GET / POST / PATCH | `/products`, `/products/{id}` | read all · write A | Brands; price/GST/schedule edits audited |
| 14 | POST 🌐 | `/products/{id}/approve` | A | Provisional (quick-add) → active |
| 15 | GET | `/products/{id}/alternatives?store_id=` | all | Tier 1 / 2 / 3 alternatives |
| 16 | PATCH 🌐 | `/batches/{id}` | A | Quarantine / release; MRP correction with reason |
| 17 | GET / POST / PATCH | `/suppliers`, `/suppliers/{id}` | read S A C · write A | Supplier master |
| 18 | GET / POST / PATCH | `/stores`, `/stores/{id}` | read all · write A | Main, OT, ICU, ward stores |
| 19 | GET / POST / PATCH | `/counters`, `/invoice-series` | read all · write A | Counters and number series |
| 20 | POST 🌐 | `/imports/products?dry_run=` | A | CSV/XLSX import of the medicine list |
| 21 | POST 🌐 | `/imports/opening-stock?dry_run=` | A | Opening stock as `opening` movements |
| 22 | POST 🌐 | `/imports/nppa-ceiling` | A | Load NPPA ceiling prices |

#### Users, settings, approvals (🌐)

| # | Method | Path | Roles | Purpose |
|---|---|---|---|---|
| 23 | GET / POST / PATCH | `/users`, `/users/{id}` | A | Staff, role, discount limit, active |
| 24 | GET / PATCH | `/settings` | read all · write A | Limits, hospital details, invoice footer |
| 25 | GET | `/approvals?type=` | A | Pending adjustments, counts, products |
| 26 | POST | `/adjustments/{id}/approve` · `/reject` | A | Approver ≠ creator |
| 27 | POST | `/stock-counts/{id}/approve` | A | Posts variances as adjustments |
| 28 | GET | `/alerts` | A S | Negative stock, stale devices, expiring, rejected commands |

#### Billing

| # | Method | Path | Roles | Purpose |
|---|---|---|---|---|
| 29 | GET | `/invoices?from=&to=&counter_id=&q=` | P A C | Invoice list |
| 30 | GET | `/invoices/{id}` | P A C | Invoice with lines, payments, credit notes |
| 31 | GET | `/invoices/{id}/pdf?size=a4\|80mm` | P A C | Rendered invoice |
| 32 | POST 🌐 | `/invoices/{id}/cancel` | A | `{ reason }`; number kept, movements reversed |
| 33 | GET | `/patients/search?q=` | P A | UHID / phone / name from reception records |
| 34 | GET | `/patients/{ref}/last-invoice` | P A | Repeat bill |
| 35 | GET | `/shifts?date=`, `/shifts/{id}` | P (own) A C | Expected vs counted per mode |

#### Packages and tabs (phase 2)

| # | Method | Path | Roles | Purpose |
|---|---|---|---|---|
| 36 | GET / POST / PATCH 🌐 | `/packages`, `/packages/{id}` | read all · write A | Name, price, alert %, kit |
| 37 | GET | `/tabs?status=&store_id=` | P A | Open / closed tabs |
| 38 | GET | `/tabs/{id}` | P A C | Lines and running value vs price |
| 39 | GET | `/tabs/{id}/summary` | P A C | Kit planned vs issued; value vs price |

#### Stock and purchasing

| # | Method | Path | Roles | Purpose |
|---|---|---|---|---|
| 40 | GET | `/stock?store_id=&product_id=` | all | Per-batch stock, expiry, status |
| 41 | GET | `/stock/movements?batch_id=&store_id=&from=&to=` | A S C | Ledger with user, device, source |
| 42 | GET | `/stock/low?store_id=` | A S | Below reorder level |
| 43 | GET | `/stock/expiring?days=30\|60\|90&store_id=` | A S | Near-expiry batches |
| 44 | GET | `/goods-receipts?supplier_id=&from=&to=` | A S C | Purchase entries |
| 45 | GET | `/purchase-orders?status=` | A S | Phase 2 |
| 46 | POST | `/purchase-orders/draft-from-reorder` | A S | Phase 2: draft POs from low stock |
| 47 | GET | `/transfers?status=` | A S | Phase 2 |
| 48 | POST 🌐 | `/debit-notes` | A S | Return to supplier |

#### Reports, registers, GST (read-only; all accept `from, to, store_id, format`)

| # | Path | Roles | Shows |
|---|---|---|---|
| 49 | `/reports/daily-sales` | A C | Bills, returns, net by mode, counter, pharmacist |
| 50 | `/reports/item-sales` | A C | Qty, value, margin per product and salt |
| 51 | `/reports/doctor-sales` | A C | Sales per prescribing doctor |
| 52 | `/reports/stock-position` | A C S | Qty and value per product, batch, store |
| 53 | `/reports/expiry` | A C S | 30/60/90-day and quarantined |
| 54 | `/reports/movement-speed` | A C S | Fast, slow, dead (no sale in 90 days) |
| 55 | `/reports/purchases` | A C | By supplier, pending POs, dues |
| 56 | `/reports/adjustments` | A C | Reason, user, approver |
| 57 | `/reports/package-performance` | A C | Phase 2: consumption vs price, over-runs |
| 58 | `/reports/abc-ved` | A C | Phase 3 |
| 59 | `/audit-log?table=&row_id=&user_id=` | A C | Every change |
| 60 | `/registers/h1` | A C | Schedule H1 register |
| 61 | `/registers/narcotic?batch_id=` | A C | Schedule X / NDPS with running balance |
| 62 | `/gst/gstr1?period=YYYY-MM` | A C | B2C summary, HSN summary, documents |

#### WhatsApp and system

| # | Method | Path | Caller | Purpose |
|---|---|---|---|---|
| 63 | GET | `/whatsapp/messages?status=` | A | Message log: queued / sent / delivered / failed |
| 64 | PATCH | `/settings/whatsapp-recipients` | A | Numbers per message type |
| 65 | POST | `/webhooks/whatsapp` | provider | Delivery status; signature verified |
| 66 | GET | `/health` | anyone | Real service status (implemented) |

### 11.3 Sync contracts

**`POST /sync/push`**

```ts
// request
{
  device_id: uuid,
  commands: Command[]                  // 1–50, ordered by seq
}

type Command = {
  id: uuid,                            // = primary key of the record created (idempotency key)
  type: CommandType,                   // §11.4
  v: 1,                                // payload schema version
  seq: number,                         // per-device monotonic
  user_id: uuid,                       // must match the bearer token
  store_id: uuid,
  device_time: string,                 // ISO; server also stores received_at
  payload: object                      // depends on type
}

// response 200
{
  server_time: string,
  results: Array<{
    id: uuid,
    status: "applied" | "applied_with_flags" | "duplicate" | "rejected" | "conflict",
    server_seq?: number,
    flags?: Array<"negative_stock" | "price_changed" | "batch_expired_at_sync" | "patient_unmatched">,
    error?: { code: string, message: string }
  }>
}
```

`duplicate` = same id and same payload hash → original result returned. `conflict` = same id, different
payload. One failing command never rolls back the others.

**`GET /sync/pull`**

```ts
// query: cursor (default 0), limit (1–5000, default 1000), store_id
// response 200
{
  changes: Array<{ table: SyncTable, op: "upsert" | "delete", seq: number, row: object }>,
  next_cursor: number,
  has_more: boolean
}
```

`SyncTable`: `salts, compositions, composition_salts, products, batches, stores, stock_levels`
(for `store_id`), `suppliers, packages, package_kit_items, counters, invoice_series, settings,
users_public, tabs, tab_lines` (open tabs for the store), `invoices` (this counter, last 30 days).

**`GET /health`** (implemented)

```ts
{ app: "ok",
  supabase: "connected" | "unreachable" | "awaiting_configuration",
  whatsapp: "configured" | "awaiting_configuration",
  version: string }
```

### 11.4 Command types

| Command | Phase | Roles | Creates / effect |
|---|---|---|---|
| `invoice.create` | 1 | P A | Invoice, lines, payments, −stock, H1/NDPS register rows |
| `credit_note.create` | 1 | P A | Credit note, lines, +stock into the same batch |
| `grn.create` | 1 | S A | Goods receipt, lines, new/reused batches, +stock |
| `product.quick_add` | 1 | S A | Provisional product in an existing composition |
| `shift.open` | 1 | P A | Shift with opening cash |
| `shift.close` | 1 | P A | Counted cash per mode, variance, owner summary |
| `patient.walkin` | 1 | P A | Walk-in patient, matched to UHID later |
| `tab.open` / `tab.issue` / `tab.return` / `tab.close` | 2 | P A | Tab lifecycle with stock movements |
| `transfer.request` / `transfer.issue` / `transfer.receive` | 2 | S A | Store-to-store movement |
| `adjustment.create` | 2 | S A | Adjustment; above threshold waits for approval |
| `stock_count.submit` | 2 | S A | Count lines awaiting approval |
| `purchase_order.create` | 2 | S A | PO and lines |
| `whatsapp.queue` | 2 | P A | Message request, sent by the server once online |

### 11.5 Phase 1 command payloads

**`invoice.create`**

```ts
{
  invoice_id: uuid,
  invoice_no: string,                         // "C1/26-27/00042"
  series_id: uuid, counter_id: uuid,
  invoice_time: string,
  patient: { uhid?: string, walkin_id?: uuid, name: string, phone?: string, address?: string },
  doctor?: { name: string, reg_no?: string },
  prescriber?: { name: string, reg_no: string },   // required for H1 / X / NDPS lines
  lines: Array<{
    line_id: uuid, product_id: uuid, requested_product_id?: uuid, batch_id: uuid,
    qty_units: number, pack_size: number,
    mrp_paise: number,                        // per pack, GST-inclusive
    discount_paise: number, taxable_paise: number,
    gst_rate_bp: number,                      // from product, never typed
    cgst_paise: number, sgst_paise: number, line_total_paise: number
  }>,
  totals: { gross_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise,
            round_off_paise /* may be negative */, payable_paise },
  payments: Array<{ payment_id: uuid, mode: "cash" | "upi" | "card", amount_paise: number, reference?: string }>,
  cash_tendered_paise?: number,
  whatsapp_consent: boolean
}
```

Server checks: role; discount within user limit; Σ payments = payable; per line
`taxable + cgst + sgst = line_total`; price ≤ MRP; prescriber present for scheduled drugs; number
belongs to the device's counter series. Negative stock or a batch expired since sale → stored with
`flags`, not rejected.

**`credit_note.create`**

```ts
{ credit_note_id: uuid, credit_note_no: string, invoice_id: uuid, reason: string,
  lines: Array<{ line_id, invoice_line_id, qty_units, refund_paise, taxable_paise, cgst_paise, sgst_paise }>,
  refund: { mode: "cash" | "upi" | "card", amount_paise: number } }
```

Rejected with `return_window_passed` when the invoice is older than `settings.return_window_days`.

**`grn.create`**

```ts
{ grn_id: uuid, supplier_id: uuid, supplier_invoice_no: string, supplier_invoice_date: "YYYY-MM-DD",
  po_id?: uuid, store_id: uuid,
  lines: Array<{ line_id, product_id,
                 batch: { batch_id, batch_no, expiry: "YYYY-MM", mrp_paise },
                 qty_units, free_qty_units, purchase_rate_paise, discount_paise, gst_rate_bp }>,
  totals: { taxable_paise, gst_paise, total_paise } }
```

An existing `(product_id, batch_no)` is reused; the server returns the mapped `batch_id`.

**`product.quick_add`**

```ts
{ product_id, name, composition_id, manufacturer?, form, pack_size, unit,
  hsn /* 4–8 digits */, gst_rate_bp, schedule: "none" | "H" | "H1" | "X" | "NDPS", barcode? }
```

**`shift.open` / `shift.close` / `patient.walkin`**

```ts
{ shift_id, counter_id, opening_cash_paise }
{ shift_id, counted: { cash_paise, upi_paise, card_paise }, note? }
{ walkin_id, name, phone?, address? }
```

## 12. Background jobs

`/api/v1/digest/test` (local development only; 404 in a deployed build) reports which owner-update channels are configured and sends the demo update to the owner set in the environment.

Vercel Cron calls `/api/cron/*` with `Authorization: Bearer $CRON_SECRET`. These are not client contracts.

| Route | Schedule | Work |
|---|---|---|
| `/api/cron/whatsapp-dispatch` | Every minute | Send queued messages; retry failures |
| `/api/cron/daily-digest` | 21:00 IST | **Implemented.** Sales, purchases, low stock, expiry and approvals to the owner on WhatsApp and Gmail ([DAILY_UPDATE.md](DAILY_UPDATE.md)) |
| `/api/cron/expiry` | 00:05 IST | Quarantine expired batches; 90/60/30-day alerts; weekly near-expiry list |
| `/api/cron/stale-devices` | Hourly | Flag devices without sync for 24 h |

WhatsApp messages: bill PDF to patient (with recorded consent), daily sales summary, low-stock digest
(instant for critical items), weekly near-expiry, package over threshold/price, large discount or
cancelled bill, shift close summary. Recipients are settings; every message is logged with status.

## 13. Deployment and environments

| Item | Detail |
|---|---|
| Hosting | Vercel project linked to the `inventory` repository |
| Database | Supabase project (shared with reception/founder or separate — open question) |
| Migrations | `supabase/migrations/*.sql`, applied in order with `supabase db push` |
| Counter install | Chrome/Edge "Install app", pinned to taskbar, start at login; `--kiosk-printing` for silent print |
| Environment | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (cron only), `CRON_SECRET`, `WHATSAPP_PROVIDER`, `WHATSAPP_API_KEY`, `WHATSAPP_PHONE_NUMBER_ID`, `OWNER_WHATSAPP_NUMBER`, `OWNER_EMAIL`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` |
| Checks | `npm test` (domain), `npm run typecheck`, `npm run lint`, `npm run build` |

## 14. Release phases

| Phase | Scope | Gate |
|---|---|---|
| **1 — Billing counter** | Salt-grouped search, 3-tier alternatives, purchase entry, expiry, GST billing/print/PDF, returns, shift close, H1 and narcotic registers, GSTR-1 export, offline sync, roles, audit | Phase 1 checks pass on hospital counter PCs |
| **2 — Packages & WhatsApp** | Package templates and tabs, department issues, WhatsApp bills and alerts, POs and reorder, transfers, physical counts | Phase 2 checks pass |
| **3 — Analytics & links** | ABC/VED, package reports, founder dashboard feed, doctor prescriptions, equipment register, invoice reading from photos | Set after phase 2 |

**Phase 1 acceptance checks:** 5-item keyboard bill < 60 s · "crocine", "pcm", "amox clav" found in
< 100 ms offline · tier 1 alternatives for out-of-stock items · expired batch and above-MRP price blocked
· H1 sale needs prescriber and patient details and appears in the register · every invoice shows all GST
fields and CGST + SGST = total tax · two counters × 20 offline bills → all 40 in the cloud, no duplicate
numbers, stock correct · every stock change in the ledger with user, device and time.

## 15. Decision log

| # | Decision | Reason |
|---|---|---|
| D1 | Next.js Route Handlers as the API, not direct Supabase calls from the browser | One versioned contract, zod validation, server-only secrets, PDFs and exports |
| D2 | Transaction tables written only by `apply_command`; admin-only write policy on master tables | Atomic multi-table writes; no partial bills |
| D3 | Money in paise, GST in basis points | No float errors; CGST + SGST always equals total tax |
| D4 | `tax = net − round(net × 10000 / (10000 + rate_bp))`; `cgst = floor(tax / 2)`; `sgst = tax − cgst` | MRP-inclusive pricing; exact split |
| D5 | `stock_levels` is a trigger-maintained table (handover proposed a view) | Needs `server_seq` to sync; audit view recomputes from the ledger |
| D6 | Global `server_seq` cursor instead of timestamps | Device clocks can be wrong |
| D7 | One device per counter series at a time | Offline numbers never clash; moving a counter requires a final sync or admin reset |
| D8 | PIN unlocks a cached per-user session | Offline records still carry the real user's identity and RLS |
| D9 | Accept and flag late-discovered problems on offline bills | The bill is already a legal document in the patient's hand |
| D10 | Browser printing first; Tauri only if silent printing requires it | Keeps a single web codebase |
| D11 | Owner number and email are environment variables; `daily_digests` has one row per day and channel | Set by the owner's request; a repeated cron run cannot message twice |

## 16. Open questions

These do not change the architecture; each is isolated behind one component.

| Question | Affects |
|---|---|
| Number of counters and PCs, and their stores | `counters`, `invoice_series` setup |
| Shared Supabase project with reception/founder apps? | `/patients/search` handler and `patient_ref` resolution |
| Recipients for WhatsApp messages other than the daily update (Meta Cloud API is the provider) | settings |
| Thermal, A4 or both; printer models | Print templates; possible Tauri wrapper |
| Existing software and export formats | `/imports/*` mappers |
| Licensed drug database budget | Master import source |
| GSTIN, drug licence numbers, state of registration | `settings`; IGST would be needed only for inter-state sales |
| Discount limit, return window, adjustment threshold | `settings` values |
| Package tabs: always admitted patients? kit contents? billed extras? convert to bill at discharge? | `tab.*` commands, phase 2 |
| English only or Hindi too | UI strings and invoice template |
