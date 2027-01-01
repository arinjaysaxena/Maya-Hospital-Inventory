import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSeed } from "../demo/seed.ts";
import { demoSummary } from "./from-demo.ts";
import { supabaseSummary } from "./from-supabase.ts";
import { runDigest, type Ledger } from "./run.ts";
import { channelStatus, send, whatsappNumber, type Channel } from "./send.ts";
import { buildSummary, DailySummary, emailContent, templateValues, WHATSAPP_TEMPLATE, whatsappText } from "./summary.ts";

const NOW = new Date("2027-01-02T15:30:00Z");
const demo = () => demoSummary(createSeed(NOW), NOW);
const empty = () => buildSummary({
  day: "2027-01-02", asOf: NOW.toISOString(), demo: false, invoices: [], cancelledPaise: [], refundsPaise: [],
  purchasesPaise: [], products: [], batches: [], pendingApprovals: 0, tabs: [],
});
const ENV = {
  OWNER_WHATSAPP_NUMBER: "+91 98000 00000", OWNER_EMAIL: "owner@example.com", GMAIL_USER: "a@example.com", GMAIL_APP_PASSWORD: "abcd efgh",
  WHATSAPP_PROVIDER: "meta", WHATSAPP_API_KEY: "token", WHATSAPP_PHONE_NUMBER_ID: "123",
};

test("figures: cancelled bills are left out, refunds are taken off, stock rules apply", () => {
  const s = buildSummary({
    day: "2027-01-02", asOf: NOW.toISOString(), demo: false,
    invoices: [
      { payablePaise: 10000, cancelled: false, payments: [{ mode: "cash", amountPaise: 4000 }, { mode: "upi", amountPaise: 6000 }] },
      { payablePaise: 5000, cancelled: true, payments: [{ mode: "card", amountPaise: 5000 }] },
    ],
    cancelledPaise: [5000], refundsPaise: [1500], purchasesPaise: [70000, 100],
    products: [{ id: "a", name: "A", minUnits: 10 }, { id: "b", name: "B", minUnits: 5 }, { id: "c", name: "C", minUnits: 0 }],
    batches: [
      { productId: "a", batchNo: "1", expiryMonth: "2026-12", quarantined: false, mainUnits: 50, units: 50 },
      { productId: "a", batchNo: "2", expiryMonth: "2027-01", quarantined: false, mainUnits: 4, units: 9 },
      { productId: "b", batchNo: "3", expiryMonth: "2028-01", quarantined: true, mainUnits: 50, units: 50 },
    ],
    pendingApprovals: 1, tabs: [{ valuePaise: 800, pricePaise: 1000, alertPct: 80 }, { valuePaise: 799, pricePaise: 1000, alertPct: 80 }],
  });
  assert.deepEqual([s.bills, s.salesPaise, s.netPaise, s.cancelled, s.purchasesPaise], [1, 10000, 8500, 1, 70100]);
  assert.deepEqual(s.modes, { cash: 4000, upi: 6000, card: 0 });
  assert.deepEqual(s.low, [{ name: "B", left: 0, level: 5 }, { name: "A", left: 4, level: 10 }]);
  assert.deepEqual(s.expiring, [{ name: "A", batch: "2", days: 29, units: 9 }]);
  assert.deepEqual([s.expiredBatches, s.packageAlerts], [1, 1]);
});

test("demo update is valid, and always says it is demo", () => {
  const s = demo();
  DailySummary.parse(s);
  assert.ok(s.bills > 0 && s.low.length > 0);
  assert.match(whatsappText(s), /DEMO DATA/);
  assert.match(emailContent(s).subject, /^\[DEMO\]/);
  assert.match(emailContent(s).html, /Demo data, not real/);
});

test("WhatsApp values follow Meta's rules, on a busy day and an empty one", () => {
  const holes = new Set(WHATSAPP_TEMPLATE.body.match(/\{\{\d+\}\}/g)).size;
  const busy = { ...demo(), low: Array.from({ length: 300 }, (_, i) => ({ name: `Long\n\tname    ${"x".repeat(60)} ${i}`, left: 0, level: 9 })) };
  for (const s of [busy, empty()]) {
    const v = templateValues(s);
    assert.equal(v.length, holes);
    for (const t of v) { assert.ok(t.length > 0); assert.doesNotMatch(t, /[\n\t\r]| {5}/); }
    assert.ok(whatsappText(s).length <= 1024, String(whatsappText(s).length));
  }
  assert.doesNotMatch(WHATSAPP_TEMPLATE.body, /^\{\{|\}\}$/);
});

