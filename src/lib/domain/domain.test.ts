import { test } from "node:test";
import assert from "node:assert/strict";
import { amountInWords, computeBill, computeLine, BillingRuleError } from "./gst.ts";
import { financialYear, formatInvoiceNo } from "./invoice-number.ts";

test("MRP-inclusive line: Dolo 650 strip of 15 at ₹33.60, 12% GST, 10 tablets", () => {
  const l = computeLine({ mrpPaisePerPack: 3360, packSize: 15, qtyUnits: 10, gstRateBp: 1200, discountPaise: 0 });
  assert.equal(l.grossPaise, 2240);
  assert.equal(l.taxablePaise, 2000);
  assert.equal(l.cgstPaise + l.sgstPaise, l.lineTotalPaise - l.taxablePaise);
  assert.equal(l.cgstPaise, 120);
  assert.equal(l.sgstPaise, 120);
});

test("CGST + SGST always equals total tax, including odd tax amounts", () => {
  for (let mrp = 101; mrp < 5000; mrp += 37) {
    for (const rate of [0, 500, 1200, 1800]) {
      const l = computeLine({ mrpPaisePerPack: mrp, packSize: 10, qtyUnits: 7, gstRateBp: rate, discountPaise: 0 });
      assert.equal(l.taxablePaise + l.cgstPaise + l.sgstPaise, l.lineTotalPaise);
      assert.ok(Math.abs(l.cgstPaise - l.sgstPaise) <= 1);
    }
  }
});

test("price above MRP is rejected", () => {
  assert.throws(
    () => computeLine({ mrpPaisePerPack: 1000, packSize: 1, qtyUnits: 1, gstRateBp: 500, discountPaise: 0, salePaisePerPack: 1001 }),
    (e: unknown) => e instanceof BillingRuleError && e.code === "mrp_exceeded",
  );
});

test("bill rounds to nearest rupee with a round-off line", () => {
  const a = computeLine({ mrpPaisePerPack: 3360, packSize: 15, qtyUnits: 15, gstRateBp: 1200, discountPaise: 0 });
  const b = computeLine({ mrpPaisePerPack: 12575, packSize: 1, qtyUnits: 1, gstRateBp: 1200, discountPaise: 0 });
  const t = computeBill([a, b]);
  assert.equal(t.payablePaise % 100, 0);
  assert.equal(t.payablePaise - t.roundOffPaise, a.lineTotalPaise + b.lineTotalPaise);
  assert.equal(t.payablePaise, 15900); // 33.60 + 125.75 = 159.35 → 159
});

test("amount in words uses Indian numbering", () => {
  assert.equal(amountInWords(15900), "Rupees One Hundred Fifty Nine Only");
  assert.equal(amountInWords(12345678950), "Rupees Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine and Fifty Paise Only");
  assert.equal(amountInWords(0), "Rupees Zero Only");
});

test("financial year switches on 1 April IST", () => {
  assert.equal(financialYear(new Date("2027-03-31T18:29:00Z")), "26-27"); // 23:59 IST 31 Mar
  assert.equal(financialYear(new Date("2027-03-31T18:30:00Z")), "27-28"); // 00:00 IST 1 Apr
  assert.equal(formatInvoiceNo("C1", "26-27", 1), "C1/26-27/00001");
});
