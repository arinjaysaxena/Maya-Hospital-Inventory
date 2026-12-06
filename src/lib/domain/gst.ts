/**
 * GST maths for MRP-inclusive pharmacy sales. All money is integer paise,
 * GST rates are basis points (1200 = 12%). Intra-state sale → CGST + SGST.
 */

export type LineInput = {
  mrpPaisePerPack: number;
  packSize: number;
  qtyUnits: number;
  gstRateBp: number;
  discountPaise: number;
  /** Price actually charged per pack, if lower than MRP. Defaults to MRP. */
  salePaisePerPack?: number;
};

export type LineTotals = {
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  lineTotalPaise: number;
};

export type BillingRuleCode = "mrp_exceeded" | "discount_exceeds_gross" | "invalid_quantity";

export class BillingRuleError extends Error {
  readonly code: BillingRuleCode;
  constructor(code: BillingRuleCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function computeLine(input: LineInput): LineTotals {
  const { mrpPaisePerPack, packSize, qtyUnits, gstRateBp, discountPaise } = input;
  const sale = input.salePaisePerPack ?? mrpPaisePerPack;

  if (!Number.isInteger(qtyUnits) || qtyUnits <= 0 || packSize <= 0) {
    throw new BillingRuleError("invalid_quantity", "Quantity and pack size must be positive");
  }
  if (sale > mrpPaisePerPack) {
    throw new BillingRuleError("mrp_exceeded", "Price cannot be above MRP");
  }

  const grossPaise = Math.round((sale * qtyUnits) / packSize);
  if (discountPaise < 0 || discountPaise > grossPaise) {
    throw new BillingRuleError("discount_exceeds_gross", "Discount cannot exceed the line value");
  }

  const lineTotalPaise = grossPaise - discountPaise;
  const taxablePaise = Math.round((lineTotalPaise * 10000) / (10000 + gstRateBp));
  const tax = lineTotalPaise - taxablePaise;
  const cgstPaise = Math.floor(tax / 2);
  const sgstPaise = tax - cgstPaise;

  return { grossPaise, discountPaise, taxablePaise, cgstPaise, sgstPaise, lineTotalPaise };
}

export type BillTotals = {
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  roundOffPaise: number;
  payablePaise: number;
};

/** Sums lines and rounds the payable amount to the nearest rupee. */
export function computeBill(lines: LineTotals[]): BillTotals {
  const sum = (k: keyof LineTotals) => lines.reduce((a, l) => a + l[k], 0);
  const net = sum("lineTotalPaise");
  const payablePaise = Math.round(net / 100) * 100;
  return {
    grossPaise: sum("grossPaise"),
    discountPaise: sum("discountPaise"),
    taxablePaise: sum("taxablePaise"),
    cgstPaise: sum("cgstPaise"),
    sgstPaise: sum("sgstPaise"),
    roundOffPaise: payablePaise - net,
    payablePaise,
  };
}

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowHundred(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`;
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? belowHundred(r) : ""].filter(Boolean).join(" ");
}

/** Indian numbering (lakh, crore): 125050 paise → "Rupees One Thousand Two Hundred Fifty and Fifty Paise Only". */
export function amountInWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  const parts: string[] = [];
  let n = rupees;
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${belowThousand(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (n) parts.push(belowThousand(n));
  const words = parts.length ? parts.join(" ") : "Zero";
  return `Rupees ${words}${p ? ` and ${belowHundred(p)} Paise` : ""} Only`;
}
