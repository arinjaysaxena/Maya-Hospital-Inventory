"use client";

/** Look-ups, pickers and dialogs shared by more than one screen. */
import Image from "next/image";
import { useState } from "react";
import { Ban, Printer, Undo2 } from "lucide-react";
import * as act from "@/lib/demo/actions";
import { change, notify, useDb } from "@/lib/demo/store";
import type { Batch, CreditNote, DemoState, Invoice, PayMode, Product } from "@/lib/demo/types";
import { amountInWords } from "@/lib/domain/gst";
import { daysToExpiry } from "@/lib/domain/dates";
import { count, parseQty, rupees, showDate, showMonth, showTime } from "@/lib/domain/format";
import { Badge, Button, Dialog, Field, Input, Select, type Hit, type Tone } from "./ui";
import rc from "./styles/receipt.module.css";
import x from "./styles/extra.module.css";

export const productOf = (s: DemoState, id: string) => s.products.find((p) => p.id === id) as Product;
export const batchOf = (s: DemoState, id: string) => s.batches.find((b) => b.id === id) as Batch;
export const staffName = (s: DemoState, id?: string) => s.staff.find((u) => u.id === id)?.name ?? "";
export const storeName = (s: DemoState, id: string) => s.stores.find((t) => t.id === id)?.name ?? id;

export const PAY_MODES: { value: PayMode; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
];
export const payLabel = (m: PayMode) => PAY_MODES.find((p) => p.value === m)!.label;

export const matchProduct = (p: Product, q: string) =>
  `${p.name} ${p.salt} ${p.strength} ${p.manufacturer}`.toLowerCase().includes(q.trim().toLowerCase());

/** Search by brand or salt; names that start with the text come first. */
export function productHits(s: DemoState, stock: act.StockMap, today: string, q: string): Hit[] {
  const rank = (p: Product) => (p.name.toLowerCase().startsWith(q) ? 0 : p.salt.toLowerCase().startsWith(q) ? 1 : 2);
  return s.products.filter((p) => matchProduct(p, q)).sort((a, b) => rank(a) - rank(b)).map((p) => {
    const left = act.sellableStock(s, stock, p.id, today);
    return {
      id: p.id, title: p.name, meta: `${p.salt} · ${p.strength} · ${p.form}`,
      side: <Badge tone={left === 0 ? "bad" : left < p.minUnits ? "warn" : "ok"}>{left ? `${count(left)} in stock` : "Out of stock"}</Badge>,
    };
  });
}

export function expiryState(b: Batch, today: string): { label: string; tone: Tone } {
  const d = daysToExpiry(b.expiry, today);
  if (d < 0) return { label: "Expired", tone: "bad" };
  if (b.quarantined) return { label: "Quarantined", tone: "bad" };
  if (d <= 90) return { label: `${d} days left`, tone: "warn" };
  return { label: "Good", tone: "ok" };
}

export const ScheduleBadge = ({ p }: { p: Product }) =>
  p.schedule === "none" ? <Badge tone="muted">OTC</Badge>
    : <Badge tone={act.PRESCRIBER_NEEDED.includes(p.schedule) ? "bad" : "info"}>{p.schedule === "NDPS" ? "NDPS" : `Sch ${p.schedule}`}</Badge>;

export function billState(s: DemoState, i: Invoice): { label: string; tone: Tone } {
  if (i.cancelled) return { label: "Cancelled", tone: "bad" };
  if (s.creditNotes.some((c) => c.invoiceId === i.id)) return { label: "Returned", tone: "warn" };
  return { label: "Paid", tone: "ok" };
}

/* ───────────── One bill: print, return, cancel ───────────── */

function ReturnDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const { s } = useDb();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<PayMode>(invoice.payments[0]?.mode ?? "cash");
  return (
    <Dialog
      title={`Return on ${invoice.no}`} description="Stock goes back into the same batch and a credit note is made." onClose={onClose}
      onSubmit={() => {
        const lines = Object.entries(qty).filter(([, v]) => v.trim()).map(([lineId, v]) => {
          const n = parseQty(v);
          if (n === null) throw new Error("Return quantities must be whole numbers above 0");
          return { lineId, qty: n };
        });
        const note = change((d, now) => act.createCreditNote(d, now, { invoiceId: invoice.id, reason, mode, lines }));
        notify(`${note.no} saved. Refund ${rupees(note.refundPaise)} by ${payLabel(note.mode)}.`);
        onClose();
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Back</Button><Button variant="primary" type="submit" icon={Undo2}>Save return</Button></>}
    >
      <div className={x.stack}>
        {invoice.lines.map((l) => {
          const p = productOf(s, l.productId);
          const left = l.qty - act.returnedQty(s, l.id);
          return (
            <Field key={l.id} label={`${p.name} · batch ${batchOf(s, l.batchId).batchNo}`} hint={left ? `Up to ${left} ${p.unit}${left > 1 ? "s" : ""}` : "Already returned"}>
              <Input inputMode="numeric" disabled={!left} placeholder="0" value={qty[l.id] ?? ""} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
            </Field>
          );
        })}
        <Field label="Refund by"><Select value={mode} options={PAY_MODES} onChange={(v) => setMode(v as PayMode)} /></Field>
        <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Doctor changed the medicine" /></Field>
      </div>
    </Dialog>
  );
}

function CancelDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <Dialog
      title={`Cancel ${invoice.no}?`} description="The bill number is kept and marked cancelled. Stock goes back." onClose={onClose}
      onSubmit={() => {
        change((d, now) => act.cancelInvoice(d, now, invoice.id, reason));
        notify(`${invoice.no} cancelled.`);
        onClose();
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Keep bill</Button><Button variant="danger" type="submit" icon={Ban}>Cancel bill</Button></>}
    >
      <Field label="Reason, for the audit log"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Dialog>
  );
}

function Notes({ notes }: { notes: CreditNote[] }) {
  return notes.map((c) => (
    <p key={c.id} className={x.hitMeta}>{c.no} · {showDate(c.at)} · refund {rupees(c.refundPaise)} by {payLabel(c.mode)} · {c.reason}</p>
  ));
}

