/**
 * Business rules for the dummy database. Every function edits the state it is
 * given and throws RuleError before changing anything if a rule is broken.
 * Stock only ever changes by adding a movement.
 */
import { addDays, daysToExpiry, istDay } from "../domain/dates.ts";
import { computeBill, computeLine } from "../domain/gst.ts";
import { financialYear, formatInvoiceNo } from "../domain/invoice-number.ts";
import type {
  Adjustment, Batch, CreditNote, DemoState, Grn, Invoice, InvoiceLine, MovementType,
  Patient, PayMode, Prescriber, Product, Shift, Staff, Tab,
} from "./types";

export const MAIN = "main";
export const PRESCRIBER_NEEDED = ["H1", "X", "NDPS"];

export class RuleError extends Error {}

const fail = (message: string): never => {
  throw new RuleError(message);
};
const newId = () => crypto.randomUUID();

function byId<T extends { id: string }>(rows: T[], id: string, what: string): T {
  return rows.find((r) => r.id === id) ?? fail(`${what} was not found`);
}

export const me = (s: DemoState): Staff => byId(s.staff, s.currentStaffId, "Staff member");

function allow(s: DemoState, ...roles: Staff["role"][]) {
  const user = me(s);
  if (!user.active) fail(`${user.name} is inactive`);
  if (user.role !== "admin" && !roles.includes(user.role)) {
    fail(`A${/^[aeiou]/.test(user.role) ? "n" : ""} ${user.role} cannot do this. Switch to another staff member.`);
  }
}

function log(s: DemoState, now: Date, action: string, detail: string) {
  s.audit.push({ id: newId(), at: now.toISOString(), by: s.currentStaffId, action, detail });
}

function move(s: DemoState, now: Date, batchId: string, storeId: string, qty: number, type: MovementType, ref: string) {
  s.movements.push({ id: newId(), batchId, storeId, qty, type, ref, at: now.toISOString(), by: s.currentStaffId });
}

/* ───────────── Reading stock ───────────── */

export type StockMap = Map<string, number>;
const stockKey = (batchId: string, storeId: string) => `${batchId}|${storeId}`;

/** Current stock = sum of movements. */
export function stockMap(s: DemoState): StockMap {
  const map: StockMap = new Map();
  for (const m of s.movements) {
    const k = stockKey(m.batchId, m.storeId);
    map.set(k, (map.get(k) ?? 0) + m.qty);
  }
  return map;
}

/** Stock of one batch, in one store or ("all") every store. */
export function batchStock(s: DemoState, stock: StockMap, batchId: string, storeId: string): number {
  if (storeId !== "all") return stock.get(stockKey(batchId, storeId)) ?? 0;
  return s.stores.reduce((sum, st) => sum + (stock.get(stockKey(batchId, st.id)) ?? 0), 0);
}

export const isExpired = (b: Batch, today: string) => daysToExpiry(b.expiry, today) < 0;
export const isSellable = (b: Batch, today: string) => !b.quarantined && !isExpired(b, today);

/** Batches that can be sold, nearest expiry first. */
export function fefo(s: DemoState, stock: StockMap, productId: string, today: string, storeId = MAIN): Batch[] {
  return s.batches
    .filter((b) => b.productId === productId && isSellable(b, today) && batchStock(s, stock, b.id, storeId) > 0)
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
}

export function sellableStock(s: DemoState, stock: StockMap, productId: string, today: string): number {
  return fefo(s, stock, productId, today).reduce((n, b) => n + batchStock(s, stock, b.id, MAIN), 0);
}

/** Same salt, strength and form first, then same salt only. */
export function alternatives(s: DemoState, stock: StockMap, p: Product, today: string) {
  return s.products
    .filter((o) => o.id !== p.id && o.salt === p.salt && sellableStock(s, stock, o.id, today) > 0)
    .map((product) => ({ product, same: product.strength === p.strength && product.form === p.form }))
    .sort((a, b) => Number(b.same) - Number(a.same));
}

