const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** 125050 → "₹1,250.50" */
export const rupees = (paise: number) => `${paise < 0 ? "−" : ""}₹${inr.format(Math.abs(paise) / 100)}`;
/** Whole rupees, for headline figures. */
export const rupeesShort = (paise: number) => `${paise < 0 ? "−" : ""}₹${inr0.format(Math.abs(paise) / 100)}`;
export const count = (n: number) => inr0.format(n);

/** "1,250.5" → 125050; null when it is not an amount with at most 2 decimals. */
export function parseRupees(text: string): number | null {
  const t = text.replace(/,/g, "").trim();
  return /^\d{1,8}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
}

/** "12" → 12; null unless a positive whole number. */
export function parseQty(text: string): number | null {
  return /^\d{1,6}$/.test(text.trim()) && Number(text) > 0 ? Number(text) : null;
}

const opts = { timeZone: "Asia/Kolkata" } as const;
export const showDate = (at: string) =>
  new Date(at).toLocaleDateString("en-IN", { ...opts, day: "numeric", month: "short", year: "numeric" });
export const showTime = (at: string) =>
  new Date(at).toLocaleTimeString("en-IN", { ...opts, hour: "2-digit", minute: "2-digit" });
export const showMonth = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { ...opts, month: "short", year: "numeric" });

/** 37 tablets, pack of 15 → "2 × 15 + 7" */
export function packs(units: number, packSize: number): string {
  if (packSize === 1) return count(units);
  const sign = units < 0 ? "−" : "";
  const n = Math.abs(units);
  const full = Math.floor(n / packSize);
  const loose = n % packSize;
  if (!full) return `${sign}${loose} loose`;
  return `${sign}${count(full)} × ${packSize}${loose ? ` + ${loose}` : ""}`;
}