export function BillDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { s } = useDb();
  const [next, setNext] = useState<"return" | "cancel" | null>(null);
  const i = s.invoices.find((v) => v.id === id);
  if (!i) return null;
  if (next === "return") return <ReturnDialog invoice={i} onClose={() => setNext(null)} />;
  if (next === "cancel") return <CancelDialog invoice={i} onClose={() => setNext(null)} />;
  const t = i.totals;
  const sums: [string, number][] = [["Gross", t.grossPaise], ["Discount", -t.discountPaise], ["Taxable value", t.taxablePaise], ["CGST", t.cgstPaise], ["SGST", t.sgstPaise], ["Round off", t.roundOffPaise]];
  return (
    <Dialog
      wide title={`Bill ${i.no}`} description={`${showDate(i.at)}, ${showTime(i.at)} · ${staffName(s, i.by)}`} onClose={onClose}
      footer={
        <>
          {!i.cancelled && <Button variant="ghost" icon={Ban} onClick={() => setNext("cancel")}>Cancel bill</Button>}
          {!i.cancelled && <Button icon={Undo2} onClick={() => setNext("return")}>Return</Button>}
          <Button variant="primary" icon={Printer} onClick={() => window.print()}>Print</Button>
        </>
      }
    >
      <div className={rc.receipt} data-print-area>
        <div className={rc.receiptHead}>
          <Image src="/brand/emblem.png" alt="" width={44} height={50} />
          <div>
            <p className={rc.hospital}>Maya Hospital Pharmacy</p>
            <p className={rc.sub}>GSTIN {s.settings.gstin} · DL {s.settings.licence}</p>
          </div>
          <span style={{ marginLeft: "auto" }}><Badge tone={billState(s, i).tone}>{billState(s, i).label}</Badge></span>
        </div>
        <p className={rc.sub}>
          Bill <strong>{i.no}</strong> · {showDate(i.at)}, {showTime(i.at)}<br />
          {i.patient.name}{i.patient.uhid && ` · ${i.patient.uhid}`}{i.patient.phone && ` · ${i.patient.phone}`}
          {i.patient.address && <><br />{i.patient.address}</>}
          {i.doctor && <><br />{i.doctor.name}{i.doctor.regNo && ` · Reg. ${i.doctor.regNo}`}</>}
        </p>
        <table className={x.receiptTable}>
          <thead><tr><th>Medicine</th><th>HSN</th><th>Batch</th><th>Expiry</th><th className={x.right}>Qty</th><th className={x.right}>GST</th><th className={x.right}>Amount</th></tr></thead>
          <tbody>
            {i.lines.map((l) => {
              const p = productOf(s, l.productId);
              const b = batchOf(s, l.batchId);
              return (
                <tr key={l.id}>
                  <td>{p.name}<span className={x.hitMeta}>MRP {rupees(l.mrpPaise)}{l.packSize > 1 && ` per ${l.packSize}`}</span></td>
                  <td>{p.hsn}</td><td>{b.batchNo}</td><td>{showMonth(b.expiry)}</td>
                  <td className={x.right}>{l.qty}</td><td className={x.right}>{l.gstRateBp / 100}%</td>
                  <td className={`${x.right} ${x.num}`}>{rupees(l.lineTotalPaise)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <dl className={x.sums}>{sums.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{rupees(v)}</dd></div>)}</dl>
        <div className={rc.total}>
          <span>{amountInWords(t.payablePaise)}<br />{i.payments.map((p) => `${payLabel(p.mode)} ${rupees(p.amountPaise)}`).join(" + ")}</span>
          <strong>{rupees(t.payablePaise)}</strong>
        </div>
        {i.cancelled && <p className={x.lineError}>Cancelled {showDate(i.cancelled.at)} by {staffName(s, i.cancelled.by)}: {i.cancelled.reason}</p>}
        <Notes notes={s.creditNotes.filter((c) => c.invoiceId === i.id)} />
        <p className={rc.sub}>{s.settings.footer}</p>
      </div>
    </Dialog>
  );
}

/* ───────────── Stock adjustment ───────────── */

export function AdjustDialog({ batchId, storeId, onClose }: { batchId: string; storeId: string; onClose: () => void }) {
  const { s, stock } = useDb();
  const [dir, setDir] = useState("-1");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("Damage");
  const [note, setNote] = useState("");
  const b = batchOf(s, batchId);
  const p = productOf(s, b.productId);
  return (
    <Dialog
      title="Adjust stock" description={`${p.name} · batch ${b.batchNo} · ${storeName(s, storeId)} has ${count(act.batchStock(s, stock, b.id, storeId))} ${p.unit}s`}
      onClose={onClose}
      onSubmit={() => {
        const n = parseQty(qty);
        if (n === null) throw new Error("Enter a whole number above 0");
        const adj = change((d, now) => act.createAdjustment(d, now, { batchId, storeId, qty: n * Number(dir), reason, note: note.trim() }));
        notify(adj.status === "pending" ? "Sent to an admin for approval." : "Stock adjusted.");
        onClose();
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Back</Button><Button variant="primary" type="submit">Save adjustment</Button></>}
    >
      <div className={x.stack}>
        <Field label="Change"><Select value={dir} onChange={setDir} options={[{ value: "-1", label: "Remove from stock" }, { value: "1", label: "Add to stock" }]} /></Field>
        <Field label={`Quantity (${p.unit}s)`}><Input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
        <Field label="Reason"><Select value={reason} onChange={setReason} options={["Damage", "Breakage", "Theft", "Count correction", "Expiry", "Other"].map((v) => ({ value: v, label: v }))} /></Field>
        <Field label="Note" hint={`Above ${rupees(s.settings.approvalAbovePaise)} at cost, another admin must approve it.`}><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
      </div>
    </Dialog>
  );
}