/** Shared checks for taking stock out of a batch. */
function takeable(s: DemoState, stock: StockMap, batchId: string, qty: number, storeId: string, today: string) {
  const batch = byId(s.batches, batchId, "Batch");
  const name = byId(s.products, batch.productId, "Medicine").name;
  if (isExpired(batch, today)) fail(`${name}: batch ${batch.batchNo} has expired`);
  if (batch.quarantined) fail(`${name}: batch ${batch.batchNo} is quarantined`);
  if (!Number.isInteger(qty) || qty <= 0) fail(`${name}: enter a quantity`);
  const left = batchStock(s, stock, batchId, storeId);
  if (qty > left) fail(`${name}: only ${left} left in batch ${batch.batchNo}`);
  return batch;
}

/* ───────────── Billing ───────────── */

export type BillInput = {
  patient: Patient;
  doctor?: Prescriber;
  lines: { productId: string; batchId: string; qty: number; discountBp: number }[];
  payments: { mode: PayMode; amountPaise: number }[];
};

export function priceLine(product: Product, batch: Batch, qty: number, discountBp: number): Omit<InvoiceLine, "id"> {
  const base = { mrpPaisePerPack: batch.mrpPaise, packSize: product.packSize, qtyUnits: qty, gstRateBp: product.gstRateBp };
  const { grossPaise } = computeLine({ ...base, discountPaise: 0 });
  const totals = computeLine({ ...base, discountPaise: Math.round((grossPaise * discountBp) / 10000) });
  return {
    productId: product.id, batchId: batch.id, qty, packSize: product.packSize,
    mrpPaise: batch.mrpPaise, gstRateBp: product.gstRateBp, ...totals,
  };
}

export function createInvoice(s: DemoState, now: Date, input: BillInput): Invoice {
  allow(s, "pharmacist");
  if (!input.lines.length) fail("Add at least one medicine");
  if (!input.patient.name.trim()) fail("Enter the patient’s name");

  const today = istDay(now);
  const stock = stockMap(s);
  const wanted = new Map<string, number>();
  for (const l of input.lines) wanted.set(l.batchId, (wanted.get(l.batchId) ?? 0) + l.qty);
  for (const [batchId, qty] of wanted) takeable(s, stock, batchId, qty, MAIN, today);

  const limit = me(s).discountLimitBp;
  const lines: InvoiceLine[] = input.lines.map((l) => {
    const product = byId(s.products, l.productId, "Medicine");
    const batch = byId(s.batches, l.batchId, "Batch");
    if (batch.productId !== product.id) fail(`${product.name}: batch does not match the medicine`);
    if (l.discountBp < 0 || l.discountBp > limit) fail(`${product.name}: your discount limit is ${limit / 100}%`);
    if (PRESCRIBER_NEEDED.includes(product.schedule)) {
      if (!input.doctor?.name.trim() || !input.doctor.regNo?.trim() || !input.patient.address?.trim()) {
        fail(`${product.name} is Schedule ${product.schedule}: enter the prescriber, registration number and patient address`);
      }
    }
    return { id: newId(), ...priceLine(product, batch, l.qty, l.discountBp) };
  });

  const totals = computeBill(lines);
  const payments = input.payments.filter((p) => p.amountPaise > 0);
  if (payments.reduce((n, p) => n + p.amountPaise, 0) !== totals.payablePaise) fail("Payments must add up to the bill total");

  const fy = financialYear(now);
  const n = (s.series[fy] ?? 0) + 1;
  s.series[fy] = n;
  const invoice: Invoice = {
    id: newId(), no: formatInvoiceNo("C1", fy, n), at: now.toISOString(), by: s.currentStaffId,
    patient: input.patient, doctor: input.doctor?.name.trim() ? input.doctor : undefined, lines, totals, payments,
  };
  s.invoices.push(invoice);
  for (const l of lines) move(s, now, l.batchId, MAIN, -l.qty, "sale", invoice.no);
  log(s, now, "Bill created", `${invoice.no} · ${invoice.patient.name}`);
  return invoice;
}

