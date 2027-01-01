"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, ClipboardCheck, Plus, Truck } from "lucide-react";
import { Badge, Banner, Empty, LinkButton, Metrics, PageHead, SectionHead } from "@/components/ui";
import { batchOf, BillDialog, billState, expiryState, payLabel, productOf } from "@/components/records";
import { Screen } from "@/components/screen";
import * as act from "@/lib/demo/actions";
import { useDb, useToday } from "@/lib/demo/store";
import { daysToExpiry, istDay } from "@/lib/domain/dates";
import { count, rupees, rupeesShort, showTime } from "@/lib/domain/format";
import ui from "@/components/styles/ui.module.css";
import rows from "@/components/styles/rows.module.css";

function Overview() {
  const { s, stock } = useDb();
  const today = useToday();
  const [bill, setBill] = useState<string | null>(null);

  const bills = s.invoices.filter((i) => istDay(i.at) === today).reverse();
  const live = bills.filter((i) => !i.cancelled);
  const refunds = s.creditNotes.filter((c) => istDay(c.at) === today).reduce((n, c) => n + c.refundPaise, 0);
  const sales = live.reduce((n, i) => n + i.totals.payablePaise, 0) - refunds;
  const low = s.products.filter((p) => act.sellableStock(s, stock, p.id, today) < p.minUnits);
  const expiring = s.batches
    .filter((b) => daysToExpiry(b.expiry, today) <= 90 && act.batchStock(s, stock, b.id, "all") > 0)
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
  const pending = s.adjustments.filter((a) => a.status === "pending").length;

  return (
    <>
      <PageHead title="Overview">
        <LinkButton variant="primary" icon={Plus} href="/billing">New bill</LinkButton>
        <LinkButton variant="ghost" icon={Truck} href="/purchase">Enter purchase</LinkButton>
      </PageHead>
      <Metrics items={[
        { label: "Bills today", value: count(live.length) },
        { label: "Net sales today", value: rupeesShort(sales) },
        { label: "Low or out of stock", value: count(low.length) },
        { label: "Expiring in 90 days", value: count(expiring.filter((b) => daysToExpiry(b.expiry, today) >= 0).length) },
      ]} />
      {pending > 0 && (
        <Banner icon={ClipboardCheck} text={`${pending} stock adjustment${pending > 1 ? "s are" : " is"} waiting for approval`}>
          <LinkButton variant="primary" small href="/admin">Review</LinkButton>
        </Banner>
      )}
      <div className={rows.columns}>
        <section className={rows.schedule} aria-labelledby="bills-heading">
          <div className={ui.sectionHead}>
            <h2 id="bills-heading" className={ui.sectionTitle}>Today’s bills</h2>
            <Link href="/billing" className={ui.link}>Go to billing</Link>
          </div>
          {!bills.length && <Empty>No bills yet today.</Empty>}
          <ul className={rows.list}>
            {bills.slice(0, 8).map((i) => {
              const state = billState(s, i);
              return (
                <li key={i.id}>
                  <button type="button" className={rows.row} style={{ width: "100%", textAlign: "left" }} onClick={() => setBill(i.id)}>
                    <span className={rows.slot}>{showTime(i.at)}</span>
                    <span className={rows.who}>
                      <span className={rows.name}>{i.patient.name}</span>
                      <span className={rows.meta}>{i.no} · {i.lines.length} item{i.lines.length > 1 ? "s" : ""} · {i.payments.map((p) => payLabel(p.mode)).join(" + ")}</span>
                    </span>
                    <span className={rows.status}><Badge tone={state.tone}>{state.label}</Badge></span>
                    <span className={rows.pay}>{rupees(i.totals.payablePaise)}</span>
                    <ChevronRight size={16} className={rows.arrow} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <div className={rows.duty}>
          <section>
            <SectionHead title="Low stock"><Link href="/purchase" className={ui.link}>Reorder</Link></SectionHead>
            {!low.length && <Empty>Everything is above its reorder level.</Empty>}
            <ul className={rows.list}>
              {low.slice(0, 5).map((p) => {
                const left = act.sellableStock(s, stock, p.id, today);
                return (
                  <li key={p.id} className={rows.doctor} style={{ minHeight: 78, paddingBlock: 14 }}>
                    <span className={rows.who}>
                      <span className={rows.doctorName}>{p.name}</span>
                      <span className={rows.dept}>Reorder level {count(p.minUnits)}</span>
                    </span>
                    <Badge tone={left ? "warn" : "bad"}>{left ? `${count(left)} left` : "Out of stock"}</Badge>
                  </li>
                );
              })}
            </ul>
          </section>
          <section>
            <SectionHead title="Expiring first"><Link href="/stock" className={ui.link}>All stock</Link></SectionHead>
            <ul className={rows.list}>
              {expiring.slice(0, 5).map((b) => {
                const state = expiryState(batchOf(s, b.id), today);
                return (
                  <li key={b.id} className={rows.doctor} style={{ minHeight: 78, paddingBlock: 14 }}>
                    <span className={rows.who}>
                      <span className={rows.doctorName}>{productOf(s, b.productId).name}</span>
                      <span className={rows.dept}>Batch {b.batchNo} · {count(act.batchStock(s, stock, b.id, "all"))} units</span>
                    </span>
                    <Badge tone={state.tone}>{state.label}</Badge>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
      {bill && <BillDialog id={bill} onClose={() => setBill(null)} />}
    </>
  );
}

export default function OverviewPage() {
  return <Screen title="Overview"><Overview /></Screen>;
}
