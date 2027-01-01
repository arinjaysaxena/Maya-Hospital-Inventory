import { batchStock, MAIN, stockMap, tabValue } from "../demo/actions.ts";
import type { DemoState } from "../demo/types.ts";
import { istDay } from "../domain/dates.ts";
import { buildSummary, type DailySummary } from "./summary.ts";

/** Today's update from the dummy database, always marked as demo. */
export function demoSummary(s: DemoState, now: Date): DailySummary {
  const day = istDay(now);
  const on = (at: string) => istDay(at) === day;
  const stock = stockMap(s);
  return buildSummary({
    day, asOf: now.toISOString(), demo: true,
    invoices: s.invoices.filter((i) => on(i.at)).map((i) => ({ payablePaise: i.totals.payablePaise, cancelled: Boolean(i.cancelled), payments: i.payments })),
    cancelledPaise: s.invoices.filter((i) => i.cancelled && on(i.cancelled.at)).map((i) => i.totals.payablePaise),
    refundsPaise: s.creditNotes.filter((c) => on(c.at)).map((c) => c.refundPaise),
    purchasesPaise: s.grns.filter((g) => on(g.at)).map((g) => g.totalPaise),
    products: s.products,
    batches: s.batches.map((b) => ({
      productId: b.productId, batchNo: b.batchNo, expiryMonth: b.expiry, quarantined: b.quarantined,
      mainUnits: batchStock(s, stock, b.id, MAIN), units: batchStock(s, stock, b.id, "all"),
    })),
    pendingApprovals: s.adjustments.filter((a) => a.status === "pending").length,
    tabs: s.tabs.filter((t) => !t.closedAt).map((t) => {
      const p = s.packages.find((k) => k.id === t.packageId)!;
      return { valuePaise: tabValue(t), pricePaise: p.pricePaise, alertPct: p.alertPct };
    }),
  });
}
