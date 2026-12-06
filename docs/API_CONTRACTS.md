# API Contracts — v1

Base path: `/api/v1`. The zod schemas in [`src/lib/contracts/`](../src/lib/contracts/) are the
source of truth; this document describes them. Architecture: [ARCHITECTURE.md](./ARCHITECTURE.md).

## 0. Conventions

| Item | Rule |
|---|---|
| Auth | `Authorization: Bearer <supabase access token>` of the **acting** user |
| Device | `X-Device-Id: <uuid>` on every request; unknown/revoked device → `403` |
| IDs | UUID v4 generated on the device for every record it creates |
| Money | Integer **paise** (`₹33.60` → `3360`), field names end in `_paise` |
| GST rate | Basis points: `500` = 5%, `1200` = 12%, `1800` = 18% |
| Quantity | Integer smallest units (tablets, ml, pieces), field names end in `_units` |
| Dates | `expiry` as `YYYY-MM` (end of month implied); timestamps ISO-8601 with offset |
| Pagination | `?cursor=…&limit=…` → `{ items, next_cursor }` |
| Exports | Report endpoints accept `format=json|xlsx|pdf` |
| Online-only | Marked 🌐. Everything else is reachable through the offline outbox |
| Roles | P = pharmacist, S = storekeeper, A = admin, C = accountant/auditor |

**Error body (all endpoints)**

```json
{ "error": { "code": "mrp_exceeded", "message": "Line 2 price is above MRP", "details": { "line_id": "…" } } }
```

| HTTP | `code` examples |
|---|---|
| 400 | `invalid_request` (zod issues in `details`) |
| 401 | `unauthenticated` |
| 403 | `forbidden_role`, `device_revoked`, `device_pending_approval`, `discount_above_limit` |
| 404 | `not_found` |
| 409 | `conflict` (same id, different payload), `invoice_already_cancelled` |
| 422 | `mrp_exceeded`, `batch_expired`, `batch_quarantined`, `prescriber_required`, `return_window_passed` |
| 503 | `awaiting_configuration` (Supabase / WhatsApp not connected yet) |

---

## 1. Sync — the offline backbone

### `POST /sync/push` · P S A

Applies a batch of commands from the device outbox, in order.

