import { z } from "zod";
import { Id, IsoTime } from "./common";
import { Command } from "./commands";

export const SyncPushRequest = z.object({
  device_id: Id,
  commands: z.array(Command).min(1).max(50),
});
export type SyncPushRequest = z.infer<typeof SyncPushRequest>;

export const SyncFlag = z.enum([
  "negative_stock",
  "price_changed",
  "batch_expired_at_sync",
  "patient_unmatched",
]);

export const SyncResult = z.object({
  id: Id,
  status: z.enum(["applied", "applied_with_flags", "duplicate", "rejected", "conflict"]),
  server_seq: z.number().int().optional(),
  flags: z.array(SyncFlag).optional(),
  error: z.object({ code: z.string(), message: z.string() }).optional(),
});
export type SyncResult = z.infer<typeof SyncResult>;

export const SyncPushResponse = z.object({
  server_time: IsoTime,
  results: z.array(SyncResult),
});

export const SyncTable = z.enum([
  "salts",
  "compositions",
  "composition_salts",
  "products",
  "batches",
  "stores",
  "stock_levels",
  "suppliers",
  "packages",
  "package_kit_items",
  "counters",
  "invoice_series",
  "settings",
  "users_public",
  "tabs",
  "tab_lines",
  "invoices",
]);
export type SyncTable = z.infer<typeof SyncTable>;

export const SyncPullQuery = z.object({
  cursor: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(5000).default(1000),
  store_id: Id,
});

export const SyncPullResponse = z.object({
  changes: z.array(
    z.object({
      table: SyncTable,
      op: z.enum(["upsert", "delete"]),
      seq: z.number().int(),
      row: z.record(z.string(), z.unknown()),
    }),
  ),
  next_cursor: z.number().int(),
  has_more: z.boolean(),
});
export type SyncPullResponse = z.infer<typeof SyncPullResponse>;

export const HealthResponse = z.object({
  app: z.literal("ok"),
  supabase: z.enum(["connected", "unreachable", "awaiting_configuration"]),
  whatsapp: z.enum(["configured", "awaiting_configuration"]),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;
