import { test } from "node:test";
import assert from "node:assert/strict";
import * as act from "./actions.ts";
import { createSeed } from "./seed.ts";
import { istDay } from "../domain/dates.ts";
import type { DemoState } from "./types.ts";

const NOW = new Date("2027-01-02T06:30:00Z");
const fresh = () => createSeed(NOW);
const today = istDay(NOW);
const left = (s: DemoState, batchId: string) => act.batchStock(s, act.stockMap(s), batchId, act.MAIN);

function bill(s: DemoState, productId: string, qty: number, extra: Partial<act.BillInput> = {}) {
  const batch = act.fefo(s, act.stockMap(s), productId, today)[0];
  const product = s.products.find((p) => p.id === productId)!;
  const line = act.priceLine(product, batch, qty, 0);
  return act.createInvoice(s, NOW, {
    patient: { name: "Test", address: "Somewhere" },
    lines: [{ productId, batchId: batch.id, qty, discountBp: 0 }],
    payments: [{ mode: "cash", amountPaise: Math.round(line.lineTotalPaise / 100) * 100 }],
    ...extra,
  });
}

test("seed works at any time of day, month end and year change, with no negative stock", () => {
  for (const at of ["2027-01-02T06:30:00Z", "2027-01-01T18:31:00Z", "2027-03-31T18:35:00Z", "2027-04-05T10:00:00Z", "2028-02-29T17:00:00Z"]) {
    const s = createSeed(new Date(at));
    for (const [k, qty] of act.stockMap(s)) assert.ok(qty >= 0, `${at} ${k} ${qty}`);
    assert.ok(s.invoices.length > 60);
    assert.ok(s.invoices.some((i) => istDay(i.at) === istDay(new Date(at))));
    assert.equal(new Set(s.invoices.map((i) => i.no)).size, s.invoices.length);
    for (const i of s.invoices) {
      assert.ok(i.at <= at.replace("Z", ".000Z"));
      assert.equal(i.payments.reduce((n, p) => n + p.amountPaise, 0), i.totals.payablePaise);
    }
    assert.equal(s.adjustments.filter((a) => a.status === "pending").length, 2);
  }
});

test("a bill lowers stock, a return and a cancellation put it back", () => {
  const s = fresh();
  const inv = bill(s, "p1", 15);
  const { batchId, id, lineTotalPaise } = inv.lines[0];
  const after = left(s, batchId);
  const a = act.createCreditNote(s, NOW, { invoiceId: inv.id, reason: "Not needed", mode: "cash", lines: [{ lineId: id, qty: 7 }] });
  const b = act.createCreditNote(s, NOW, { invoiceId: inv.id, reason: "Not needed", mode: "cash", lines: [{ lineId: id, qty: 8 }] });
  assert.equal(left(s, batchId), after + 15);
  assert.equal(a.refundPaise + b.refundPaise, lineTotalPaise);
  assert.throws(() => act.createCreditNote(s, NOW, { invoiceId: inv.id, reason: "Again", mode: "cash", lines: [{ lineId: id, qty: 1 }] }), /Only 0/);
  assert.throws(() => act.cancelInvoice(s, NOW, inv.id, "Mistake"), /return against it/);

  const other = bill(s, "p1", 10);
  const before = left(s, other.lines[0].batchId);
  act.cancelInvoice(s, NOW, other.id, "Mistake");
  assert.equal(left(s, other.lines[0].batchId), before + 10);
});

test("billing rules: prescriber, expiry, quarantine, stock, discount, role, payment", () => {
  const s = fresh();
  assert.throws(() => bill(s, "p11", 10), /Schedule H1/);
  const sell = (batchId: string, qty: number, discountBp = 0) => act.createInvoice(s, NOW, {
    patient: { name: "Test" }, payments: [],
    lines: [{ productId: s.batches.find((b) => b.id === batchId)!.productId, batchId, qty, discountBp }],
  });
  const count = s.invoices.length;
  assert.throws(() => sell("bx1", 1), /expired/);
  assert.throws(() => sell("bx2", 1), /quarantined/);
  assert.throws(() => sell("b1b", 99999), /only \d+ left/);
  assert.throws(() => sell("b1b", 15, 5000), /discount limit/);
  assert.throws(() => sell("b1b", 15), /add up/);
  s.currentStaffId = "u-acct";
  assert.throws(() => bill(s, "p1", 1), /cannot do this/);
  assert.equal(s.invoices.length, count);
});

test("purchases add packs and free packs; duplicates and bad prices are refused", () => {
  const s = fresh();
  const line = { productId: "p1", batchNo: "new1", expiry: "2029-01", packs: 10, freePacks: 1, ratePaise: 2000, mrpPaise: 3360 };
  const input = { supplierId: "s1", invoiceNo: "inv-9", invoiceDate: today, lines: [line] };
  const grn = act.createGrn(s, NOW, input);
  assert.equal(left(s, grn.lines[0].batchId), 165);
  assert.equal(grn.totalPaise, 21000);
  assert.throws(() => act.createGrn(s, NOW, input), /already entered/);
  assert.throws(() => act.createGrn(s, NOW, { ...input, invoiceNo: "x", lines: [{ ...line, ratePaise: 9999 }] }), /above MRP/);
  assert.throws(() => act.createGrn(s, NOW, { ...input, invoiceNo: "x", lines: [{ ...line, expiry: "2026-12" }] }), /expired/);
});

test("large adjustments wait for someone else to approve", () => {
  const s = fresh();
  const before = left(s, "b30b");
  const adj = act.createAdjustment(s, NOW, { batchId: "b30b", storeId: act.MAIN, qty: -14, reason: "Theft", note: "" });
  assert.equal(adj.status, "pending");
  assert.equal(left(s, "b30b"), before);
  assert.throws(() => act.decideAdjustment(s, NOW, adj.id, true), /your own/);
  const waiting = s.adjustments.find((a) => a.status === "pending" && a.batchId === "b30b" && a.by === "u-store")!;
  act.decideAdjustment(s, NOW, waiting.id, true);
  assert.equal(left(s, "b30b"), before - 15);
});

test("tab issue spans batches, returns are capped, closed tabs are locked", () => {
  const s = fresh();
  const first = act.fefo(s, act.stockMap(s), "p26", today)[0];
  const tab = act.openTab(s, NOW, { patient: { name: "T", uhid: "Z1" }, packageId: "k1", doctor: "", ward: "" });
  act.issueToTab(s, NOW, tab.id, [{ productId: "p26", qty: left(s, first.id) + 1 }]);
  assert.equal(tab.lines.length, 2);
  assert.equal(left(s, first.id), 0);
  act.returnFromTab(s, NOW, tab.id, first.id, 1);
  assert.equal(left(s, first.id), 1);
  assert.throws(() => act.returnFromTab(s, NOW, tab.id, first.id, 99999), /from 1 to/);
  act.closeTab(s, NOW, tab.id);
  assert.throws(() => act.issueToTab(s, NOW, tab.id, [{ productId: "p26", qty: 1 }]), /closed/);
});

test("closing a shift with a difference needs a note", () => {
  const s = fresh();
  const exp = act.expectedTakings(s, act.openShift(s)!, NOW.toISOString());
  assert.throws(() => act.closeShift(s, NOW, { ...exp, cash: exp.cash + 1 }, ""), /note/);
  act.closeShift(s, NOW, exp, "");
  assert.equal(act.openShift(s), undefined);
});
