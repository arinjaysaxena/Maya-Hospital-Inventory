/** IST is UTC+05:30 with no daylight saving. */
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86_400_000;

/** Calendar day in India, "YYYY-MM-DD". */
export function istDay(at: Date | string): string {
  return new Date(new Date(at).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Last day of an expiry month: "2027-02" → "2027-02-28". */
export function expiryDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Whole days from `today` to the last day of the expiry month; negative once expired. */
export function daysToExpiry(month: string, today: string): number {
  return Math.round((Date.parse(expiryDay(month)) - Date.parse(today)) / DAY_MS);
}
