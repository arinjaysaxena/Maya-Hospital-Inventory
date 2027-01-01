"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Pause, Play, Plus, Trash2, Wallet } from "lucide-react";
import {
  Badge, Button, Dialog, Empty, Field, IconButton, Input, PageHead, Picker, SearchBox, Select, Table, Tabs, Toolbar, Two,
} from "@/components/ui";
import { batchOf, BillDialog, billState, PAY_MODES, payLabel, productHits, productOf, staffName } from "@/components/records";
import { Screen } from "@/components/screen";
import * as act from "@/lib/demo/actions";
import { change, notify, useDb, useToday } from "@/lib/demo/store";
import type { BillDraft, DraftLine, PayMode } from "@/lib/demo/types";
import { computeBill } from "@/lib/domain/gst";
import { count, parseQty, parseRupees, rupees, showDate, showMonth, showTime } from "@/lib/domain/format";
import x from "@/components/styles/extra.module.css";

const EMPTY: BillDraft = { patient: { name: "", phone: "", uhid: "", address: "" }, doctor: { name: "", regNo: "" }, lines: [] };

/** Prices the draft; lines that cannot be sold carry an error instead. */
function useDraft(draft: BillDraft) {
  const { s, stock } = useDb();
  const today = useToday();
  return useMemo(() => {
    const limit = act.me(s).discountLimitBp;
    const lines = draft.lines.map((l) => {
      const product = productOf(s, l.productId);
      const batch = batchOf(s, l.batchId);
      const n = parseQty(l.qty);
      const qty = n === null ? 0 : n * (l.by === "pack" ? product.packSize : 1);
      const left = act.batchStock(s, stock, batch.id, act.MAIN);
      const discountBp = l.discount.trim() === "" ? 0 : Math.round(Number(l.discount) * 100);
      let error = "";
      if (!qty) error = "Enter a quantity";
      else if (!act.isSellable(batch, today)) error = "This batch has expired or is quarantined. Choose another.";
      else if (qty > left) error = `Only ${count(left)} ${product.unit}s left in this batch. Add the medicine again to use another batch.`;
      else if (!Number.isFinite(discountBp) || discountBp < 0) error = "Check the discount";
      else if (discountBp > limit) error = `Your discount limit is ${limit / 100}%`;
      return { ...l, product, batch, qtyUnits: qty, discountBp, error, priced: error ? null : act.priceLine(product, batch, qty, discountBp) };
    });
    const priced = lines.flatMap((l) => (l.priced ? [l.priced] : []));
    return {
      lines, totals: computeBill(priced),
      needsPrescriber: lines.some((l) => act.PRESCRIBER_NEEDED.includes(l.product.schedule)),
      ok: lines.length > 0 && priced.length === lines.length,
    };
  }, [s, stock, today, draft]);
}

function PayDialog({ total, onClose, onPay }: {
  total: number; onClose: () => void; onPay: (payments: { mode: PayMode; amountPaise: number }[]) => void;
}) {
  const [mode, setMode] = useState<PayMode | "split">("cash");
  const [tendered, setTendered] = useState("");
  const [split, setSplit] = useState<Record<PayMode, string>>({ cash: "", upi: "", card: "" });
  const given = parseRupees(tendered);
  const splitSum = PAY_MODES.reduce((n, m) => n + (parseRupees(split[m.value] || "0") ?? 0), 0);
  return (
    <Dialog
      title="Take payment" description={`${rupees(total)} to pay`} onClose={onClose}
      onSubmit={() => {
        if (mode !== "split") {
          if (mode === "cash" && tendered.trim() && (given === null || given < total)) throw new Error("Cash received is less than the bill total");
          return onPay([{ mode, amountPaise: total }]);
        }
        const payments = PAY_MODES.map((m) => ({ mode: m.value, amountPaise: parseRupees(split[m.value] || "0") }));
        if (payments.some((p) => p.amountPaise === null)) throw new Error("Check the amounts");
        onPay(payments as { mode: PayMode; amountPaise: number }[]);
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Back</Button><Button variant="primary" type="submit">Save bill (F9)</Button></>}
    >
      <Tabs label="Payment mode" value={mode} onChange={setMode} options={[...PAY_MODES, { value: "split", label: "Split" }]} />
      {mode === "cash" && (
        <Field label="Cash received" hint={given !== null && given >= total ? `Change to give: ${rupees(given - total)}` : "Optional, to work out the change"}>
          <Input autoFocus inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} />
        </Field>
      )}
      {mode === "split" && (
        <div className={x.stack}>
          {PAY_MODES.map((m) => (
            <Field key={m.value} label={m.label}>
              <Input inputMode="decimal" placeholder="0" value={split[m.value]} onChange={(e) => setSplit({ ...split, [m.value]: e.target.value })} />
            </Field>
          ))}
          <p className={x.hitMeta}>{splitSum === total ? "Adds up to the bill total." : `${rupees(total - splitSum)} still to allocate.`}</p>
        </div>
      )}
    </Dialog>
  );
}