export function returnedQty(s: DemoState, invoiceLineId: string): number {
  return s.creditNotes.flatMap((c) => c.lines).reduce((n, l) => (l.invoiceLineId === invoiceLineId ? n + l.qty : n), 0);
}

export function createCreditNote(
  s: DemoState, now: Date,
  input: { invoiceId: string; reason: string; mode: PayMode; lines: { lineId: string; qty: number }[] },
): CreditNote {
  allow(s, "pharmacist");
  const invoice = byId(s.invoices, input.invoiceId, "Bill");
  if (invoice.cancelled) fail("This bill is cancelled");
  if (input.reason.trim().length < 3) fail("Enter a reason for the return");
  if (addDays(istDay(invoice.at), s.settings.returnWindowDays) < istDay(now)) {
    fail(`The ${s.settings.returnWindowDays}-day return window has passed`);
  }
  const wanted = input.lines.filter((l) => l.qty > 0);
  if (!wanted.length) fail("Enter a quantity to return");

  const lines = wanted.map(({ lineId, qty }) => {
    const line = byId(invoice.lines, lineId, "Bill line");
    const before = returnedQty(s, lineId);
    if (qty > line.qty - before) fail(`Only ${line.qty - before} can be returned on this line`);
    // Cumulative shares, so returning in parts never refunds more than was paid.
    const share = (paise: number) =>
      Math.round((paise * (before + qty)) / line.qty) - Math.round((paise * before) / line.qty);
    const refundPaise = share(line.lineTotalPaise);
    const taxablePaise = share(line.taxablePaise);
    const cgstPaise = Math.floor((refundPaise - taxablePaise) / 2);
    return { invoiceLineId: lineId, qty, refundPaise, taxablePaise, cgstPaise, sgstPaise: refundPaise - taxablePaise - cgstPaise };
  });

  const fy = `CN ${financialYear(now)}`;
  const n = (s.series[fy] ?? 0) + 1;
  s.series[fy] = n;
  const note: CreditNote = {
    id: newId(), no: formatInvoiceNo("C1-CN", financialYear(now), n), invoiceId: invoice.id, at: now.toISOString(),
    by: s.currentStaffId, reason: input.reason.trim(), mode: input.mode,
    refundPaise: lines.reduce((sum, l) => sum + l.refundPaise, 0), lines,
  };
  s.creditNotes.push(note);
  for (const l of lines) {
    move(s, now, byId(invoice.lines, l.invoiceLineId, "Bill line").batchId, MAIN, l.qty, "sale_return", note.no);
  }
  log(s, now, "Return", `${note.no} against ${invoice.no} · ${note.reason}`);
  return note;
}

export function cancelInvoice(s: DemoState, now: Date, invoiceId: string, reason: string) {
  allow(s);
  const invoice = byId(s.invoices, invoiceId, "Bill");
  if (invoice.cancelled) fail("This bill is already cancelled");
  if (s.creditNotes.some((c) => c.invoiceId === invoiceId)) fail("This bill has a return against it, so it cannot be cancelled");
  if (reason.trim().length < 3) fail("Enter a reason for cancelling");
  invoice.cancelled = { reason: reason.trim(), at: now.toISOString(), by: s.currentStaffId };
  for (const l of invoice.lines) move(s, now, l.batchId, MAIN, l.qty, "sale_cancel", invoice.no);
  log(s, now, "Bill cancelled", `${invoice.no} · ${reason.trim()}`);
}

/* ───────────── Shifts ───────────── */

export const openShift = (s: DemoState) => s.shifts.find((x) => !x.closed);

/** What should be in the drawer: opening cash + takings − refunds, by mode. */
export function expectedTakings(s: DemoState, shift: Shift, until: string): Record<PayMode, number> {
  const out = { cash: shift.openingPaise, upi: 0, card: 0 };
  const inShift = (at: string) => at >= shift.openedAt && at <= until;
  for (const i of s.invoices) {
    if (inShift(i.at) && !i.cancelled) for (const p of i.payments) out[p.mode] += p.amountPaise;
    // A bill from an earlier shift cancelled now is paid back from this drawer.
    if (i.cancelled && !inShift(i.at) && inShift(i.cancelled.at)) for (const p of i.payments) out[p.mode] -= p.amountPaise;
  }
  for (const c of s.creditNotes) if (inShift(c.at)) out[c.mode] -= c.refundPaise;
  return out;
}

