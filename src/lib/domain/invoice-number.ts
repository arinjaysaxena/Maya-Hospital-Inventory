/** IST is UTC+05:30 with no daylight saving. */
const IST_OFFSET_MS = 330 * 60 * 1000;

/** Indian financial year (April–March) for a moment in time, e.g. "26-27". */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1; // April = month 3
  const yy = (n: number) => String(n % 100).padStart(2, "0");
  return `${yy(start)}-${yy(start + 1)}`;
}

/** "C1", "26-27", 1 → "C1/26-27/00001" */
export function formatInvoiceNo(prefix: string, fy: string, n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error("Invoice number must be a positive integer");
  return `${prefix}/${fy}/${String(n).padStart(5, "0")}`;
}
