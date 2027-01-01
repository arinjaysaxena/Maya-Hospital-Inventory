/** Made-up records for reviewing the screens. Prices, people and numbers are not real. */
import { addDays, istDay } from "../domain/dates.ts";
import * as act from "./actions.ts";
import type { DemoState, PayMode, Product, Staff } from "./types";

export const DEMO_VERSION = 1;

/** Small repeatable random generator, so every reset gives the same data. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

type Row = [
  name: string, salt: string, strength: string, form: string, packSize: number, unit: string,
  schedule: Product["schedule"], mrp: number, minUnits: number, stockPacks: number,
];

const PRODUCTS: Row[] = [
  ["Dolo 650", "Paracetamol", "650 mg", "tablet", 15, "tablet", "none", 33.6, 300, 90],
  ["Crocin 650", "Paracetamol", "650 mg", "tablet", 15, "tablet", "none", 32.4, 150, 40],
  ["Calpol 500", "Paracetamol", "500 mg", "tablet", 15, "tablet", "none", 16.8, 150, 0],
  ["Paracetamol infusion", "Paracetamol", "1 g / 100 ml", "infusion", 1, "bottle", "H", 310, 20, 34],
  ["Pan 40", "Pantoprazole", "40 mg", "tablet", 15, "tablet", "H", 155.2, 300, 75],
  ["Pantocid 40", "Pantoprazole", "40 mg", "tablet", 15, "tablet", "H", 168, 150, 22],
  ["Pantoprazole injection", "Pantoprazole", "40 mg", "injection", 1, "vial", "H", 52.5, 60, 140],
  ["Augmentin 625 Duo", "Amoxicillin + Clavulanic acid", "625 mg", "tablet", 10, "tablet", "H", 223.4, 100, 46],
  ["Moxikind-CV 625", "Amoxicillin + Clavulanic acid", "625 mg", "tablet", 10, "tablet", "H", 204.8, 100, 30],
  ["Azithral 500", "Azithromycin", "500 mg", "tablet", 5, "tablet", "H", 132.5, 50, 44],
  ["Taxim-O 200", "Cefixime", "200 mg", "tablet", 10, "tablet", "H1", 118.9, 80, 38],
  ["Ceftriaxone injection", "Ceftriaxone", "1 g", "injection", 1, "vial", "H1", 64.3, 80, 150],
  ["Alprax 0.25", "Alprazolam", "0.25 mg", "tablet", 15, "tablet", "H1", 38.2, 60, 18],
  ["Tramadol injection", "Tramadol", "50 mg / ml", "injection", 1, "ampoule", "H1", 27.6, 30, 48],
  ["Fentanyl injection", "Fentanyl", "50 mcg / ml", "injection", 1, "ampoule", "NDPS", 62.1, 10, 24],
  ["Ondem 4", "Ondansetron", "4 mg", "tablet", 10, "tablet", "H", 54.6, 100, 42],
  ["Emeset injection", "Ondansetron", "2 mg / ml", "injection", 1, "ampoule", "H", 13.8, 60, 120],
  ["Telma 40", "Telmisartan", "40 mg", "tablet", 30, "tablet", "H", 231.5, 120, 28],
  ["Amlong 5", "Amlodipine", "5 mg", "tablet", 15, "tablet", "H", 41.3, 120, 36],
  ["Glycomet 500 SR", "Metformin", "500 mg SR", "tablet", 20, "tablet", "H", 52.9, 200, 48],
  ["Atorva 10", "Atorvastatin", "10 mg", "tablet", 15, "tablet", "H", 88.7, 120, 34],
  ["Montair-LC", "Montelukast + Levocetirizine", "10 mg + 5 mg", "tablet", 15, "tablet", "H", 262, 90, 24],
  ["Ascoril LS", "Ambroxol + Levosalbutamol + Guaifenesin", "100 ml", "syrup", 1, "bottle", "H", 126.5, 15, 32],
  ["Shelcal 500", "Calcium + Vitamin D3", "500 mg", "tablet", 15, "tablet", "none", 138.4, 90, 30],
  ["ORS sachet", "Oral rehydration salts", "21.8 g", "sachet", 1, "sachet", "none", 22.4, 50, 130],
  ["Normal saline", "Sodium chloride", "0.9% 500 ml", "infusion", 1, "bottle", "H", 42.7, 60, 110],
  ["Ringer lactate", "Compound sodium lactate", "500 ml", "infusion", 1, "bottle", "H", 58.2, 60, 64],
  ["Disposable syringe 5 ml", "Syringe", "5 ml", "consumable", 1, "piece", "none", 9.5, 200, 480],
  ["IV set", "Infusion set", "Adult", "consumable", 1, "piece", "none", 96, 50, 85],
  ["IV cannula 20G", "Cannula", "20G", "consumable", 1, "piece", "none", 118, 40, 72],
  ["Surgical gloves 7.0", "Gloves", "7.0", "consumable", 1, "pair", "none", 64, 50, 36],
  ["Betadine ointment", "Povidone iodine", "5% 20 g", "ointment", 1, "tube", "none", 74.5, 15, 26],
];

const NAMES = [
  "Ramesh Kumar", "Sunita Devi", "Anil Gupta", "Farah Khan", "Pooja Mishra", "Vijay Yadav", "Meena Singh",
  "Imran Ali", "Kavita Sharma", "Suresh Pal", "Rekha Verma", "Deepak Tiwari", "Neha Srivastava", "Mohan Lal",
];
const DOCTORS = [
  { name: "Dr. Demo Physician", regNo: "DEMO-1001" },
  { name: "Dr. Demo Surgeon", regNo: "DEMO-1002" },
  { name: "Dr. Demo Paediatrician", regNo: "DEMO-1003" },
];
const STAFF: Staff[] = [
  { id: "u-admin", name: "Demo Admin", role: "admin", discountLimitBp: 2000, active: true },
  { id: "u-pharm", name: "Demo Pharmacist", role: "pharmacist", discountLimitBp: 1000, active: true },
  { id: "u-store", name: "Demo Storekeeper", role: "storekeeper", discountLimitBp: 0, active: true },
  { id: "u-acct", name: "Demo Accountant", role: "accountant", discountLimitBp: 0, active: true },
];

const HSN: Record<string, string> = { consumable: "90183990" };
const monthFrom = (day: string, months: number) => {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 7);
};
const patient = (i: number) => ({
  name: NAMES[i % NAMES.length],
  phone: `90000${String(10000 + i * 37).slice(-5)}`,
  uhid: `DEMO-${String(1001 + i)}`,
  address: `Demo address ${i + 1}, Lucknow`,
});

export function createSeed(now: Date): DemoState {
  const rnd = random(2026);
  const pick = <T,>(rows: T[]): T => rows[Math.floor(rnd() * rows.length)];
  const today = istDay(now);
  /** A moment on a past day, IST; never later than now. */
  const moment = (daysAgo: number, minutes: number) =>
    new Date(Math.min(now.getTime() - 60_000, Date.parse(`${addDays(today, -daysAgo)}T00:00:00+05:30`) + minutes * 60_000));

  const s: DemoState = {
    version: DEMO_VERSION,
    seededAt: now.toISOString(),
    currentStaffId: "u-admin",
    staff: STAFF.map((x) => ({ ...x })),
    stores: [
      { id: act.MAIN, name: "Main pharmacy" },
      { id: "ot", name: "OT store" },
      { id: "icu", name: "ICU store" },
    ],
    settings: {
      gstin: "00DEMO0000D0Z0",
      licence: "DEMO-20B / DEMO-21B",
      footer: "Demo bill. Not valid for any transaction.",
      returnWindowDays: 15,
      approvalAbovePaise: 100000,
    },
    series: {},
    products: PRODUCTS.map(([name, salt, strength, form, packSize, unit, schedule, , minUnits], i) => ({
      id: `p${i + 1}`, name, salt, strength, form, packSize, unit, schedule, minUnits,
      manufacturer: `Demo Maker ${"ABCD"[i % 4]}`, hsn: HSN[form] ?? "30049099", gstRateBp: 500,
      rack: `${"ABCDE"[Math.floor(i / 7)]}${(i % 7) + 1}`,
    })),
    batches: [], movements: [], invoices: [], creditNotes: [],
    suppliers: [
      { id: "s1", name: "Demo Medical Agencies", gstin: "00DEMO0001D1Z1", licence: "DEMO-SUP-1", phone: "9000020001", termsDays: 30 },
      { id: "s2", name: "Demo Pharma Distributors", gstin: "00DEMO0002D1Z2", licence: "DEMO-SUP-2", phone: "9000020002", termsDays: 21 },
      { id: "s3", name: "Demo Surgicals", gstin: "00DEMO0003D1Z3", licence: "DEMO-SUP-3", phone: "9000020003", termsDays: 15 },
    ],
    grns: [], adjustments: [],
    packages: [
      { id: "k1", name: "Normal delivery", pricePaise: 600000, alertPct: 80, kit: [["p26", 4], ["p29", 2], ["p30", 2], ["p28", 10], ["p31", 6], ["p12", 4]].map(([productId, qty]) => ({ productId: productId as string, qty: qty as number })) },
      { id: "k2", name: "Caesarean section", pricePaise: 1200000, alertPct: 80, kit: [["p26", 6], ["p27", 4], ["p29", 3], ["p30", 2], ["p28", 20], ["p31", 10], ["p12", 8], ["p4", 4]].map(([productId, qty]) => ({ productId: productId as string, qty: qty as number })) },
      { id: "k3", name: "Cataract surgery", pricePaise: 250000, alertPct: 75, kit: [["p26", 1], ["p28", 4], ["p31", 4], ["p7", 1]].map(([productId, qty]) => ({ productId: productId as string, qty: qty as number })) },
    ],
    tabs: [], shifts: [], held: [], audit: [],
  };

  // Opening stock: a near-expiry batch and a fresh one for most medicines.
  const start = moment(21, 9 * 60);
  const nearMonths = [2, 1, 3, 5, 8, 4, 11, 0];
  PRODUCTS.forEach(([, , , , packSize, , , mrp, , stockPacks], i) => {
    const mrpPaise = Math.round(mrp * 100);
    const add = (suffix: string, months: number, packs: number) => {
      const id = `b${i + 1}${suffix}`;
      s.batches.push({
        id, productId: `p${i + 1}`, batchNo: `DM${String(2600 + i * 7)}${suffix.toUpperCase()}`,
        expiry: monthFrom(today, months), mrpPaise, purchaseRatePaise: Math.round(mrpPaise * 0.72), quarantined: false,
      });
      if (packs) {
        s.movements.push({
          id: `m-${id}`, batchId: id, storeId: act.MAIN, qty: packs * packSize, type: "opening",
          ref: "Opening stock", at: start.toISOString(), by: "u-admin",
        });
      }
    };
    const near = Math.round(stockPacks * 0.35);
    add("a", nearMonths[i % nearMonths.length], near);
    add("b", 14 + (i % 12), stockPacks - near);
  });
  // One expired batch and one quarantined batch, so those states can be reviewed.
  for (const [id, productId, months, quarantined] of [["bx1", "p1", -1, false], ["bx2", "p17", 9, true]] as const) {
    const p = s.products.find((x) => x.id === productId)!;
    const mrpPaise = s.batches.find((b) => b.productId === productId)!.mrpPaise;
    s.batches.push({
      id, productId, batchNo: `DMX${id.slice(-1)}`, expiry: monthFrom(today, months), mrpPaise,
      purchaseRatePaise: Math.round(mrpPaise * 0.72), quarantined,
    });
    s.movements.push({
      id: `m-${id}`, batchId: id, storeId: act.MAIN, qty: 4 * p.packSize, type: "opening",
      ref: "Opening stock", at: start.toISOString(), by: "u-admin",
    });
  }
  // Some stock held in the OT and ICU stores.
  for (const [pid, store, packs] of [["p26", "ot", 20], ["p28", "ot", 60], ["p31", "ot", 8], ["p15", "ot", 6], ["p26", "icu", 18], ["p27", "icu", 12], ["p12", "icu", 20]] as const) {
    const i = Number(pid.slice(1));
    for (const [storeId, sign, type] of [[act.MAIN, -1, "transfer_out"], [store, 1, "transfer_in"]] as const) {
      s.movements.push({
        id: `t-${pid}-${store}-${type}`, batchId: `b${i}b`, storeId, qty: sign * packs, type,
        ref: `Transfer to ${store.toUpperCase()} store`, at: moment(20, 600).toISOString(), by: "u-store",
      });
    }
  }

  const as = (id: string) => { s.currentStaffId = id; };

  // Purchases.
  as("u-store");
  const buy = (daysAgo: number, supplierId: string, no: string, items: [number, number, number][]) =>
    act.createGrn(s, moment(daysAgo, 11 * 60), {
      supplierId, invoiceNo: no, invoiceDate: addDays(today, -daysAgo - 1),
      lines: items.map(([n, packs, freePacks]) => {
        const mrpPaise = Math.round(PRODUCTS[n - 1][7] * 100);
        return {
          productId: `p${n}`, batchNo: `${no.slice(-3)}${n}`, expiry: monthFrom(today, 18 + (n % 8)),
          packs, freePacks, ratePaise: Math.round(mrpPaise * 0.71), mrpPaise,
        };
      }),
    });
  buy(12, "s1", "DMA-4101", [[1, 40, 4], [5, 30, 3], [8, 20, 2], [20, 20, 0]]);
  buy(7, "s2", "DPD-7702", [[11, 25, 2], [12, 60, 6], [17, 40, 0]]);
  buy(3, "s3", "DS-3303", [[28, 200, 20], [29, 30, 0], [30, 30, 0]]);

  // Two weeks of counter sales.
  const sellable = s.products.filter((p) => p.schedule !== "NDPS" && p.id !== "p3");
  const sell = (at: Date, who: number, items: { product: Product; qty: number; discountBp: number }[]) => {
    const stock = act.stockMap(s);
    const day = istDay(at);
    const lines = items.flatMap(({ product, qty, discountBp }) => {
      const batch = act.fefo(s, stock, product.id, day)[0];
      if (!batch) return [];
      return [{ productId: product.id, batchId: batch.id, qty: Math.min(qty, act.batchStock(s, stock, batch.id, act.MAIN)), discountBp }];
    });
    if (!lines.length) return null;
    const priced = lines.map((l) =>
      act.priceLine(s.products.find((p) => p.id === l.productId)!, s.batches.find((b) => b.id === l.batchId)!, l.qty, l.discountBp));
    const total = Math.round(priced.reduce((n, l) => n + l.lineTotalPaise, 0) / 100) * 100;
    if (!total) return null;
    const mode: PayMode = pick(["cash", "cash", "upi", "upi", "card"]);
    return act.createInvoice(s, at, {
      patient: patient(who), doctor: pick(DOCTORS), lines, payments: [{ mode, amountPaise: total }],
    });
  };

  as("u-pharm");
  let who = 0;
  for (let d = 13; d >= 0; d--) {
    // Today's bills are spread between midnight and now, so there are always some to review.
    const open = d ? 9 * 60 : 0;
    const close = d ? 20 * 60 : Math.max(8, (now.getTime() - Date.parse(`${today}T00:00:00+05:30`)) / 60_000 - 2);
    const bills = 5 + Math.floor(rnd() * 4);
    for (let i = 0; i < bills; i++) {
      const chosen = new Set<Product>();
      const items = 1 + Math.floor(rnd() * 3);
      while (chosen.size < items) chosen.add(pick(sellable));
      sell(moment(d, open + ((close - open) * i) / bills), who++ % 40, [...chosen].map((product) => ({
        product,
        qty: product.packSize > 1 ? product.packSize * (rnd() < 0.8 ? 1 : 2) : 1 + Math.floor(rnd() * 2),
        discountBp: rnd() < 0.2 ? 500 : 0,
      })));
    }
  }
  const fentanyl = s.products.find((p) => p.schedule === "NDPS")!;
  sell(moment(5, 21 * 60), 41, [{ product: fentanyl, qty: 2, discountBp: 0 }]);
  sell(moment(2, 21 * 60), 42, [{ product: fentanyl, qty: 1, discountBp: 0 }]);

  // One return and one cancelled bill.
  const returned = s.invoices.find((i) => istDay(i.at) === addDays(today, -2) && i.lines[0].qty > 1);
  if (returned) {
    act.createCreditNote(s, moment(1, 20 * 60 + 30), {
      invoiceId: returned.id, reason: "Doctor changed the medicine", mode: "cash",
      lines: [{ lineId: returned.lines[0].id, qty: Math.floor(returned.lines[0].qty / 2) }],
    });
  }
  as("u-admin");
  const wrong = s.invoices.find((i) => istDay(i.at) === addDays(today, -1) && i !== returned);
  if (wrong) act.cancelInvoice(s, moment(1, 20 * 60 + 40), wrong.id, "Wrong patient selected");

  // Adjustments: one small (posted) and two above the limit (waiting for approval).
  as("u-store");
  act.createAdjustment(s, moment(4, 700), { batchId: "b25b", storeId: act.MAIN, qty: -3, reason: "Damage", note: "Torn sachets" });
  act.createAdjustment(s, moment(1, 720), { batchId: "b4b", storeId: act.MAIN, qty: -6, reason: "Breakage", note: "Carton dropped while unloading" });
  act.createAdjustment(s, moment(1, 735), { batchId: "b30b", storeId: act.MAIN, qty: -15, reason: "Count correction", note: "Rack E2 counted twice" });

  // Package tabs: one on track, one near its limit, one closed.
  as("u-pharm");
  const stay = (daysAgo: number, n: number, packageId: string, ward: string, items: [string, number][]) => {
    const tab = act.openTab(s, moment(daysAgo, 10 * 60), { patient: patient(n), packageId, doctor: DOCTORS[1].name, ward });
    act.issueToTab(s, moment(daysAgo, 10 * 60 + 20), tab.id, items.map(([productId, qty]) => ({ productId, qty })));
    return tab;
  };
  stay(2, 50, "k1", "Ward 2 · Bed 4", [["p26", 3], ["p29", 1], ["p30", 1], ["p28", 6], ["p31", 3], ["p12", 2]]);
  stay(1, 51, "k3", "Day care · Bed 1", [["p26", 2], ["p28", 6], ["p31", 4], ["p7", 2], ["p4", 4], ["p30", 3]]);
  const done = stay(9, 52, "k2", "Ward 1 · Bed 2", [["p26", 6], ["p27", 4], ["p29", 3], ["p30", 2], ["p28", 20], ["p31", 8], ["p12", 8], ["p4", 4]]);
  act.closeTab(s, moment(6, 12 * 60), done.id);

  // Yesterday's shift closed with a small difference; today's still open.
  const openedYesterday = moment(1, 8 * 60 + 45);
  s.shifts.push({ id: "shift-1", openedAt: openedYesterday.toISOString(), by: "u-pharm", openingPaise: 200000 });
  const closedAt = moment(1, 21 * 60);
  const expected = act.expectedTakings(s, s.shifts[0], closedAt.toISOString());
  act.closeShift(s, closedAt, { ...expected, cash: expected.cash - 1000 }, "₹10 short, change given in coins");
  s.shifts.push({
    id: "shift-2", by: "u-pharm", openingPaise: 200000,
    openedAt: new Date(Math.min(now.getTime(), Date.parse(`${today}T00:00:00+05:30`))).toISOString(),
  });

  as("u-admin");
  s.audit.sort((a, b) => a.at.localeCompare(b.at));
  s.movements.sort((a, b) => a.at.localeCompare(b.at));
  s.invoices.sort((a, b) => a.at.localeCompare(b.at));
  return s;
}
