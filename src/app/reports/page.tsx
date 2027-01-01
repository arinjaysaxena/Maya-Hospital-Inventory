"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button, Field, Input, Metrics, PageHead, Table, Tabs, Two, type Column } from "@/components/ui";
import { batchOf, PAY_MODES, productOf, staffName, storeName } from "@/components/records";
import { Screen } from "@/components/screen";
import * as act from "@/lib/demo/actions";
import { notify, useDb, useToday } from "@/lib/demo/store";
import type { PayMode } from "@/lib/demo/types";
import { addDays, istDay } from "@/lib/domain/dates";
import { count, rupees, rupeesShort, showDate } from "@/lib/domain/format";
import x from "@/components/styles/extra.module.css";

const REPORTS = [
  { value: "daily", label: "Daily sales" }, { value: "items", label: "Item sales" }, { value: "doctors", label: "Doctors" },
  { value: "gst", label: "GST by HSN" }, { value: "stock", label: "Stock value" }, { value: "h1", label: "H1 register" }, { value: "narcotic", label: "Narcotic register" },
] as const;
type Report = (typeof REPORTS)[number]["value"];

/** One report: how to show it, and the same rows for the CSV file. */
type Sheet = { empty: string; head: string[]; money: number[]; numeric: number[]; rows: (string | number)[][] };