export function startShift(s: DemoState, now: Date, openingPaise: number) {
  allow(s, "pharmacist");
  if (openShift(s)) fail("A shift is already open on this counter");
  s.shifts.push({ id: newId(), openedAt: now.toISOString(), by: s.currentStaffId, openingPaise });
  log(s, now, "Shift opened", "Counter C1");
}

export function closeShift(s: DemoState, now: Date, counted: Record<PayMode, number>, note: string) {
  allow(s, "pharmacist");
  const shift = openShift(s) ?? fail("No shift is open");
  const expected = expectedTakings(s, shift, now.toISOString());
  const differs = (["cash", "upi", "card"] as const).some((m) => counted[m] !== expected[m]);
  if (differs && !note.trim()) fail("The count does not match. Add a note explaining the difference.");
  shift.closed = { at: now.toISOString(), counted, expected, note: note.trim() };
  log(s, now, "Shift closed", "Counter C1");
}

/* ───────────── Purchases ───────────── */

export type GrnInput = {
  supplierId: string;
  invoiceNo: string;
  invoiceDate: string;
  lines: {
    productId: string; batchNo: string; expiry: string; packs: number; freePacks: number;
    ratePaise: number; mrpPaise: number;
  }[];
};

export function createGrn(s: DemoState, now: Date, input: GrnInput): Grn {
  allow(s, "storekeeper");
  const supplier = byId(s.suppliers, input.supplierId, "Supplier");
  const invoiceNo = input.invoiceNo.trim().toUpperCase();
  const today = istDay(now);
  if (!invoiceNo) fail("Enter the supplier’s invoice number");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate) || input.invoiceDate > today) fail("Check the invoice date");
  if (s.grns.some((g) => g.supplierId === supplier.id && g.invoiceNo === invoiceNo)) {
    fail(`${invoiceNo} from ${supplier.name} is already entered`);
  }
  if (!input.lines.length) fail("Add at least one medicine");

  const seen = new Set<string>();
  for (const l of input.lines) {
    const name = byId(s.products, l.productId, "Medicine").name;
    const batchNo = l.batchNo.trim().toUpperCase();
    if (!batchNo) fail(`${name}: enter the batch number`);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(l.expiry)) fail(`${name}: enter the expiry month`);
    if (daysToExpiry(l.expiry, today) < 0) fail(`${name}: this batch has already expired`);
    if (l.packs <= 0 || l.freePacks < 0) fail(`${name}: check the quantity`);
    if (l.ratePaise <= 0 || l.mrpPaise <= 0) fail(`${name}: enter the rate and MRP`);
    if (l.ratePaise > l.mrpPaise) fail(`${name}: the purchase rate is above MRP`);
    const key = `${l.productId}|${batchNo}`;
    if (seen.has(key)) fail(`${name}: batch ${batchNo} is entered twice`);
    seen.add(key);
    const old = s.batches.find((b) => b.productId === l.productId && b.batchNo === batchNo);
    if (old && (old.expiry !== l.expiry || old.mrpPaise !== l.mrpPaise)) {
      fail(`${name}: batch ${batchNo} exists with a different expiry or MRP`);
    }
  }

  const ref = `${supplier.name} ${invoiceNo}`;
  const lines = input.lines.map((l) => {
    const product = byId(s.products, l.productId, "Medicine");
    const batchNo = l.batchNo.trim().toUpperCase();
    let batch = s.batches.find((b) => b.productId === product.id && b.batchNo === batchNo);
    if (!batch) {
      batch = {
        id: newId(), productId: product.id, batchNo, expiry: l.expiry,
        mrpPaise: l.mrpPaise, purchaseRatePaise: l.ratePaise, quarantined: false,
      };
      s.batches.push(batch);
    }
    move(s, now, batch.id, MAIN, (l.packs + l.freePacks) * product.packSize, "purchase", ref);
    const taxablePaise = l.ratePaise * l.packs;
    return {
      productId: product.id, batchId: batch.id, packs: l.packs, freePacks: l.freePacks, ratePaise: l.ratePaise,
      taxablePaise, gstPaise: Math.round((taxablePaise * product.gstRateBp) / 10000),
    };
  });
  const taxablePaise = lines.reduce((n, l) => n + l.taxablePaise, 0);
  const gstPaise = lines.reduce((n, l) => n + l.gstPaise, 0);
  const grn: Grn = {
    id: newId(), supplierId: supplier.id, invoiceNo, invoiceDate: input.invoiceDate, at: now.toISOString(),
    by: s.currentStaffId, lines, taxablePaise, gstPaise, totalPaise: taxablePaise + gstPaise,
  };
  s.grns.push(grn);
  log(s, now, "Purchase entered", ref);
  return grn;
}