function NewBill({ draft, setDraft, onSaved }: {
  draft: BillDraft; setDraft: (d: BillDraft) => void; onSaved: (id: string) => void;
}) {
  const { s, stock } = useDb();
  const today = useToday();
  const [out, setOut] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"pay" | "held" | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const patientRef = useRef<HTMLInputElement>(null);
  const bill = useDraft(draft);

  const missing = !draft.patient.name.trim() ? "Enter the patient’s name"
    : bill.needsPrescriber && (!draft.doctor.name.trim() || !draft.doctor.regNo.trim() || !draft.patient.address.trim())
      ? "A Schedule H1, X or NDPS medicine needs the prescriber, registration number and patient address" : "";

  const add = (productId: string) => {
    const used = draft.lines.map((l) => l.batchId);
    const batch = act.fefo(s, stock, productId, today).find((b) => !used.includes(b.id));
    if (!batch) {
      if (used.some((id) => batchOf(s, id).productId === productId)) notify("All batches of this medicine are already on the bill.");
      else setOut(productId);
      return;
    }
    const p = productOf(s, productId);
    const full = act.batchStock(s, stock, batch.id, act.MAIN) >= p.packSize;
    const line: DraftLine = { key: crypto.randomUUID(), productId, batchId: batch.id, qty: "1", by: full ? "pack" : "unit", discount: "" };
    setDraft({ ...draft, lines: [...draft.lines, line] });
    setOut(null);
  };
  const edit = (key: string, patch: Partial<DraftLine>) =>
    setDraft({ ...draft, lines: draft.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
  const patient = (k: keyof BillDraft["patient"]) => ({
    value: draft.patient[k],
    onChange: (e: { target: { value: string } }) => setDraft({ ...draft, patient: { ...draft.patient, [k]: e.target.value } }),
  });
  const doctor = (k: keyof BillDraft["doctor"]) => ({
    value: draft.doctor[k],
    onChange: (e: { target: { value: string } }) => setDraft({ ...draft, doctor: { ...draft.doctor, [k]: e.target.value } }),
  });

  const clear = () => { setDraft(EMPTY); setOut(null); setDialog(null); };
  const pay = () => {
    if (!bill.ok) return notify(bill.lines.length ? "Fix the marked lines first." : "Add at least one medicine.");
    if (missing) return notify(missing);
    setDialog("pay");
  };
  const hold = () => {
    if (!draft.lines.length) return s.held.length ? setDialog("held") : notify("No bills on hold.");
    change((d, now) => { d.held.push({ id: crypto.randomUUID(), at: now.toISOString(), label: draft.patient.name.trim() || "No name", draft }); });
    notify("Bill put on hold.");
    clear();
  };
  const save = (payments: { mode: PayMode; amountPaise: number }[]) => {
    const { name, phone, uhid, address } = draft.patient;
    const inv = change((d, now) => act.createInvoice(d, now, {
      patient: { name: name.trim(), phone: phone.trim() || undefined, uhid: uhid.trim() || undefined, address: address.trim() || undefined },
      doctor: { name: draft.doctor.name.trim(), regNo: draft.doctor.regNo.trim() || undefined },
      lines: bill.lines.map((l) => ({ productId: l.productId, batchId: l.batchId, qty: l.qtyUnits, discountBp: l.discountBp })),
      payments,
    }));
    clear();
    notify(`${inv.no} saved.`);
    onSaved(inv.id);
  };

  // Counter shortcuts from the keyboard map in docs/ARCHITECTURE.md.
  const keys = useRef<Record<string, () => void>>({});
  useEffect(() => {
    keys.current = { F2: clear, F3: () => searchRef.current?.focus(), F4: () => patientRef.current?.focus(), F6: hold, F8: pay, F9: pay };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const run = keys.current[e.key];
      if (!run) return;
      e.preventDefault();
      const open = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (!open) run();
      else if (e.key === "F9") open.querySelector("form")?.requestSubmit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const t = bill.totals;
  const outProduct = out ? productOf(s, out) : null;
  const others = outProduct ? act.alternatives(s, stock, outProduct, today) : [];
  return (
    <>
      <div className={x.bill}>
        <div className={x.stack}>
          <div className={x.patient}>
            <Field label="Patient name"><Input ref={patientRef} {...patient("name")} /></Field>
            <Field label="Mobile"><Input inputMode="tel" placeholder="Optional" {...patient("phone")} /></Field>
            <Field label="UHID"><Input placeholder="Optional" {...patient("uhid")} /></Field>
            <Field label="Doctor"><Input placeholder={bill.needsPrescriber ? "Required" : "Optional"} {...doctor("name")} /></Field>
            {bill.needsPrescriber && (
              <>
                <Field label="Doctor’s reg. number"><Input placeholder="Required" {...doctor("regNo")} /></Field>
                <Field label="Patient address"><Input placeholder="Required" {...patient("address")} /></Field>
              </>
            )}
          </div>
          <Picker label="Search medicine or salt (F3)" inputRef={searchRef} onPick={add} search={(q) => productHits(s, stock, today, q)} />
          {outProduct && (
            <div className={x.awaiting} style={{ maxWidth: "none", padding: "18px 22px" }}>
              <p>{outProduct.name} is out of stock.{others.length ? " In stock instead:" : " No medicine with the same salt is in stock."}</p>
              {others.map(({ product, same }) => (
                <Button key={product.id} small icon={Plus} onClick={() => add(product.id)}>
                  {product.name} · {product.strength} {product.form} {same ? "(same composition)" : "(same salt, check with doctor)"}
                </Button>
              ))}
            </div>
          )}
          <div>
            {!bill.lines.length && <Empty>Search for a medicine to start the bill.</Empty>}
            {bill.lines.map((l) => (
              <div key={l.key} className={x.line}>
                <span>
                  {l.product.name}
                  <span className={x.hitMeta}>{l.product.salt} · MRP {rupees(l.batch.mrpPaise)}{l.product.schedule !== "none" && ` · Sch ${l.product.schedule}`}</span>
                </span>
                <Select
                  aria-label={`Batch for ${l.product.name}`} value={l.batchId} onChange={(batchId) => edit(l.key, { batchId })}
                  options={act.fefo(s, stock, l.productId, today)
                    .filter((b) => b.id === l.batchId || !draft.lines.some((o) => o.batchId === b.id))
                    .map((b) => ({ value: b.id, label: `${b.batchNo} · ${showMonth(b.expiry)} · ${count(act.batchStock(s, stock, b.id, act.MAIN))}` }))}
                />
                <span className={x.qty}>
                  <Input aria-label={`Quantity of ${l.product.name}`} inputMode="numeric" value={l.qty} onFocus={(e) => e.target.select()} onChange={(e) => edit(l.key, { qty: e.target.value })} />
                  <Select
                    aria-label={`Unit for ${l.product.name}`} value={l.by} onChange={(v) => edit(l.key, { by: v as DraftLine["by"] })}
                    options={l.product.packSize > 1 ? [{ value: "pack", label: `× ${l.product.packSize}` }, { value: "unit", label: "loose" }] : [{ value: l.by, label: l.product.unit }]}
                  />
                </span>
                <Input aria-label={`Discount percent on ${l.product.name}`} inputMode="decimal" placeholder="% off" value={l.discount} onChange={(e) => edit(l.key, { discount: e.target.value })} />
                <span className={`${x.right} ${x.num}`}>{l.priced ? rupees(l.priced.lineTotalPaise) : "—"}</span>
                <IconButton icon={Trash2} label={`Remove ${l.product.name}`} tone="danger" onClick={() => setDraft({ ...draft, lines: draft.lines.filter((o) => o.key !== l.key) })} />
                {l.error && <p className={x.lineError} role="alert">{l.error}</p>}
              </div>
            ))}
          </div>
          <p className={x.keys}>
            {[["F2", "New"], ["F3", "Search"], ["F4", "Patient"], ["F6", "Hold / resume"], ["F8", "Payment"], ["F9", "Save"]].map(([k, v]) => <span key={k}><kbd>{k}</kbd>{v}</span>)}
          </p>
        </div>

        <aside className={x.side} aria-label="Bill total">
          <dl className={x.sums}>
            <div><dt>Items</dt><dd>{bill.lines.length}</dd></div>
            <div><dt>Gross</dt><dd>{rupees(t.grossPaise)}</dd></div>
            <div><dt>Discount</dt><dd>{rupees(-t.discountPaise)}</dd></div>
            <div><dt>GST included</dt><dd>{rupees(t.cgstPaise + t.sgstPaise)}</dd></div>
            <div><dt>Round off</dt><dd>{rupees(t.roundOffPaise)}</dd></div>
          </dl>
          <div className={x.payable}><span>To pay</span><strong>{rupees(t.payablePaise)}</strong></div>
          <Button variant="primary" icon={Wallet} onClick={pay}>Take payment</Button>
          <Button variant="ghost" icon={Pause} disabled={!draft.lines.length} onClick={hold}>Hold bill</Button>
          {s.held.length > 0 && <Button variant="ghost" icon={Play} onClick={() => setDialog("held")}>Resume ({s.held.length})</Button>}
        </aside>
      </div>
      {dialog === "pay" && <PayDialog total={t.payablePaise} onClose={() => setDialog(null)} onPay={save} />}
      {dialog === "held" && (
        <Dialog title="Bills on hold" description={draft.lines.length ? "Hold or clear the current bill before resuming another." : undefined} onClose={() => setDialog(null)}>
          <Table
            rows={s.held} rowKey={(h) => h.id} label="Bills on hold" empty="No bills on hold."
            columns={[
              { label: "Patient", main: true, cell: (h) => <Two top={h.label} sub={`${h.draft.lines.length} items · ${showTime(h.at)}`} /> },
              {
                label: "Resume", actions: true, width: 150, cell: (h) => (
                  <Button small variant="primary" disabled={draft.lines.length > 0} onClick={() => {
                    change((d) => { d.held = d.held.filter((o) => o.id !== h.id); });
                    setDraft(h.draft);
                    setDialog(null);
                  }}>Resume</Button>
                ),
              },
            ]}
          />
        </Dialog>
      )}
    </>
  );
}

function Bills({ onOpen }: { onOpen: (id: string) => void }) {
  const { s } = useDb();
  const [q, setQ] = useState("");
  const text = q.trim().toLowerCase();
  const rows = s.invoices.filter((i) => `${i.no} ${i.patient.name} ${i.patient.phone} ${i.patient.uhid}`.toLowerCase().includes(text)).reverse();
  return (
    <>
      <Toolbar><SearchBox value={q} onChange={setQ} placeholder="Search bill number, name, phone or UHID" /></Toolbar>
      <Table
        rows={rows} rowKey={(i) => i.id} label="Bills" empty="No bills match." reset={text}
        columns={[
          { label: "Bill", width: "20%", cell: (i) => <Two top={i.no} sub={`${showDate(i.at)}, ${showTime(i.at)}`} /> },
          { label: "Patient", main: true, cell: (i) => <Two top={i.patient.name} sub={i.patient.phone} /> },
          { label: "Payment", width: "14%", cell: (i) => i.payments.map((p) => payLabel(p.mode)).join(" + ") },
          { label: "Status", width: 130, cell: (i) => <Badge tone={billState(s, i).tone}>{billState(s, i).label}</Badge> },
          { label: "Amount", width: 130, right: true, cell: (i) => rupees(i.totals.payablePaise) },
          { label: "Open", width: 90, actions: true, cell: (i) => <IconButton icon={Eye} label={`Open ${i.no}`} onClick={() => onOpen(i.id)} /> },
        ]}
      />
    </>
  );
}

function ShiftDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [v, setV] = useState<Record<PayMode, string>>({ cash: "", upi: "", card: "" });
  const [note, setNote] = useState("");
  const amount = (m: PayMode) => {
    const p = parseRupees(v[m]);
    if (p === null) throw new Error(`Enter the ${payLabel(m)} amount, 0 if none`);
    return p;
  };
  return (
    <Dialog
      title={open ? "Close shift" : "Open shift"} description={open ? "Count the drawer and check the UPI and card totals." : "Counter C1"} onClose={onClose}
      onSubmit={() => {
        if (open) {
          const counted = { cash: amount("cash"), upi: amount("upi"), card: amount("card") };
          change((d, now) => act.closeShift(d, now, counted, note));
        } else {
          const cash = amount("cash");
          change((d, now) => act.startShift(d, now, cash));
        }
        notify(open ? "Shift closed." : "Shift opened.");
        onClose();
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Back</Button><Button variant="primary" type="submit">{open ? "Close shift" : "Open shift"}</Button></>}
    >
      <div className={x.stack}>
        {PAY_MODES.filter((m) => open || m.value === "cash").map((m) => (
          <Field key={m.value} label={open ? `${m.label} counted` : "Opening cash"}>
            <Input inputMode="decimal" value={v[m.value]} onChange={(e) => setV({ ...v, [m.value]: e.target.value })} />
          </Field>
        ))}
        {open && <Field label="Note" hint="Needed if the count does not match"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
      </div>
    </Dialog>
  );
}

function Shifts() {
  const { s } = useDb();
  const [dialog, setDialog] = useState(false);
  const current = act.openShift(s);
  const due = (shift: (typeof s.shifts)[number]) => shift.closed?.expected ?? act.expectedTakings(s, shift, "9999");
  const sum = (r: Record<PayMode, number>) => r.cash + r.upi + r.card;
  return (
    <>
      <Toolbar><Button variant="primary" onClick={() => setDialog(true)}>{current ? "Close current shift" : "Open shift"}</Button></Toolbar>
      <Table
        rows={[...s.shifts].reverse()} rowKey={(r) => r.id} label="Shifts" empty="No shifts yet."
        columns={[
          { label: "Opened", main: true, cell: (r) => <Two top={`${showDate(r.openedAt)}, ${showTime(r.openedAt)}`} sub={staffName(s, r.by)} /> },
          { label: "Expected cash", right: true, cell: (r) => rupees(due(r).cash) },
          { label: "Expected UPI", right: true, cell: (r) => rupees(due(r).upi) },
          { label: "Expected card", right: true, cell: (r) => rupees(due(r).card) },
          { label: "Difference", right: true, cell: (r) => (r.closed ? rupees(sum(r.closed.counted) - sum(r.closed.expected)) : "—") },
          { label: "Status", width: 130, cell: (r) => <Two top={<Badge tone={r.closed ? "muted" : "ok"}>{r.closed ? "Closed" : "Open"}</Badge>} sub={r.closed?.note} /> },
        ]}
      />
      {dialog && <ShiftDialog open={Boolean(current)} onClose={() => setDialog(false)} />}
    </>
  );
}

function Billing() {
  const [tab, setTab] = useState<"new" | "bills" | "shifts">("new");
  const [bill, setBill] = useState<string | null>(null);
  // Held here so a half-entered bill is not lost when looking something up in another tab.
  const [draft, setDraft] = useState<BillDraft>(EMPTY);
  return (
    <>
      <PageHead title="Billing" />
      <div>
        <Tabs label="Billing section" value={tab} onChange={setTab} options={[{ value: "new", label: "New bill" }, { value: "bills", label: "Bills & returns" }, { value: "shifts", label: "Shift" }]} />
        {tab === "bills" && <Bills onOpen={setBill} />}
        {tab === "shifts" && <Shifts />}
        {tab === "new" && <NewBill draft={draft} setDraft={setDraft} onSaved={setBill} />}
      </div>
      {bill && <BillDialog id={bill} onClose={() => setBill(null)} />}
    </>
  );
}

export default function BillingPage() {
  return <Screen title="Billing"><Billing /></Screen>;
}
