-- Maya Hospital Pharmacy & Inventory — core schema
-- Conventions: device-generated UUID primary keys, money in paise (bigint),
-- GST in basis points, quantities in smallest units. See docs/ARCHITECTURE.md.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ───────────────────────── Sync cursor ─────────────────────────
create sequence if not exists sync_seq;

create or replace function set_server_seq() returns trigger
language plpgsql as $$
begin
  new.server_seq := nextval('sync_seq');
  return new;
end $$;

-- ───────────────────────── Enums ─────────────────────────
create type app_role        as enum ('pharmacist', 'storekeeper', 'admin', 'accountant');
create type drug_schedule   as enum ('none', 'H', 'H1', 'X', 'NDPS');
create type product_status  as enum ('active', 'provisional', 'inactive');
create type batch_status    as enum ('active', 'quarantined');
create type store_type      as enum ('main', 'ot', 'icu', 'ward');
create type movement_type   as enum ('opening', 'purchase', 'sale', 'sale_return', 'sale_cancel',
                                     'tab_issue', 'tab_return', 'transfer_out', 'transfer_in',
                                     'adjustment', 'supplier_return');
create type invoice_status  as enum ('active', 'cancelled');
create type payment_mode    as enum ('cash', 'upi', 'card');
create type tab_status      as enum ('open', 'closed');
create type approval_status as enum ('pending_approval', 'approved', 'rejected', 'posted');
create type doc_status      as enum ('draft', 'open', 'partial', 'closed', 'cancelled');
create type message_status  as enum ('queued', 'sent', 'delivered', 'failed');

-- ───────────────────────── People, places, devices ─────────────────────────
create table stores (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  type store_type not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  device_id uuid,
  server_seq bigint
);

