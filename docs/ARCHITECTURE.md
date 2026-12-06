# Architecture — Maya Hospital Pharmacy & Inventory

Source of requirements: *Maya Hospital Pharmacy & Inventory App — Engineer Handover* (Dec 6, 2026).
API details live in [API_CONTRACTS.md](./API_CONTRACTS.md). The schema lives in
[`supabase/migrations/`](../supabase/migrations/).

---

## 1. System at a glance

```
┌──────────────────────── Counter PC (Chrome / Edge installed PWA) ────────────────────────┐
│                                                                                          │
│  UI (Next.js App Router, React 19, Tailwind 4)                                           │
│    Billing · Package tabs · Purchase entry · Stock · Reports · Admin                     │
│        │  reads/writes ONLY local data on the hot path (search < 100 ms, save < 300 ms)  │
│        ▼                                                                                 │
│  Domain engine (pure TypeScript, no I/O)                                                 │
│    GST maths · FEFO batch pick · search index · invoice numbering · validations          │
│        │                                                                                 │
│        ▼                                                                                 │
│  Local DB — IndexedDB via Dexie (encrypted at rest)                                      │
│    master (salts, compositions, products, batches) · stock_levels · stores · settings    │
│    patients cache · held bills · open tabs · OUTBOX · sync_state                         │
│        │                                                                                 │
│  Sync worker ── push outbox (ordered, idempotent) ──► then pull changes (cursor) ──┐     │
│  Service worker ── caches app shell so the app opens with no internet              │     │
└────────────────────────────────────────────────────────────────────────────────────┼─────┘
                                                                                     │ HTTPS
                                                         Bearer = Supabase JWT of acting user
                                                                                     ▼
┌──────────────────────────── Vercel: Next.js Route Handlers /api/v1 ──────────────────────┐
│  zod validation of every request (src/lib/contracts) · versioned commands               │
│  /sync/push  /sync/pull  ·  admin CRUD (online-only)  ·  reports / exports  ·  PDFs      │
│  Cron routes: WhatsApp dispatch, 9 pm digest, expiry quarantine, stale-device check      │
│  Server-only secrets: Supabase service key (cron only), WhatsApp provider key            │
└──────────────────────────────────────┬───────────────────────────────────────────────────┘
                                       │ supabase-js with the USER's JWT → RLS applies
                                       ▼
┌──────────────────────────────────── Supabase ────────────────────────────────────────────┐
│  Postgres: tables · stock_movements ledger · RPCs (apply_command, reports) · RLS         │
│  Auth: email/password per staff member                                                   │
│  Storage: invoice / credit-note PDFs, import files                                       │
└──────────────────────────────────────┬───────────────────────────────────────────────────┘
                                       ▼
                       WhatsApp Business Platform (provider TBD)
```

## 2. Guiding principles

1. **Local first, cloud second.** Every counter action reads and writes IndexedDB. The network is
   only used by the sync worker and by admin/online-only screens. Billing never waits on a fetch.
2. **Commands, not table rows, cross the wire.** A bill is invoice + lines + payments + stock
   movements + H1 register rows. The device sends one `invoice.create` command; the server applies
   it atomically in one Postgres function. Same for credit notes, GRNs, tab issues, etc.
3. **Idempotency by device-generated UUID.** The command id equals the primary key of the record it
   creates. Re-sending is harmless: the server returns `duplicate` with the original result.
4. **Stock is a ledger.** `stock_movements` is append-only (+/− units). Nothing edits a stock total.
   Offline counters' movements simply add up on the server.
5. **Accept what was already issued, flag what is wrong.** An offline bill has already been printed
   and handed to a patient. The server does not reject it for business reasons discovered late
   (stock went negative, price changed meanwhile); it stores it and raises a flag for the admin.
   It rejects only malformed, unauthorised or tampered commands.
6. **Server enforces permissions.** RLS + role checks inside RPCs. The UI hides buttons, but the
   database is the authority.
7. **No fake numbers.** Anything not connected shows "awaiting configuration".

## 3. Folder layout

```
inventory/
├─ docs/                       ARCHITECTURE.md, API_CONTRACTS.md
├─ supabase/migrations/        SQL schema, RLS, triggers, RPCs (source of truth for the DB)
├─ public/                     icons, sw.js (service worker)
└─ src/
   ├─ app/
   │  ├─ (counter)/            billing, tabs, purchase, stock — local-data screens
   │  ├─ (admin)/              master, packages, users, settings, approvals — online-only
   │  ├─ (reports)/            reports & registers
   │  ├─ api/v1/…              Route Handlers (see API_CONTRACTS.md)
   │  ├─ api/cron/…            Vercel Cron jobs
   │  └─ manifest.ts           PWA manifest
   ├─ lib/
   │  ├─ contracts/            zod schemas = the API contract, shared by client & server
   │  ├─ domain/               pure logic: gst, money, invoice numbering, FEFO, search
   │  ├─ local-db/             Dexie schema + repositories
   │  ├─ sync/                 outbox writer, push/pull worker, status store
   │  ├─ supabase/             server & browser clients, config detection
   │  └─ auth/                 session cache, PIN switch
   └─ components/              UI kit in the Maya theme
```

## 4. Data flow

### 4.1 Saving a bill (online or offline — same path)

```
F9 ─► domain.validateBill()            MRP cap, expiry, schedule H1/X/NDPS fields, discount limit
   ─► domain.computeTotals()           paise integers, MRP-inclusive GST, round-off line
   ─► Dexie transaction (one commit, < 300 ms):
        • next number from local counter series      C1/26-27/00042
        • invoice row (status = 'pending_sync')
        • local stock movements (−qty per batch)
        • outbox.add({ id: invoice_id, type: 'invoice.create', seq, payload })
   ─► print (80 mm / A4) from local data
   ─► sync worker wakes (if online) → POST /api/v1/sync/push
```