/* ───────────── Stock control ───────────── */

export function setQuarantine(s: DemoState, now: Date, batchId: string, on: boolean) {
  allow(s);
  const batch = byId(s.batches, batchId, "Batch");
  if (!on && isExpired(batch, istDay(now))) fail("An expired batch cannot be released");
  batch.quarantined = on;
  log(s, now, on ? "Batch quarantined" : "Batch released", batch.batchNo);
}

export function createAdjustment(
  s: DemoState, now: Date, input: { batchId: string; storeId: string; qty: number; reason: string; note: string },
): Adjustment {
  allow(s, "storekeeper");
  const batch = byId(s.batches, input.batchId, "Batch");
  const product = byId(s.products, batch.productId, "Medicine");
  if (!Number.isInteger(input.qty) || input.qty === 0) fail("Enter a quantity");
  if (!input.reason) fail("Choose a reason");
  if (batchStock(s, stockMap(s), batch.id, input.storeId) + input.qty < 0) fail("That is more than the stock in this batch");
  const valuePaise = Math.round((Math.abs(input.qty) * batch.purchaseRatePaise) / product.packSize);
  const pending = valuePaise > s.settings.approvalAbovePaise;
  const adj: Adjustment = {
    id: newId(), ...input, valuePaise, status: pending ? "pending" : "posted", at: now.toISOString(), by: s.currentStaffId,
  };
  s.adjustments.push(adj);
  if (!pending) move(s, now, batch.id, input.storeId, input.qty, "adjustment", input.reason);
  log(s, now, pending ? "Adjustment sent for approval" : "Adjustment posted", `${product.name} · ${batch.batchNo} · ${input.qty}`);
  return adj;
}

export function decideAdjustment(s: DemoState, now: Date, id: string, approve: boolean) {
  allow(s);
  const adj = byId(s.adjustments, id, "Adjustment");
  if (adj.status !== "pending") fail("This adjustment is already decided");
  if (adj.by === s.currentStaffId) fail("You cannot approve your own adjustment");
  if (approve) {
    if (batchStock(s, stockMap(s), adj.batchId, adj.storeId) + adj.qty < 0) fail("Stock has changed and no longer covers this adjustment");
    move(s, now, adj.batchId, adj.storeId, adj.qty, "adjustment", adj.reason);
  }
  adj.status = approve ? "posted" : "rejected";
  adj.decidedBy = s.currentStaffId;
  log(s, now, approve ? "Adjustment approved" : "Adjustment rejected", byId(s.batches, adj.batchId, "Batch").batchNo);
}

/* ───────────── Package tabs ───────────── */

export const tabValue = (t: Tab) => t.lines.reduce((n, l) => n + l.valuePaise, 0);