create table users (
  id uuid primary key references auth.users(id),
  name text not null,
  role app_role not null,
  pin_hash text,
  discount_limit_bp integer not null default 0 check (discount_limit_bp between 0 and 10000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  device_id uuid,
  server_seq bigint
);

create table counters (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- "C1"
  store_id uuid not null references stores(id),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table devices (
  id uuid primary key,                       -- generated on the PC at first run
  name text not null,
  counter_id uuid unique references counters(id),   -- one device per counter at a time
  store_id uuid references stores(id),
  approved boolean not null default false,
  revoked boolean not null default false,
  wipe_requested boolean not null default false,
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table invoice_series (
  id uuid primary key default gen_random_uuid(),
  counter_id uuid not null references counters(id),
  kind text not null default 'invoice' check (kind in ('invoice', 'credit_note')),
  prefix text not null,                      -- "C1" or "C1-CN"
  financial_year text not null,              -- "26-27"
  next_number integer not null default 1,
  unique (counter_id, kind, financial_year),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

-- ───────────────────────── Medicine master ─────────────────────────
create table salts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  aliases text[] not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table compositions (
  id uuid primary key default gen_random_uuid(),
  form text not null,                        -- tablet, syrup, injection …
  strength_text text not null,               -- "Amoxicillin 500 mg + Clavulanic acid 125 mg"
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table composition_salts (
  id uuid primary key default gen_random_uuid(),
  composition_id uuid not null references compositions(id),
  salt_id uuid not null references salts(id),
  strength numeric not null,
  unit text not null,
  unique (composition_id, salt_id),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  aliases text[] not null default '{}',
  composition_id uuid not null references compositions(id),
  manufacturer text,
  form text not null,
  pack_size integer not null check (pack_size > 0),
  unit text not null,                        -- tablet, ml, piece
  hsn text not null check (hsn ~ '^\d{4,8}$'),
  gst_rate_bp integer not null check (gst_rate_bp between 0 and 2800),
  schedule drug_schedule not null default 'none',
  barcode text,
  is_jan_aushadhi boolean not null default false,
  vital_class text check (vital_class in ('V', 'E', 'D')),
  status product_status not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);
create index products_name_trgm on products using gin (name gin_trgm_ops);
create index products_composition on products (composition_id);
create unique index products_barcode on products (barcode) where barcode is not null;

create table product_store_settings (        -- reorder levels per store
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id),
  store_id uuid not null references stores(id),
  min_units integer not null default 0,
  reorder_qty_units integer not null default 0,
  critical boolean not null default false,
  unique (product_id, store_id),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table nppa_ceiling_prices (
  id uuid primary key default gen_random_uuid(),
  composition_id uuid not null references compositions(id),
  ceiling_paise_per_unit bigint not null,
  effective_from date not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid
);

create table batches (
  id uuid primary key,
  product_id uuid not null references products(id),
  batch_no text not null,
  expiry date not null,                      -- last day of the expiry month
  mrp_paise bigint not null check (mrp_paise >= 0),   -- per pack, GST-inclusive
  purchase_rate_paise bigint not null check (purchase_rate_paise >= 0),
  status batch_status not null default 'active',
  unique (product_id, batch_no),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id),
  server_seq bigint
);
create index batches_fefo on batches (product_id, expiry);

-- ───────────────────────── Stock ledger ─────────────────────────
create table stock_movements (
  id uuid primary key,
  batch_id uuid not null references batches(id),
  store_id uuid not null references stores(id),
  qty_units integer not null check (qty_units <> 0),  -- + in, − out
  type movement_type not null,
  source_table text not null,
  source_id uuid not null,
  device_time timestamptz,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);
create index stock_movements_batch_store on stock_movements (batch_id, store_id);
create index stock_movements_source on stock_movements (source_table, source_id);

-- Maintained by trigger so it carries a server_seq and can sync to counters.
create table stock_levels (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references batches(id),
  store_id uuid not null references stores(id),
  qty_units integer not null default 0,
  negative_flagged boolean generated always as (qty_units < 0) stored,
  updated_at timestamptz not null default now(),
  server_seq bigint,
  unique (batch_id, store_id)
);

create or replace function apply_stock_movement() returns trigger
language plpgsql as $$
begin
  insert into stock_levels (batch_id, store_id, qty_units, updated_at)
  values (new.batch_id, new.store_id, new.qty_units, now())
  on conflict (batch_id, store_id)
  do update set qty_units = stock_levels.qty_units + excluded.qty_units,
                updated_at = now();
  return new;
end $$;

create trigger stock_movements_apply after insert on stock_movements
  for each row execute function apply_stock_movement();

-- Audit check: recompute stock straight from the ledger.
create view stock_levels_from_ledger as
  select batch_id, store_id, sum(qty_units)::integer as qty_units
  from stock_movements group by batch_id, store_id;

-- ───────────────────────── Suppliers & purchasing ─────────────────────────
create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  drug_licence text,
  contact jsonb not null default '{}',
  payment_terms_days integer,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table purchase_orders (
  id uuid primary key,
  supplier_id uuid not null references suppliers(id),
  store_id uuid not null references stores(id),
  status doc_status not null default 'open',
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table po_lines (
  id uuid primary key,
  po_id uuid not null references purchase_orders(id),
  product_id uuid not null references products(id),
  qty_units integer not null check (qty_units > 0),
  received_units integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table goods_receipts (
  id uuid primary key,
  supplier_id uuid not null references suppliers(id),
  supplier_invoice_no text not null,
  supplier_invoice_date date not null,
  po_id uuid references purchase_orders(id),
  store_id uuid not null references stores(id),
  taxable_paise bigint not null,
  gst_paise bigint not null,
  total_paise bigint not null,
  device_time timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id),
  unique (supplier_id, supplier_invoice_no)
);

create table grn_lines (
  id uuid primary key,
  grn_id uuid not null references goods_receipts(id),
  product_id uuid not null references products(id),
  batch_id uuid not null references batches(id),
  qty_units integer not null check (qty_units > 0),
  free_qty_units integer not null default 0,
  purchase_rate_paise bigint not null,
  discount_paise bigint not null default 0,
  gst_rate_bp integer not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table debit_notes (
  id uuid primary key,
  supplier_id uuid not null references suppliers(id),
  store_id uuid not null references stores(id),
  reason text not null,
  lines jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

-- ───────────────────────── Billing ─────────────────────────
create table walkin_patients (
  id uuid primary key,
  name text not null,
  phone text,
  address text,
  matched_uhid text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table shifts (
  id uuid primary key,
  counter_id uuid not null references counters(id),
  opened_by uuid not null references users(id),
  opening_cash_paise bigint not null,
  closed_at timestamptz,
  counted jsonb,                             -- { cash_paise, upi_paise, card_paise }
  expected jsonb,
  variance_note text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table invoices (
  id uuid primary key,
  invoice_no text not null unique,
  series_id uuid not null references invoice_series(id),
  counter_id uuid not null references counters(id),
  store_id uuid not null references stores(id),
  shift_id uuid references shifts(id),
  patient_ref text,                          -- UHID from reception
  walkin_id uuid references walkin_patients(id),
  patient_name text not null,
  patient_phone text,
  patient_address text,
  doctor_name text,
  doctor_reg_no text,
  prescriber_name text,
  prescriber_reg_no text,
  gross_paise bigint not null,
  discount_paise bigint not null,
  taxable_paise bigint not null,
  cgst_paise bigint not null,
  sgst_paise bigint not null,
  round_off_paise bigint not null,
  payable_paise bigint not null,
  whatsapp_consent boolean not null default false,
  status invoice_status not null default 'active',
  cancel_reason text,
  cancelled_by uuid references users(id),
  cancelled_at timestamptz,
  flags text[] not null default '{}',
  device_time timestamptz not null,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id),
  server_seq bigint
);
create index invoices_counter_time on invoices (counter_id, device_time);

create table invoice_lines (
  id uuid primary key,
  invoice_id uuid not null references invoices(id),
  product_id uuid not null references products(id),
  requested_product_id uuid references products(id),
  batch_id uuid not null references batches(id),
  qty_units integer not null check (qty_units > 0),
  pack_size integer not null,
  mrp_paise bigint not null,
  discount_paise bigint not null,
  taxable_paise bigint not null,
  gst_rate_bp integer not null,
  cgst_paise bigint not null,
  sgst_paise bigint not null,
  line_total_paise bigint not null,
  check (taxable_paise + cgst_paise + sgst_paise = line_total_paise),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table payments (
  id uuid primary key,
  invoice_id uuid not null references invoices(id),
  mode payment_mode not null,
  amount_paise bigint not null,
  reference text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table credit_notes (
  id uuid primary key,
  credit_note_no text not null unique,
  invoice_id uuid not null references invoices(id),
  reason text not null,
  refund_mode payment_mode not null,
  refund_paise bigint not null,
  device_time timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id),
  server_seq bigint
);

create table credit_note_lines (
  id uuid primary key,
  credit_note_id uuid not null references credit_notes(id),
  invoice_line_id uuid not null references invoice_lines(id),
  qty_units integer not null check (qty_units > 0),
  refund_paise bigint not null,
  taxable_paise bigint not null,
  cgst_paise bigint not null,
  sgst_paise bigint not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

-- ───────────────────────── Legal registers ─────────────────────────
create table h1_register (
  id uuid primary key default gen_random_uuid(),
  invoice_line_id uuid not null unique references invoice_lines(id),
  prescriber text not null,
  reg_no text not null,
  patient_name text not null,
  patient_address text not null,
  product_id uuid not null references products(id),
  batch_id uuid not null references batches(id),
  qty_units integer not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table narcotic_register (               -- Schedule X and NDPS, running balance per batch
  id uuid primary key default gen_random_uuid(),
  invoice_line_id uuid unique references invoice_lines(id),
  stock_movement_id uuid not null unique references stock_movements(id),
  prescriber text,
  reg_no text,
  patient_name text,
  patient_address text,
  batch_id uuid not null references batches(id),
  qty_units integer not null,
  balance_after_units integer not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

-- ───────────────────────── Packages & tabs (phase 2) ─────────────────────────
create table packages (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  price_paise bigint not null,
  alert_pct integer not null default 80 check (alert_pct between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table package_kit_items (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references packages(id),
  product_id uuid not null references products(id),
  qty_units integer not null check (qty_units > 0),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid,
  server_seq bigint
);

create table tabs (
  id uuid primary key,
  patient_ref text,                          -- UHID, or null for a department tab
  department_store_id uuid references stores(id),
  issuing_store_id uuid not null references stores(id),
  package_id uuid references packages(id),
  doctor_name text,
  ward text,
  status tab_status not null default 'open',
  closed_at timestamptz,
  summary jsonb,
  alerted_threshold boolean not null default false,
  alerted_full boolean not null default false,
  check ((patient_ref is null) <> (department_store_id is null)),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id),
  server_seq bigint
);

create table tab_lines (
  id uuid primary key,
  tab_id uuid not null references tabs(id),
  product_id uuid not null references products(id),
  batch_id uuid not null references batches(id),
  qty_units integer not null check (qty_units <> 0),  -- negative = return
  value_mrp_paise bigint not null,
  value_cost_paise bigint not null,
  device_time timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id),
  server_seq bigint
);

-- ───────────────────────── Transfers, adjustments, counts ─────────────────────────
create table transfers (
  id uuid primary key,
  from_store_id uuid not null references stores(id),
  to_store_id uuid not null references stores(id),
  status text not null default 'requested' check (status in ('requested', 'issued', 'received', 'cancelled')),
  lines jsonb not null,
  issued_by uuid references users(id),
  received_by uuid references users(id),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table adjustments (
  id uuid primary key,
  batch_id uuid not null references batches(id),
  store_id uuid not null references stores(id),
  qty_units integer not null check (qty_units <> 0),
  reason text not null check (reason in ('damage', 'breakage', 'theft', 'count_correction', 'expiry', 'other')),
  note text,
  value_paise bigint not null,
  status approval_status not null default 'pending_approval',
  approved_by uuid references users(id),
  approved_at timestamptz,
  check (approved_by is null or approved_by <> created_by),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table stock_counts (
  id uuid primary key,
  store_id uuid not null references stores(id),
  rack text,
  status approval_status not null default 'pending_approval',
  approved_by uuid references users(id),
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

create table stock_count_lines (
  id uuid primary key,
  stock_count_id uuid not null references stock_counts(id),
  batch_id uuid not null references batches(id),
  expected_units integer not null,
  counted_units integer not null,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

-- ───────────────────────── Messaging, idempotency, audit ─────────────────────────
create table whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  to_phone text not null,
  template text not null,
  payload jsonb not null,
  status message_status not null default 'queued',
  provider_message_id text,
  error text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  device_id uuid references devices(id)
);

-- One row per command received from a device; makes /sync/push idempotent.
create table command_log (
  id uuid primary key,                       -- = command id = record id
  type text not null,
  payload_hash text not null,
  result jsonb not null,
  user_id uuid references users(id),
  device_id uuid references devices(id),
  device_time timestamptz,
  received_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id uuid,
  action text not null,                      -- create, update, cancel, approve …
  before jsonb,
  after jsonb,
  user_id uuid references users(id),
  device_id uuid references devices(id),
  device_time timestamptz,
  server_time timestamptz not null default now()
);

-- ───────────────────────── Sync triggers ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array[
    'stores','users','counters','devices','invoice_series','settings','salts','compositions',
    'composition_salts','products','product_store_settings','batches','stock_levels','suppliers',
    'invoices','credit_notes','packages','package_kit_items','tabs','tab_lines'
  ] loop
    execute format(
      'create trigger %1$s_server_seq before insert or update on %1$I
         for each row execute function set_server_seq()', t);
  end loop;
end $$;

-- ───────────────────────── Immutability (compliance) ─────────────────────────
create or replace function forbid_change() returns trigger
language plpgsql as $$
begin
  raise exception '% on % is not allowed: records can only be cancelled with a reason',
    tg_op, tg_table_name using errcode = 'P0001';
end $$;

do $$
declare t text;
begin
  -- never deleted, never edited
  foreach t in array array[
    'invoice_lines','payments','credit_notes','credit_note_lines','stock_movements',
    'h1_register','narcotic_register','audit_log','command_log','grn_lines'
  ] loop
    execute format(
      'create trigger %1$s_immutable before update or delete on %1$I
         for each row execute function forbid_change()', t);
  end loop;
  -- never deleted; limited updates guarded below
  foreach t in array array['invoices','goods_receipts','tabs','tab_lines','adjustments'] loop
    execute format(
      'create trigger %1$s_no_delete before delete on %1$I
         for each row execute function forbid_change()', t);
  end loop;
end $$;

-- Invoices: the only allowed change is cancellation (and server flags).
create or replace function guard_invoice_update() returns trigger
language plpgsql as $$
begin
  if old.status = 'cancelled' then
    raise exception 'invoice % is already cancelled', old.invoice_no using errcode = 'P0001';
  end if;
  if (to_jsonb(new) - array['status','cancel_reason','cancelled_by','cancelled_at','flags','server_seq'])
     <> (to_jsonb(old) - array['status','cancel_reason','cancelled_by','cancelled_at','flags','server_seq']) then
    raise exception 'invoices can only be cancelled, not edited' using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' and (new.cancel_reason is null or new.cancelled_by is null) then
    raise exception 'cancellation needs a reason and the admin who cancelled' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger invoices_guard_update before update on invoices
  for each row execute function guard_invoice_update();

-- ───────────────────────── Role helpers & RLS ─────────────────────────
create or replace function app_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from users where id = auth.uid() and active
$$;

-- Staff list without PIN hashes, for counters (owner-rights view; filtered to staff).
create view users_public as
  select id, name, role, discount_limit_bp, active, server_seq from users
  where app_role() is not null;
revoke all on users_public from anon;
grant select on users_public to authenticated;

do $$
declare t text;
begin
  -- Every table: RLS on; any active staff member may read.
  foreach t in array array[
    'stores','users','counters','devices','invoice_series','settings','salts','compositions',
    'composition_salts','products','product_store_settings','nppa_ceiling_prices','batches',
    'stock_movements','stock_levels','suppliers','purchase_orders','po_lines','goods_receipts',
    'grn_lines','debit_notes','walkin_patients','shifts','invoices','invoice_lines','payments',
    'credit_notes','credit_note_lines','h1_register','narcotic_register','packages',
    'package_kit_items','tabs','tab_lines','transfers','adjustments','stock_counts',
    'stock_count_lines','whatsapp_messages','command_log','audit_log'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy %1$s_read on %1$I for select to authenticated using (app_role() is not null)', t);
  end loop;

  -- Master data: admin may write directly (online-only admin screens).
  foreach t in array array[
    'stores','users','counters','devices','invoice_series','settings','salts','compositions',
    'composition_salts','products','product_store_settings','nppa_ceiling_prices','batches',
    'suppliers','packages','package_kit_items'
  ] loop
    execute format(
      'create policy %1$s_admin_write on %1$I for all to authenticated
         using (app_role() = ''admin'') with check (app_role() = ''admin'')', t);
  end loop;
  -- Transaction tables get no write policy: they are written only by
  -- SECURITY DEFINER command functions (apply_command), which check roles.
end $$;

-- Sensitive reads narrowed to admin/accountant.
drop policy audit_log_read on audit_log;
create policy audit_log_read on audit_log for select to authenticated
  using (app_role() in ('admin', 'accountant'));
drop policy users_read on users;
create policy users_read on users for select to authenticated
  using (id = auth.uid() or app_role() = 'admin');