test("the guide shows the same template as the code", () => {
  const guide = readFileSync(new URL("../../../docs/DAILY_UPDATE.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(guide.includes("```\n" + WHATSAPP_TEMPLATE.body + "\n```"));
  assert.ok(guide.includes(`\`${WHATSAPP_TEMPLATE.name}\``));
});

test("medicine names cannot inject HTML into the email", () => {
  const html = emailContent({ ...empty(), low: [{ name: "<img src=x onerror=alert(1)>", left: 1, level: 2 }] }).html;
  assert.doesNotMatch(html, /<img/);
});

test("numbers and configuration", () => {
  assert.equal(whatsappNumber("9800000000"), "919800000000");
  assert.equal(whatsappNumber("+91 98000-00000"), "919800000000");
  for (const bad of [undefined, "", "12345", "owner"]) assert.equal(whatsappNumber(bad), null);
  assert.deepEqual(channelStatus(ENV), { whatsapp: { ready: true, missing: [] }, email: { ready: true, missing: [] } });
  assert.deepEqual(channelStatus({ ...ENV, OWNER_EMAIL: "" }).email, { ready: false, missing: ["OWNER_EMAIL"] });
  assert.equal(channelStatus({ ...ENV, OWNER_EMAIL: "a@b.co, c@d.co" }).email.ready, false);
});

test("WhatsApp request goes to the owner with the template; refusals are errors", async () => {
  let call: { url: string; init: RequestInit } | undefined;
  const reply = (status: number, body: unknown) => (async (url: string, init: RequestInit) => { call = { url, init }; return Response.json(body, { status }); }) as typeof fetch;
  assert.equal(await send("whatsapp", demo(), ENV, reply(200, { messages: [{ id: "wamid.1" }] })), "wamid.1");
  const body = JSON.parse(String(call!.init.body));
  assert.match(call!.url, /\/123\/messages$/);
  assert.equal(body.to, "919800000000");
  assert.equal(body.template.components[0].parameters.length, 9);
  await assert.rejects(send("whatsapp", demo(), ENV, reply(400, { error: { code: 132001, message: "Template name does not exist" } })), /132001.*does not exist/);
  await assert.rejects(send("whatsapp", demo(), ENV, reply(200, {})), /refused/);
});

test("a repeated job never sends twice; only a failed channel is retried", async () => {
  const rows = new Map<string, string>();
  const ledger: Ledger = {
    async claim(d, c) { const k = d + c; if (rows.has(k) && rows.get(k) !== "failed") return false; rows.set(k, "sending"); return true; },
    async finish(d, c, r) { rows.set(d + c, "messageId" in r ? "sent" : "failed"); },
  };
  const sent: Channel[] = [];
  let broken = true;
  const deps = { ledger, ready: () => true, log: () => {}, send: async (c: Channel) => { if (c === "whatsapp" && broken) throw new Error("down"); sent.push(c); return "id"; } };
  assert.deepEqual(await runDigest(demo(), deps), { whatsapp: "failed", email: "sent" });
  broken = false;
  assert.deepEqual(await runDigest(demo(), deps), { whatsapp: "sent", email: "already_handled" });
  await Promise.all([runDigest(demo(), deps), runDigest(demo(), deps)]);
  assert.deepEqual(sent, ["email", "whatsapp"]);
  const lost = await runDigest(demo(), { ...deps, ledger: { ...ledger, claim: async () => { throw new Error("db"); } } });
  assert.deepEqual(lost, { whatsapp: "failed", email: "failed" });
  assert.equal(sent.length, 2);
});

test("database reader: pages through everything, and uses only columns that exist", async () => {
  const sql = ["20261206000001_core_schema.sql"].map((f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), "utf8")).join("\n");
  const columns = (t: string) => new RegExp(`create table ${t} \\(([\\s\\S]*?)\\n\\);`).exec(sql)![1];
  const has = (t: string, c: string) => assert.match(columns(t), new RegExp(`(^|\\n)\\s*${c}\\s`), `${t}.${c}`);
  const data: Record<string, unknown[]> = {
    invoices: Array.from({ length: 2300 }, () => ({ payable_paise: 100, status: "active", payments: [{ mode: "cash", amount_paise: 100 }] })),
    stores: [{ id: "m" }], products: [{ id: "p", name: "P" }], product_store_settings: [{ product_id: "p", store_id: "m", min_units: 10 }],
    batches: [{ id: "b", product_id: "p", batch_no: "B", expiry: "2027-01-31", status: "active" }],
    stock_levels: [{ batch_id: "b", store_id: "m", qty_units: 3 }, { batch_id: "b", store_id: "ot", qty_units: 50 }],
  };
  const db = { from: (t: string) => {
    let rows = data[t] ?? [];
    const q = {
      select(list: string) {
        for (const m of list.matchAll(/(\w+)\(([^)]*)\)/g)) m[2].split(", ").forEach((c) => has(m[1], c));
        list.replace(/\w+\([^)]*\),?\s*/g, "").split(", ").filter(Boolean).forEach((c) => has(t, c.trim().replace(/,$/, "")));
        return q;
      },
      eq(c: string, v: string) { has(t, c); if (v === "cancelled") rows = []; return q; },
      neq(c: string) { has(t, c); return q; }, gte(c: string) { has(t, c); return q; }, lt(c: string) { has(t, c); return q; }, order(c: string) { has(t, c); return q; },
      range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }),
    };
    return q;
  } };
  const s = await supabaseSummary(db as never, NOW);
  assert.equal(s.bills, 2300);
  assert.deepEqual(s.low, [{ name: "P", left: 3, level: 10 }]);
  assert.equal(s.expiring[0].units, 53);
  const broken = { from: () => { const q: Record<string, unknown> = {}; for (const k of ["select", "eq", "neq", "gte", "lt", "order"]) q[k] = () => q; q.range = async () => ({ data: null, error: { message: "nope" } }); return q; } };
  await assert.rejects(supabaseSummary(broken as never, NOW), /Could not read/);
});