```ts
// request
{
  device_id: uuid,
  commands: Command[]                // ≤ 50, ordered by seq
}

type Command = {
  id: uuid,                          // = primary key of the record created (idempotency key)
  type: CommandType,
  v: 1,                              // payload schema version
  seq: number,                       // per-device monotonic
  user_id: uuid,                     // acting user; must match the bearer token
  store_id: uuid,
  device_time: string,               // ISO; server stores its own received_at too
  payload: object                    // schema depends on type (section 2)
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

Rules: `duplicate` = same id and same payload hash → returns the original result. `conflict` = same id,
different payload. One command failing never rolls back the others.

### `GET /sync/pull?cursor=<n>&limit=<n>&store_id=<uuid>` · all roles

```ts
// response 200
{
  changes: Array<{ table: SyncTable, op: "upsert" | "delete", seq: number, row: object }>,
  next_cursor: number,
  has_more: boolean
}
```

`SyncTable` = `salts, compositions, composition_salts, products, batches, stores, stock_levels`
(filtered to `store_id`), `suppliers, packages, package_kit_items, counters, invoice_series, settings,
users_public, tabs, tab_lines` (open tabs for the store), `invoices` (this counter's last 30 days, for
returns and repeat bills). Cursor `0` = full bootstrap.

### `GET /sync/status` · all roles
`{ device_id, last_push_at, last_pull_at, server_cursor, pending_flags: number }`

---

## 2. Command types (payloads for `/sync/push`)

All payloads are validated by zod schemas in `src/lib/contracts/commands.ts`.

### Phase 1

| `type` | Roles | Creates / effect |
|---|---|---|
| `invoice.create` | P A | invoice + lines + payments + −stock movements + H1/NDPS register rows |
| `credit_note.create` | P A | credit note + lines + +stock movements to the **same batch** |
| `shift.open` | P A | shift row with opening cash |
| `shift.close` | P A | counted cash per mode, variance, note; queues owner summary |
| `grn.create` | S A | goods receipt + lines + new batches + +stock movements |
| `product.quick_add` | S A | product with `status='provisional'` linked to an existing composition; admin reviews |
| `patient.walkin` | P A | walk-in patient (name, phone) matched to hospital list later |

**`invoice.create`**

```ts
{
  invoice_id: uuid,
  invoice_no: string,                       // "C1/26-27/00042"
  series_id: uuid, counter_id: uuid,
  invoice_time: string,                     // device time
  patient: { uhid?: string, walkin_id?: uuid, name: string, phone?: string, address?: string },
  doctor?: { name: string, reg_no?: string },
  prescriber?: { name: string, reg_no: string },   // required if any line is H1 / X / NDPS
  lines: Array<{
    line_id: uuid,
    product_id: uuid,
    requested_product_id?: uuid,            // original medicine asked for, when substituted
    batch_id: uuid,
    qty_units: number,
    pack_size: number,
    mrp_paise: number,                      // per pack, GST-inclusive, from batch
    discount_paise: number,
    taxable_paise: number,
    gst_rate_bp: number,                    // from product, never typed
    cgst_paise: number, sgst_paise: number,
    line_total_paise: number
  }>,
  totals: {
    gross_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise,
    round_off_paise,                        // may be negative
    payable_paise
  },
  payments: Array<{ payment_id: uuid, mode: "cash" | "upi" | "card", amount_paise: number, reference?: string }>,
  cash_tendered_paise?: number,
  whatsapp_consent: boolean
}
```

Server checks: role, user discount limit, `Σ payments = payable`, `cgst + sgst = tax` per line,
price ≤ MRP, prescriber present for scheduled drugs, number belongs to the device's counter series.
Stock going negative or batch now expired → stored with `flags`, not rejected.

**`credit_note.create`**
```ts
{ credit_note_id, credit_note_no, invoice_id, reason: string,
  lines: [{ line_id, invoice_line_id, qty_units, refund_paise, taxable_paise, cgst_paise, sgst_paise }],
  refund: { mode: "cash" | "upi" | "card", amount_paise } }
```
Rejected with `return_window_passed` if the invoice is older than `settings.return_window_days`.

**`grn.create`**
```ts
{ grn_id, supplier_id, supplier_invoice_no, supplier_invoice_date, po_id?, store_id,
  lines: [{ line_id, product_id, batch: { batch_id, batch_no, expiry: "YYYY-MM", mrp_paise },
            qty_units, free_qty_units, purchase_rate_paise, discount_paise, gst_rate_bp }],
  totals: { taxable_paise, gst_paise, total_paise } }
```
A new batch is created when `(product_id, batch_no)` is new; otherwise the existing batch is reused and
`batch_id` is mapped server-side (returned in result).

**`product.quick_add`**
```ts
{ product_id, name, composition_id, manufacturer?, form, pack_size, unit, hsn, gst_rate_bp,
  schedule: "none" | "H" | "H1" | "X" | "NDPS", barcode? }
