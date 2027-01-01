import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, istDay } from "../domain/dates.ts";
import { buildSummary, type DailySummary } from "./summary.ts";

type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
const PAGE = 1000;

/** Supabase returns at most 1,000 rows at a time; a missed page would understate the figures. */
async function all<T>(what: string, page: (from: number, to: number) => Page): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`Could not read ${what}: ${error.message}`);
    rows.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

/** Today's update from the real database. Needs a service-role client: no user is signed in. */
export async function supabaseSummary(db: SupabaseClient, now: Date): Promise<DailySummary> {
  const day = istDay(now);
  const from = `${day}T00:00:00+05:30`;
  const to = `${addDays(day, 1)}T00:00:00+05:30`;
  type Money = { payable_paise: number };

  const [invoices, cancelled, notes, grns, products, levels, batches, stores, stock, pending, tabs] = await Promise.all([
    all<Money & { status: string; payments: { mode: "cash" | "upi" | "card"; amount_paise: number }[] }>("bills", (a, b) =>
      db.from("invoices").select("payable_paise, status, payments(mode, amount_paise)").gte("device_time", from).lt("device_time", to).order("id").range(a, b)),
    all<Money>("cancelled bills", (a, b) =>
      db.from("invoices").select("payable_paise").eq("status", "cancelled").gte("cancelled_at", from).lt("cancelled_at", to).order("id").range(a, b)),
    all<{ refund_paise: number }>("returns", (a, b) =>
      db.from("credit_notes").select("refund_paise").gte("device_time", from).lt("device_time", to).order("id").range(a, b)),
    all<{ total_paise: number }>("purchases", (a, b) =>
      db.from("goods_receipts").select("total_paise").gte("created_at", from).lt("created_at", to).order("id").range(a, b)),
    all<{ id: string; name: string }>("medicines", (a, b) =>
      db.from("products").select("id, name").neq("status", "inactive").order("id").range(a, b)),
    all<{ product_id: string; store_id: string; min_units: number }>("reorder levels", (a, b) =>
      db.from("product_store_settings").select("product_id, store_id, min_units").order("id").range(a, b)),
    all<{ id: string; product_id: string; batch_no: string; expiry: string; status: string }>("batches", (a, b) =>
      db.from("batches").select("id, product_id, batch_no, expiry, status").order("id").range(a, b)),
    all<{ id: string }>("stores", (a, b) => db.from("stores").select("id").eq("type", "main").order("id").range(a, b)),
    all<{ batch_id: string; store_id: string; qty_units: number }>("stock", (a, b) =>
      db.from("stock_levels").select("batch_id, store_id, qty_units").neq("qty_units", 0).order("id").range(a, b)),
    all<{ id: string }>("approvals", (a, b) =>
      db.from("adjustments").select("id").eq("status", "pending_approval").order("id").range(a, b)),
    all<{ packages: { price_paise: number; alert_pct: number } | null; tab_lines: { value_mrp_paise: number }[] }>("package tabs", (a, b) =>
      db.from("tabs").select("packages(price_paise, alert_pct), tab_lines(value_mrp_paise)").eq("status", "open").order("id").range(a, b)),
  ]);

  const main = new Set(stores.map((s) => s.id));
  const minUnits = new Map<string, number>();
  for (const l of levels) if (main.has(l.store_id)) minUnits.set(l.product_id, (minUnits.get(l.product_id) ?? 0) + l.min_units);
  const units = new Map<string, { main: number; every: number }>();
  for (const r of stock) {
    const u = units.get(r.batch_id) ?? { main: 0, every: 0 };
    u.every += r.qty_units;
    if (main.has(r.store_id)) u.main += r.qty_units;
    units.set(r.batch_id, u);
  }

  return buildSummary({
    day, asOf: now.toISOString(), demo: false,
    invoices: invoices.map((i) => ({
      payablePaise: i.payable_paise, cancelled: i.status === "cancelled",
      payments: i.payments.map((p) => ({ mode: p.mode, amountPaise: p.amount_paise })),
    })),
    cancelledPaise: cancelled.map((i) => i.payable_paise),
    refundsPaise: notes.map((c) => c.refund_paise),
    purchasesPaise: grns.map((g) => g.total_paise),
    products: products.map((p) => ({ id: p.id, name: p.name, minUnits: minUnits.get(p.id) ?? 0 })),
    batches: batches.map((b) => ({
      productId: b.product_id, batchNo: b.batch_no, expiryMonth: b.expiry.slice(0, 7), quarantined: b.status === "quarantined",
      mainUnits: units.get(b.id)?.main ?? 0, units: units.get(b.id)?.every ?? 0,
    })),
    pendingApprovals: pending.length,
    tabs: tabs.flatMap((t) => (t.packages
      ? [{ valuePaise: t.tab_lines.reduce((n, l) => n + l.value_mrp_paise, 0), pricePaise: t.packages.price_paise, alertPct: t.packages.alert_pct }]
      : [])),
  });
}
