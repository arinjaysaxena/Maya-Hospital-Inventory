/** The owner's daily update: what it contains and how it reads. No I/O here. */
import { z } from "zod";
import { daysToExpiry } from "../domain/dates.ts";
import { count, rupees } from "../domain/format.ts";

export const EXPIRY_DAYS = 30;

const n = z.number().int().nonnegative().max(1e12);
const paise = z.number().int().min(-1e12).max(1e12);
const name = z.string().min(1).max(200);

export const DailySummary = z.object({
  day: z.iso.date(),
  /** When the figures were read, ISO time. */
  asOf: z.iso.datetime(),
  demo: z.boolean(),
  bills: n,
  salesPaise: paise,
  modes: z.object({ cash: paise, upi: paise, card: paise }),
  returns: n,
  refundsPaise: paise,
  netPaise: paise,
  cancelled: n,
  cancelledPaise: paise,
  purchases: n,
  purchasesPaise: paise,
  low: z.array(z.object({ name, left: n, level: n })).max(5000),
  expiring: z.array(z.object({ name, batch: name, days: n, units: n })).max(5000),
  expiredBatches: n,
  pendingApprovals: n,
  packageAlerts: n,
});
export type DailySummary = z.infer<typeof DailySummary>;

export type DigestInput = {
  day: string;
  asOf: string;
  demo: boolean;
  /** Bills made that day. */
  invoices: { payablePaise: number; cancelled: boolean; payments: { mode: "cash" | "upi" | "card"; amountPaise: number }[] }[];
  /** Bills cancelled that day, whenever they were made. */
  cancelledPaise: number[];
  refundsPaise: number[];
  purchasesPaise: number[];
  products: { id: string; name: string; minUnits: number }[];
  /** `mainUnits` = main pharmacy only; `units` = every store. */
  batches: { productId: string; batchNo: string; expiryMonth: string; quarantined: boolean; mainUnits: number; units: number }[];
  pendingApprovals: number;
  tabs: { valuePaise: number; pricePaise: number; alertPct: number }[];
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function buildSummary(i: DigestInput): DailySummary {
  const live = i.invoices.filter((v) => !v.cancelled);
  const mode = (m: "cash" | "upi" | "card") =>
    sum(live.flatMap((v) => v.payments.filter((p) => p.mode === m).map((p) => p.amountPaise)));
  const salesPaise = sum(live.map((v) => v.payablePaise));
  const refundsPaise = sum(i.refundsPaise);
  const names = new Map(i.products.map((p) => [p.id, p.name]));

  const usable = new Map<string, number>();
  for (const b of i.batches) {
    if (!b.quarantined && daysToExpiry(b.expiryMonth, i.day) >= 0 && b.mainUnits > 0) {
      usable.set(b.productId, (usable.get(b.productId) ?? 0) + b.mainUnits);
    }
  }
  const stocked = i.batches.filter((b) => b.units > 0).map((b) => ({ ...b, days: daysToExpiry(b.expiryMonth, i.day) }));

  return {
    day: i.day, asOf: i.asOf, demo: i.demo,
    bills: live.length, salesPaise, modes: { cash: mode("cash"), upi: mode("upi"), card: mode("card") },
    returns: i.refundsPaise.length, refundsPaise, netPaise: salesPaise - refundsPaise,
    cancelled: i.cancelledPaise.length, cancelledPaise: sum(i.cancelledPaise),
    purchases: i.purchasesPaise.length, purchasesPaise: sum(i.purchasesPaise),
    low: i.products.map((p) => ({ name: p.name, left: usable.get(p.id) ?? 0, level: p.minUnits }))
      .filter((p) => p.left < p.level).sort((a, b) => a.left / a.level - b.left / b.level),
    expiring: stocked.filter((b) => b.days >= 0 && b.days <= EXPIRY_DAYS).sort((a, b) => a.days - b.days)
      .map((b) => ({ name: names.get(b.productId) ?? "Unknown medicine", batch: b.batchNo, days: b.days, units: b.units })),
    expiredBatches: stocked.filter((b) => b.days < 0).length,
    pendingApprovals: i.pendingApprovals,
    packageAlerts: i.tabs.filter((t) => t.valuePaise * 100 >= t.pricePaise * t.alertPct).length,
  };
}

/* ───────────── Wording ───────────── */

const ist = { timeZone: "Asia/Kolkata" } as const;
const dayText = (s: DailySummary) =>
  new Date(`${s.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { ...ist, weekday: "short", day: "numeric", month: "short", year: "numeric" });
const timeText = (s: DailySummary) => new Date(s.asOf).toLocaleTimeString("en-IN", { ...ist, hour: "numeric", minute: "2-digit" });
const outOf = (s: DailySummary) => s.low.filter((p) => p.left === 0).length;
const few = (items: string[], max = 5) =>
  items.length ? items.slice(0, max).join(", ") + (items.length > max ? ` and ${items.length - max} more` : "") : "none";
const daysText = (d: number) => (d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"}`);

/** Label and value for each line, shared by the preview and the email. */
export function summaryRows(s: DailySummary): [string, string][] {
  return [
    ["Net sales", rupees(s.netPaise)],
    ["Bills", count(s.bills)],
    ["Cash / UPI / card", `${rupees(s.modes.cash)} / ${rupees(s.modes.upi)} / ${rupees(s.modes.card)}`],
    ["Returns", `${s.returns} (${rupees(s.refundsPaise)})`],
    ["Cancelled bills", `${s.cancelled} (${rupees(s.cancelledPaise)})`],
    ["Purchases entered", `${s.purchases} (${rupees(s.purchasesPaise)})`],
    ["Low stock", `${s.low.length}, of which ${outOf(s)} out of stock`],
    [`Batches expiring in ${EXPIRY_DAYS} days`, count(s.expiring.length)],
    ["Expired batches still in stock", count(s.expiredBatches)],
    ["Adjustments waiting for approval", count(s.pendingApprovals)],
    ["Package tabs near or over limit", count(s.packageAlerts)],
  ];
}

/**
 * WhatsApp only lets a business start a chat with a template approved by Meta.
 * Create it in WhatsApp Manager with this exact name, language and body.
 */
export const WHATSAPP_TEMPLATE = {
  name: "pharmacy_daily_update",
  language: "en",
  category: "Utility",
  body: [
    "Maya Hospital Pharmacy update for {{1}}.",
    "",
    "Net sales: {{2}} from {{3}} bills",
    "Payments: {{4}}",
    "Returns and cancelled: {{5}}",
    "Purchases: {{6}}",
    "",
    "Low stock: {{7}}",
    `Expiring in ${EXPIRY_DAYS} days: {{8}}`,
    "Needs attention: {{9}}",
    "",
    "This is an automatic daily update.",
  ].join("\n"),
};

/** WhatsApp refuses line breaks, tabs, long runs of spaces and empty values. */
const clean = (v: string) => {
  const t = v.replace(/\s+/g, " ").trim() || "none";
  return t.length > 180 ? `${t.slice(0, 179)}…` : t;
};

export function templateValues(s: DailySummary): string[] {
  const attention = [
    s.pendingApprovals && `${s.pendingApprovals} approval${s.pendingApprovals > 1 ? "s" : ""} waiting`,
    s.expiredBatches && `${s.expiredBatches} expired batch${s.expiredBatches > 1 ? "es" : ""} in stock`,
    s.packageAlerts && `${s.packageAlerts} package tab${s.packageAlerts > 1 ? "s" : ""} near or over limit`,
  ].filter((v): v is string => Boolean(v));
  return [
    `${dayText(s)}, as of ${timeText(s)}${s.demo ? " (DEMO DATA, NOT REAL)" : ""}`,
    rupees(s.netPaise),
    count(s.bills),
    `cash ${rupees(s.modes.cash)}, UPI ${rupees(s.modes.upi)}, card ${rupees(s.modes.card)}`,
    `${s.returns} returned (${rupees(s.refundsPaise)}), ${s.cancelled} cancelled (${rupees(s.cancelledPaise)})`,
    `${s.purchases} entered (${rupees(s.purchasesPaise)})`,
    s.low.length ? `${s.low.length} medicines: ${few(s.low.map((p) => `${p.name} (${p.left || "out"})`), 4)}` : "none",
    s.expiring.length ? `${s.expiring.length} batches: ${few(s.expiring.map((b) => `${b.name} (${daysText(b.days)})`), 4)}` : "none",
    attention.length ? attention.join(", ") : "nothing today",
  ].map(clean);
}

export const whatsappText = (s: DailySummary) => {
  const values = templateValues(s);
  return WHATSAPP_TEMPLATE.body.replace(/\{\{(\d+)\}\}/g, (_, i) => values[Number(i) - 1]);
};

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function emailContent(s: DailySummary): { subject: string; text: string; html: string } {
  const title = `Pharmacy update, ${dayText(s)}`;
  const subject = `${s.demo ? "[DEMO] " : ""}${title}: ${rupees(s.netPaise)} net sales`;
  const note = `Figures as of ${timeText(s)}.${s.demo ? " Demo data, not real." : " Bills not yet synced from a counter are not included."}`;
  const low = s.low.slice(0, 25).map((p) => [p.name, p.left ? `${count(p.left)} left` : "Out of stock", `Level ${count(p.level)}`]);
  const expiring = s.expiring.slice(0, 25).map((b) => [b.name, `Batch ${b.batch}`, `${daysText(b.days)}, ${count(b.units)} units`]);
  const more = (all: unknown[]) => (all.length > 25 ? `and ${all.length - 25} more` : "");

  const text = [
    title, note, "", ...summaryRows(s).map(([k, v]) => `${k}: ${v}`),
    ...(low.length ? ["", "LOW STOCK", ...low.map((r) => r.join(" · ")), more(s.low)] : []),
    ...(expiring.length ? ["", "EXPIRING SOON", ...expiring.map((r) => r.join(" · ")), more(s.expiring)] : []),
  ].join("\n").trim();

  const cell = "padding:10px 0;border-bottom:1px solid #e8f1f8;font-size:14px;vertical-align:top;";
  const table = (rows: string[][]) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.map((r) =>
      `<tr>${r.map((c, i) => `<td style="${cell}${i === r.length - 1 ? "text-align:right;color:#12314e;font-weight:600;" : i ? "padding-left:12px;color:#50677d;" : "color:#50677d;"}">${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;
  const list = (heading: string, rows: string[][], rest: string) => rows.length
    ? `<h2 style="margin:28px 0 4px;font-size:17px;font-weight:600;color:#123f7a;">${esc(heading)}</h2>${table(rows)}${rest ? `<p style="font-size:13px;color:#50677d;">${esc(rest)}</p>` : ""}` : "";
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px 12px;background:#f5faff;font-family:Montserrat,Segoe UI,Arial,sans-serif;">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;">
<div style="padding:24px 28px;background:#123f7a;color:#ffffff;"><div style="font-family:Cinzel,Georgia,serif;font-size:20px;">Maya Hospital Pharmacy</div><div style="margin-top:4px;font-size:14px;color:#cfe5f7;">${esc(title)}</div></div>
<div style="padding:20px 28px 28px;">${s.demo ? `<p style="margin:0 0 12px;padding:10px 14px;border-radius:10px;background:#fff7e6;color:#985900;font-size:14px;">Demo data, not real.</p>` : ""}
${table(summaryRows(s))}${list("Low stock", low, more(s.low))}${list("Expiring soon", expiring, more(s.expiring))}
<p style="margin:24px 0 0;font-size:12px;color:#50677d;">${esc(note)}</p></div></div></body></html>`;
  return { subject, text, html };
}