### 4.2 Sync loop

```
on: app start · 'online' event · every 30 s while online · after each local save
1. PUSH  outbox in seq order, batches of ≤ 50 commands
         results: applied | applied_with_flags | duplicate  → remove from outbox
                  rejected | conflict                       → park as "needs attention", do not retry
                  network error / 5xx                       → keep, exponential back-off (max 5 min)
2. PULL  GET /sync/pull?cursor=… until has_more = false; upsert into Dexie; save cursor
3. Update status pill: Online · Offline (N waiting, last sync hh:mm) · >24 h warning
```

**Local stock shown to staff** = `stock_levels` (as pulled from server) + sum of this device's
movements still in the outbox. While offline it is labelled "as of last sync".

### 4.3 Pull cursor

Every syncable table has `server_seq bigint`, set from one global Postgres sequence by a trigger on
insert/update. Pull returns rows with `server_seq > cursor` ordered by `server_seq`. This avoids
relying on clocks (device clocks can be wrong). `stock_levels` is a table maintained by a trigger on
`stock_movements` (the handover proposed a view; a table gives it a `server_seq` so it can sync, and a
check view `stock_levels_from_ledger` still recomputes it from the ledger for audits).

## 5. Key decisions

| Topic | Decision | Why |
|---|---|---|
| API surface | Next.js Route Handlers under `/api/v1`, not direct Supabase calls from the browser | One versioned contract, zod validation, server-only secrets, room for PDFs/exports |
| Writes | Transaction tables (bills, GRNs, tabs, movements, registers) are written only by `apply_command(jsonb)` — `SECURITY DEFINER` with explicit role checks; no RLS write policy exists for them. Master tables (products, batches, prices, settings…) have an admin-only write policy for the online admin screens | Atomic multi-table writes, idempotent, no partial bills |
| Reads | RLS policies per role (`SELECT`) | Accountant read-only is enforced in the DB |
| Money | Integers in **paise**; GST rate in basis points (`1200` = 12%) | No float rounding errors; CGST + SGST always equals total tax |
| GST split | `tax = gross − round(gross × 100 / (100 + rate))`; `cgst = floor(tax/2)`, `sgst = tax − cgst` | Matches the acceptance check exactly |
| Stock units | Ledger in smallest unit (tablet/ml/piece); packs converted with `pack_size` | Loose-tablet sales |
| Invoice series | One series per counter per financial year (`C1/26-27/00001`); a counter is bound to exactly one device at a time | Numbers never clash offline. Moving a counter to a new device requires the old one to sync first, or admin sets the next number |
| Identity at a shared counter | Each staff member does one full Supabase login per day on the device; the session is cached encrypted; the 4-digit PIN unlocks that cached session | Every command is uploaded with the acting user's own JWT, so RLS and `created_by` are real, even for records made offline |
| Device trust | `devices` row per PC, approved by admin; every request carries `X-Device-Id`; revoked devices get `403 device_revoked` and wipe local data | Remote sign-out / wipe |
| Local encryption | Sensitive Dexie tables encrypted with a per-device key that the server releases after login (`GET /devices/me`) and that is held in memory only | Lost PC without login = unreadable data |
| Search | In-memory index built from Dexie at start (brand, salt, aliases, trigram fuzzy); ranks in-stock first, then local sales frequency | < 100 ms with no network |
| Printing | Browser print with `@page { size: 80mm auto }` and an A4 template; Chrome `--kiosk-printing` flag for silent print | No native wrapper needed now; Tauri stays an option |
| Background jobs | Vercel Cron → `/api/cron/*` (protected by `CRON_SECRET`) | WhatsApp queue, 9 pm digest, daily expiry quarantine |
| Deletes | Never, for bills, credit notes, registers, movements, audit log; DB triggers block them | Compliance |

## 6. Security model

- **AuthN**: Supabase Auth (email + password) per staff member; PIN switch is local over cached sessions.
- **AuthZ**: `users.role ∈ {pharmacist, storekeeper, admin, accountant}`; helper `app_role()` used by RLS
  and RPCs. Limits (discount %, return window, adjustment approval value) come from `settings`.
- **Audit**: every command and admin edit writes `audit_log` (table, row, action, before, after, user,
  device, device_time, server_time).
- **Secrets**: only on Vercel. The browser holds the public anon key and the user's JWT.

## 7. Phase mapping

| Phase | Builds on this architecture |
|---|---|
| 1 Billing counter | Local DB, search, sync, `invoice.create`, `credit_note.create`, `grn.create`, `product.quick_add`, shift open/close, H1/NDPS registers, GSTR-1 export, roles, audit |
| 2 Packages & WhatsApp | `tab.*` commands, transfers, counts, adjustments with approval, purchase orders, WhatsApp queue + webhooks |
| 3 Analytics & links | ABC/VED, package reports, founder dashboard feed, equipment register |

## 8. Open questions that change the architecture

- **Shared vs own Supabase project.** Affects how `patient_ref` (UHID) resolves. The contract hides this
  behind `GET /api/v1/patients/search`, so only that handler changes.
- **Number of counters/devices.** Affects series setup only.
- **WhatsApp provider.** Isolated behind `lib/whatsapp/provider.ts`; the queue table and contract do not change.
- **Printer models.** Silent printing may require the Tauri wrapper.