export function openTab(
  s: DemoState, now: Date, input: { patient: Patient; packageId: string; doctor: string; ward: string },
): Tab {
  allow(s, "pharmacist");
  byId(s.packages, input.packageId, "Package");
  if (!input.patient.name.trim() || !input.patient.uhid?.trim()) fail("Enter the patient’s name and UHID");
  if (s.tabs.some((t) => !t.closedAt && t.patient.uhid === input.patient.uhid)) fail("This patient already has an open tab");
  const n = (s.series.tab ?? 0) + 1;
  s.series.tab = n;
  const tab: Tab = { id: newId(), no: `T-${String(n).padStart(3, "0")}`, ...input, openedAt: now.toISOString(), lines: [] };
  s.tabs.push(tab);
  log(s, now, "Tab opened", `${tab.no} · ${tab.patient.name}`);
  return tab;
}

function openTabById(s: DemoState, tabId: string): Tab {
  const tab = byId(s.tabs, tabId, "Tab");
  if (tab.closedAt) fail("This tab is closed");
  return tab;
}

const tabLine = (s: DemoState, now: Date, p: Product, b: Batch, qty: number) => ({
  id: newId(), productId: p.id, batchId: b.id, qty, at: now.toISOString(), by: s.currentStaffId,
  valuePaise: Math.round((b.mrpPaise * qty) / p.packSize),
});

/** Issues nearest-expiry stock first, across batches when one is not enough. */
export function issueToTab(s: DemoState, now: Date, tabId: string, items: { productId: string; qty: number }[]) {
  allow(s, "pharmacist");
  const tab = openTabById(s, tabId);
  const today = istDay(now);
  const stock = stockMap(s);
  const wanted = items.filter((i) => i.qty > 0);
  if (!wanted.length) fail("Enter a quantity to issue");
  for (const { productId, qty } of wanted) {
    const left = sellableStock(s, stock, productId, today);
    if (qty > left) fail(`${byId(s.products, productId, "Medicine").name}: only ${left} in stock`);
  }
  for (const { productId, qty } of wanted) {
    const product = byId(s.products, productId, "Medicine");
    let need = qty;
    for (const batch of fefo(s, stock, productId, today)) {
      const take = Math.min(need, batchStock(s, stock, batch.id, MAIN));
      if (take <= 0) continue;
      tab.lines.push(tabLine(s, now, product, batch, take));
      move(s, now, batch.id, MAIN, -take, "tab_issue", tab.no);
      need -= take;
      if (!need) break;
    }
  }
  log(s, now, "Issued to tab", `${tab.no} · ${wanted.length} item${wanted.length > 1 ? "s" : ""}`);
}

export function returnFromTab(s: DemoState, now: Date, tabId: string, batchId: string, qty: number) {
  allow(s, "pharmacist");
  const tab = openTabById(s, tabId);
  const held = tab.lines.reduce((n, l) => (l.batchId === batchId ? n + l.qty : n), 0);
  if (!Number.isInteger(qty) || qty <= 0 || qty > held) fail(`Enter a quantity from 1 to ${held}`);
  const batch = byId(s.batches, batchId, "Batch");
  const product = byId(s.products, batch.productId, "Medicine");
  tab.lines.push(tabLine(s, now, product, batch, -qty));
  move(s, now, batchId, MAIN, qty, "tab_return", tab.no);
  log(s, now, "Returned from tab", `${tab.no} · ${product.name} · ${qty}`);
}

export function closeTab(s: DemoState, now: Date, tabId: string) {
  allow(s, "pharmacist");
  const tab = openTabById(s, tabId);
  tab.closedAt = now.toISOString();
  log(s, now, "Tab closed", `${tab.no} · ${tab.patient.name}`);
}

/* ───────────── Admin ───────────── */

export function saveSettings(s: DemoState, now: Date, settings: DemoState["settings"]) {
  allow(s);
  s.settings = settings;
  log(s, now, "Settings changed", "Hospital details and limits");
}

export function saveStaff(s: DemoState, now: Date, id: string, change: { discountLimitBp: number; active: boolean }) {
  allow(s);
  if (id === s.currentStaffId && !change.active) fail("You cannot deactivate yourself");
  if (change.discountLimitBp < 0 || change.discountLimitBp > 10000) fail("The discount limit must be from 0 to 100%");
  const staff = byId(s.staff, id, "Staff member");
  Object.assign(staff, change);
  log(s, now, "Staff changed", staff.name);
}
