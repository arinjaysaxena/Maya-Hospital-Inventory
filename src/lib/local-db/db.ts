import Dexie, { type EntityTable } from "dexie";
import type { Command } from "@/lib/contracts/commands";

/**
 * Local IndexedDB copy for one counter PC. Rows mirror the Supabase tables
 * pulled through /api/v1/sync/pull; the outbox holds commands not yet confirmed.
 */

export type Row = { id: string; server_seq?: number } & Record<string, unknown>;

export type OutboxItem = {
  id: string; // = command id = record id
  seq: number;
  type: Command["type"];
  command: Command;
  status: "pending" | "sending" | "needs_attention";
  attempts: number;
  last_error?: string;
  created_at: string;
};

export type SyncState = {
  key: "main";
  cursor: number;
  last_push_at?: string;
  last_pull_at?: string;
  next_seq: number;
};

export type HeldBill = { id: string; held_at: string; held_by: string; draft: unknown };

class MayaLocalDb extends Dexie {
  salts!: EntityTable<Row, "id">;
  compositions!: EntityTable<Row, "id">;
  composition_salts!: EntityTable<Row, "id">;
  products!: EntityTable<Row, "id">;
  batches!: EntityTable<Row, "id">;
  stock_levels!: EntityTable<Row, "id">;
  stores!: EntityTable<Row, "id">;
  suppliers!: EntityTable<Row, "id">;
  settings!: EntityTable<Row, "id">;
  counters!: EntityTable<Row, "id">;
  invoice_series!: EntityTable<Row, "id">;
  users_public!: EntityTable<Row, "id">;
  packages!: EntityTable<Row, "id">;
  package_kit_items!: EntityTable<Row, "id">;
  tabs!: EntityTable<Row, "id">;
  tab_lines!: EntityTable<Row, "id">;
  invoices!: EntityTable<Row, "id">;
  patients_cache!: EntityTable<Row, "id">;
  held_bills!: EntityTable<HeldBill, "id">;
  outbox!: EntityTable<OutboxItem, "id">;
  sync_state!: EntityTable<SyncState, "key">;

  constructor() {
    super("maya-inventory");
    this.version(1).stores({
      salts: "id, name, *aliases",
      compositions: "id, form",
      composition_salts: "id, composition_id, salt_id",
      products: "id, name, composition_id, barcode, status, *aliases",
      batches: "id, product_id, [product_id+expiry], status",
      stock_levels: "id, [batch_id+store_id], store_id, batch_id",
      stores: "id",
      suppliers: "id, name",
      settings: "id",
      counters: "id, code",
      invoice_series: "id, counter_id, financial_year",
      users_public: "id",
      packages: "id",
      package_kit_items: "id, package_id",
      tabs: "id, status, store_id",
      tab_lines: "id, tab_id",
      invoices: "id, invoice_no, patient_ref, created_at",
      patients_cache: "id, uhid, phone",
      held_bills: "id, held_at",
      outbox: "id, seq, status",
      sync_state: "key",
    });
  }
}

let instance: MayaLocalDb | null = null;

/** Browser-only singleton. */
export function localDb(): MayaLocalDb {
  if (typeof window === "undefined") throw new Error("localDb() is browser-only");
  instance ??= new MayaLocalDb();
  return instance;
}