function toCsv(sheet: Sheet): string {
  const cell = (v: string | number, i: number) => {
    const text = sheet.money.includes(i) ? (Number(v) / 100).toFixed(2) : String(v);
    // Stop spreadsheet apps running text that starts like a formula.
    const safe = typeof v === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [sheet.head.map((h) => `"${h}"`).join(","), ...sheet.rows.map((r) => r.map(cell).join(","))].join("\r\n");
}

function useSheet(report: Report, from: string, to: string): Sheet {
  const { s, stock } = useDb();
  const inRange = (at: string) => istDay(at) >= from && istDay(at) <= to;
  const bills = s.invoices.filter((i) => inRange(i.at) && !i.cancelled);
  const notes = s.creditNotes.filter((c) => inRange(c.at));
  const lineOf = (c: (typeof notes)[number], id: string) => s.invoices.find((i) => i.id === c.invoiceId)!.lines.find((l) => l.id === id)!;
  const group = <T,>(make: () => T) => {
    const map = new Map<string, T>();
    return { map, get: (k: string) => { const v = map.get(k) ?? make(); map.set(k, v); return v; } };
  };

  if (report === "daily") {
    const g = group(() => ({ bills: 0, cash: 0, upi: 0, card: 0, refunds: 0 }));
    for (const i of bills) {
      const d = g.get(istDay(i.at));
      d.bills += 1;
      for (const p of i.payments) d[p.mode as PayMode] += p.amountPaise;
    }
    for (const c of notes) g.get(istDay(c.at)).refunds += c.refundPaise;
    return {
      empty: "No sales in these dates.", head: ["Date", "Bills", ...PAY_MODES.map((m) => m.label), "Refunds", "Net sales"], money: [2, 3, 4, 5, 6], numeric: [1],
      rows: [...g.map].sort(([a], [b]) => b.localeCompare(a)).map(([d, v]) => [showDate(d), v.bills, v.cash, v.upi, v.card, v.refunds, v.cash + v.upi + v.card - v.refunds]),
    };
  }
  if (report === "items") {
    const g = group(() => ({ qty: 0, sales: 0, cost: 0 }));
    const add = (productId: string, batchId: string, qty: number, taxable: number) => {
      const v = g.get(productId);
      v.qty += qty;
      v.sales += taxable;
      v.cost += (qty * batchOf(s, batchId).purchaseRatePaise) / productOf(s, productId).packSize;
    };
    for (const i of bills) for (const l of i.lines) add(l.productId, l.batchId, l.qty, l.taxablePaise);
    for (const c of notes) for (const l of c.lines) { const o = lineOf(c, l.invoiceLineId); add(o.productId, o.batchId, -l.qty, -l.taxablePaise); }
    return {
      empty: "No sales in these dates.", head: ["Medicine", "Units sold", "Sales before GST", "Cost", "Margin"], money: [2, 3, 4], numeric: [1],
      rows: [...g.map].sort(([, a], [, b]) => b.sales - a.sales).map(([id, v]) => [productOf(s, id).name, v.qty, v.sales, Math.round(v.cost), v.sales - Math.round(v.cost)]),
    };
  }
  if (report === "doctors") {
    const g = group(() => ({ bills: 0, sales: 0 }));
    for (const i of bills) { const v = g.get(i.doctor?.name ?? "No doctor"); v.bills += 1; v.sales += i.totals.payablePaise; }
    return {
      empty: "No sales in these dates.", head: ["Doctor", "Bills", "Sales"], money: [2], numeric: [1],
      rows: [...g.map].sort(([, a], [, b]) => b.sales - a.sales).map(([name, v]) => [name, v.bills, v.sales]),
    };
  }
  if (report === "gst") {
    const g = group(() => ({ qty: 0, taxable: 0, cgst: 0, sgst: 0 }));
    const add = (hsn: string, rate: number, sign: 1 | -1, l: { qty: number; taxablePaise: number; cgstPaise: number; sgstPaise: number }) => {
      const v = g.get(`${hsn}|${rate}`);
      v.qty += sign * l.qty; v.taxable += sign * l.taxablePaise; v.cgst += sign * l.cgstPaise; v.sgst += sign * l.sgstPaise;
    };
    for (const i of bills) for (const l of i.lines) add(productOf(s, l.productId).hsn, l.gstRateBp, 1, l);
    for (const c of notes) for (const l of c.lines) { const o = lineOf(c, l.invoiceLineId); add(productOf(s, o.productId).hsn, o.gstRateBp, -1, l); }
    return {
      empty: "No sales in these dates.", head: ["HSN", "GST rate", "Units", "Taxable value", "CGST", "SGST", "Total"], money: [3, 4, 5, 6], numeric: [2],
      rows: [...g.map].map(([k, v]) => { const [hsn, rate] = k.split("|"); return [hsn, `${Number(rate) / 100}%`, v.qty, v.taxable, v.cgst, v.sgst, v.taxable + v.cgst + v.sgst]; }),
    };
  }
  if (report === "stock") {
    return {
      empty: "No stock.", head: ["Medicine", "Store", "Units", "Value at cost", "Value at MRP"], money: [3, 4], numeric: [2],
      rows: s.products.flatMap((p) => s.stores.flatMap((t) => {
        const own = s.batches.filter((b) => b.productId === p.id).map((b) => ({ b, qty: act.batchStock(s, stock, b.id, t.id) }));
        const qty = own.reduce((n, r) => n + r.qty, 0);
        const value = (k: "purchaseRatePaise" | "mrpPaise") => own.reduce((n, r) => n + Math.round((r.qty * r.b[k]) / p.packSize), 0);
        return qty ? [[p.name, storeName(s, t.id), qty, value("purchaseRatePaise"), value("mrpPaise")]] : [];
      })),
    };
  }
  if (report === "h1") {
    return {
      empty: "No Schedule H1 sales in these dates.", head: ["Date", "Bill", "Medicine", "Batch", "Units", "Patient", "Prescriber", "Reg. no."], money: [], numeric: [4],
      rows: s.invoices.filter((i) => inRange(i.at)).reverse().flatMap((i) => i.lines.filter((l) => productOf(s, l.productId).schedule === "H1").map((l) => [
        showDate(i.at), i.no + (i.cancelled ? " (cancelled)" : ""), productOf(s, l.productId).name, batchOf(s, l.batchId).batchNo, l.qty,
        `${i.patient.name}, ${i.patient.address ?? ""}`, i.doctor?.name ?? "", i.doctor?.regNo ?? "",
      ])),
    };
  }
  // Narcotic register: every movement, with the balance of that batch in that store.
  const balance = new Map<string, number>();
  const rows = s.movements.filter((m) => ["NDPS", "X"].includes(productOf(s, batchOf(s, m.batchId).productId).schedule)).map((m) => {
    const k = `${m.batchId}|${m.storeId}`;
    balance.set(k, (balance.get(k) ?? 0) + m.qty);
    const b = batchOf(s, m.batchId);
    return { at: m.at, row: [showDate(m.at), productOf(s, b.productId).name, b.batchNo, storeName(s, m.storeId), m.ref, m.qty, balance.get(k)!, staffName(s, m.by)] };
  });
  return {
    empty: "No narcotic movements in these dates.", head: ["Date", "Medicine", "Batch", "Store", "Reference", "Units", "Balance", "Entered by"], money: [], numeric: [5, 6],
    rows: rows.filter((r) => inRange(r.at)).map((r) => r.row).reverse(),
  };
}

function Reports() {
  const { s } = useDb();
  const today = useToday();
  const [report, setReport] = useState<Report>("daily");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const from = range?.from ?? addDays(today, -13);
  const to = range?.to ?? today;
  const sheet = useSheet(report, from, to);
  const title = REPORTS.find((r) => r.value === report)!.label;

  const bills = s.invoices.filter((i) => !i.cancelled && istDay(i.at) >= from && istDay(i.at) <= to);
  const refunds = s.creditNotes.filter((c) => istDay(c.at) >= from && istDay(c.at) <= to).reduce((n, c) => n + c.refundPaise, 0);
  const sales = bills.reduce((n, i) => n + i.totals.payablePaise, 0);

  const columns: Column<(string | number)[]>[] = sheet.head.map((label, i) => ({
    label, main: i === 0, right: sheet.money.includes(i) || sheet.numeric.includes(i),
    cell: (r) => (sheet.money.includes(i) ? rupees(Number(r[i])) : typeof r[i] === "number" ? count(r[i]) : <Two top={r[i]} />),
  }));

  const download = () => {
    const url = URL.createObjectURL(new Blob(["\ufeff", toCsv(sheet)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `DEMO ${title} ${from} to ${to}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Demo report downloaded.");
  };

  return (
    <>
      <PageHead title="Reports & registers">
        <Button variant="primary" icon={Download} disabled={!sheet.rows.length} onClick={download}>Download CSV</Button>
      </PageHead>
      <Metrics items={[
        { label: "Bills", value: count(bills.length) },
        { label: "Gross sales", value: rupeesShort(sales) },
        { label: "Refunds", value: rupeesShort(refunds) },
        { label: "Average bill", value: rupeesShort(bills.length ? Math.round(sales / bills.length) : 0) },
      ]} />
      <div>
        <Tabs label="Report" value={report} onChange={setReport} options={REPORTS} />
        {report !== "stock" && (
          <div className={x.patient} style={{ maxWidth: 440, marginBottom: 28, gridTemplateColumns: "1fr 1fr" }}>
            <Field label="From"><Input type="date" max={to} value={from} onChange={(e) => e.target.value && setRange({ from: e.target.value, to })} /></Field>
            <Field label="To"><Input type="date" min={from} max={today} value={to} onChange={(e) => e.target.value && setRange({ from, to: e.target.value })} /></Field>
          </div>
        )}
        <Table rows={sheet.rows} columns={columns} rowKey={(r) => String(sheet.rows.indexOf(r))} label={title} empty={sheet.empty} size={15} reset={`${report}${from}${to}`} />
      </div>
    </>
  );
}

export default function ReportsPage() {
  return <Screen title="Reports & registers"><Reports /></Screen>;
}