```

**`shift.open` / `shift.close`**
```ts
{ shift_id, counter_id, opening_cash_paise }
{ shift_id, counted: { cash_paise, upi_paise, card_paise }, note?: string }
```

### Phase 2

| `type` | Roles | Effect |
|---|---|---|
| `tab.open` | P A | tab for patient (UHID) + package, or for a department store |
| `tab.issue` | P A | tab lines + −stock movements (FEFO batches) |
| `tab.return` | P A | +stock movements, negative tab lines |
| `tab.close` | P A | locks tab, freezes summary |
| `transfer.request` / `transfer.issue` / `transfer.receive` | S A | store-to-store movements |
| `adjustment.create` | S A | adjustment; above threshold → `pending_approval`, no stock change yet |
| `stock_count.submit` | S A | count lines (expected vs counted) awaiting approval |
| `purchase_order.create` | S A | PO + lines |
| `whatsapp.queue` | P A | message request (e.g. bill PDF); sent by the server once online |

---

## 3. Device & session

| Method & path | Roles | Purpose |
|---|---|---|
| `POST /devices/register` | any logged-in | `{ device_id, name, user_agent }` → `{ status: "pending" \| "approved" }` |
| `GET /devices/me` | any | `{ device, counter, series[], store, revoked, wipe, local_key }` |
| 🌐 `GET /devices` | A | list with `last_sync_at`, stale flag (> 24 h) |
| 🌐 `POST /devices/{id}/approve` | A | bind to counter + store |
| 🌐 `POST /devices/{id}/revoke` | A | `{ wipe: boolean }` |
| `POST /auth/pin` | self | set/change own 4-digit PIN → stores hash; device caches hash |
| `GET /me` | any | `{ user, role, limits: { discount_pct, ... }, permissions[] }` |

---

## 4. Master data (🌐 online-only writes, admin)

Reads arrive through `/sync/pull`; these endpoints are for the admin screens.

| Method & path | Roles | Notes |
|---|---|---|
| `GET /salts?q=` · `POST /salts` · `PATCH /salts/{id}` | A (read: all) | name, aliases[] |
| `GET /compositions?salt_id=` · `POST` · `PATCH /{id}` | A | form, salts: [{salt_id, strength, unit}] |
| `GET /products?q=&status=` · `POST` · `PATCH /{id}` | A | GST/price/schedule changes write `audit_log` |
| `POST /products/{id}/approve` | A | provisional → active (quick-add review) |
| `GET /products/{id}/alternatives?store_id=` | all | `{ tier1[], tier2[], tier3[] }` (server copy of local logic, for admin views) |
| `PATCH /batches/{id}` | A | `status: active \| quarantined`, MRP correction with reason |
| `GET/POST/PATCH /suppliers` | A S(read) | name, gstin, drug_licence, contact, terms |
| `GET/POST/PATCH /stores` | A | name, type: main \| ot \| icu \| ward |
| `GET/POST/PATCH /counters` + `/invoice-series` | A | prefix, financial_year, next_number |
| `POST /imports/products` | A | multipart CSV/XLSX, `?dry_run=true` → `{ rows, errors[], to_create, to_update }` |
| `POST /imports/opening-stock` | A | same shape, posts `opening` movements |
| `POST /imports/nppa-ceiling` | A | loads ceiling prices used for purchase warnings |

## 5. Users, settings, approvals (🌐)

| Method & path | Roles | Notes |
|---|---|---|
| `GET /users` · `POST /users` · `PATCH /users/{id}` | A | role, discount_limit_pct, active |
| `GET /settings` · `PATCH /settings` | A (read: all) | `discount_limit_default_pct, return_window_days, adjustment_approval_paise, package_alert_pct_default, hospital {name, address, phone, gstin, drug_licences[], state_code}, invoice_footer` |
| `GET /approvals?type=adjustment\|stock_count\|product` | A | pending items |
| `POST /adjustments/{id}/approve` · `/reject` | A | approver ≠ creator enforced |
| `POST /stock-counts/{id}/approve` | A | posts variances as adjustments |
| `GET /alerts` | A S | negative stock, stale devices, expiring, rejected sync commands |

## 6. Billing (online helpers)

| Method & path | Roles | Notes |
|---|---|---|
| `GET /invoices?from=&to=&counter_id=&q=` | P A C | list |
| `GET /invoices/{id}` | P A C | full invoice with lines, payments, credit notes |
| `GET /invoices/{id}/pdf?size=a4\|80mm` | P A C | rendered from stored data |
| 🌐 `POST /invoices/{id}/cancel` | A | `{ reason }` → status `cancelled`, reversing movements; number kept |
| `GET /patients/search?q=` | P A | UHID / phone / name from reception records (`503 awaiting_configuration` until linked) |
| `GET /patients/{ref}/last-invoice` | P A | repeat bill |
| `GET /shifts?date=` · `GET /shifts/{id}` | P(own) A C | expected vs counted per mode |

## 7. Package tabs (Phase 2)

| Method & path | Roles | Notes |
|---|---|---|
| 🌐 `GET/POST/PATCH /packages` | A | name, price_paise, alert_pct, active, kit: [{product_id, qty_units}] |
| `GET /tabs?status=open&store_id=` | P A | |
| `GET /tabs/{id}` | P A C | lines + running `value_mrp_paise`, `value_cost_paise`, % of price |
| `GET /tabs/{id}/summary` | P A C | kit planned vs issued, value vs price, difference |

## 8. Stock (Phase 1 read, Phase 2 workflows)

| Method & path | Roles | Notes |
|---|---|---|
| `GET /stock?store_id=&product_id=` | all | per batch: qty_units, expiry, status |
| `GET /stock/movements?batch_id=&store_id=&from=&to=` | A S C | ledger with user, device, source |
| `GET /stock/low?store_id=` | A S | below reorder level |
| `GET /stock/expiring?days=30\|60\|90&store_id=` | A S | |
| `GET /purchase-orders?status=` · `POST /purchase-orders/draft-from-reorder` | A S | Phase 2 |
| `GET /transfers?status=` | A S | Phase 2 |
| `GET /goods-receipts?supplier_id=&from=&to=` | A S C | |
| `POST /debit-notes` 🌐 | A S | return to supplier |

## 9. Reports, registers, GST (read-only; `format=json|xlsx|pdf`; all accept `from, to, store_id`)

| Path | Roles |
|---|---|
| `GET /reports/daily-sales` (by mode, counter, pharmacist) | A C |
| `GET /reports/item-sales` (qty, value, margin per product / salt) | A C |
| `GET /reports/doctor-sales` | A C |
| `GET /reports/stock-position` | A C S |
| `GET /reports/expiry` | A C S |
| `GET /reports/movement-speed` (fast / slow / dead 90 d) | A C S |
| `GET /reports/purchases` (by supplier, pending POs, dues) | A C |
| `GET /reports/adjustments` | A C |
| `GET /reports/package-performance` (Phase 2) | A C |
| `GET /reports/abc-ved` (Phase 3) | A C |
| `GET /audit-log?table=&row_id=&user_id=` | A C |
| `GET /registers/h1` | A C |
| `GET /registers/narcotic?batch_id=` (running balance) | A C |
| `GET /gst/gstr1?period=YYYY-MM` → `{ b2c_summary[], hsn_summary[], documents }` | A C |

## 10. WhatsApp (Phase 2, server-side only)

| Method & path | Caller | Notes |
|---|---|---|
| `GET /whatsapp/messages?status=` | A | log: queued / sent / delivered / failed |
| `PATCH /settings/whatsapp-recipients` | A | numbers per message type |
| `POST /webhooks/whatsapp` | provider | delivery status; verified by provider signature |

## 11. System & cron

| Method & path | Caller | Notes |
|---|---|---|
| `GET /health` | anyone | `{ app: "ok", supabase: "connected" \| "awaiting_configuration", whatsapp: …, version }` — real checks only |
| `GET /api/cron/whatsapp-dispatch` | Vercel Cron (each minute) | sends queued messages |
| `GET /api/cron/daily-digest` | Vercel Cron 21:00 IST | sales summary, low-stock list |
| `GET /api/cron/expiry` | Vercel Cron 00:05 IST | quarantines expired batches, queues 90/60/30-day alerts |
| `GET /api/cron/stale-devices` | Vercel Cron hourly | flags devices not synced for 24 h |

Cron routes require `Authorization: Bearer $CRON_SECRET` and are not under `/v1` (not a client contract).
