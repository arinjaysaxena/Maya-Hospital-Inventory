"use client";

import { useState } from "react";
import { Eye, Plus, Trash2 } from "lucide-react";
import {
  Badge, Button, Dialog, Empty, Facts, Field, FormGrid, IconButton, Input, PageHead, Picker, SearchBox, Select, Table, Tabs, Toolbar, Two,
} from "@/components/ui";
import { batchOf, productHits, productOf, staffName } from "@/components/records";
import { Screen } from "@/components/screen";
import * as act from "@/lib/demo/actions";
import { change, notify, useDb, useToday } from "@/lib/demo/store";
import { count, packs, parseQty, parseRupees, rupees, showDate, showMonth } from "@/lib/domain/format";
import ui from "@/components/styles/ui.module.css";
import x from "@/components/styles/extra.module.css";

type Entry = { key: string; productId: string; batchNo: string; expiry: string; packs: string; free: string; rate: string; mrp: string };
const SUPPLIER_NONE = { value: "", label: "Choose a supplier" };

function PurchaseDialog({ start, onClose }: { start: string[]; onClose: () => void }) {
  const { s, stock } = useDb();
  const today = useToday();
  const blank = (productId: string): Entry => {
    const last = s.batches.filter((b) => b.productId === productId).at(-1);
    return {
      key: crypto.randomUUID(), productId, batchNo: "", expiry: "", packs: "", free: "",
      rate: last ? (last.purchaseRatePaise / 100).toFixed(2) : "", mrp: last ? (last.mrpPaise / 100).toFixed(2) : "",
    };
  };
  const [supplierId, setSupplier] = useState("");
  const [invoiceNo, setNo] = useState("");
  const [invoiceDate, setDate] = useState(today);
  const [lines, setLines] = useState<Entry[]>(() => start.map(blank));
  const set = (key: string, k: keyof Entry) => (e: { target: { value: string } }) =>
    setLines(lines.map((l) => (l.key === key ? { ...l, [k]: e.target.value } : l)));

  const sums = lines.map((l) => {
    const taxable = (parseQty(l.packs) ?? 0) * (parseRupees(l.rate) ?? 0);
    return { taxable, gst: Math.round((taxable * productOf(s, l.productId).gstRateBp) / 10000) };
  });
  const taxable = sums.reduce((n, l) => n + l.taxable, 0);
  const gst = sums.reduce((n, l) => n + l.gst, 0);

  return (
    <Dialog
      wide title="Enter purchase" description="Copy the supplier’s invoice. Stock is added to the main pharmacy." onClose={onClose}
      onSubmit={() => {
        if (!supplierId) throw new Error("Choose a supplier");
        const parsed = lines.map((l) => {
          const name = productOf(s, l.productId).name;
          const qty = parseQty(l.packs);
          const free = l.free.trim() === "" || l.free.trim() === "0" ? 0 : parseQty(l.free);
          const ratePaise = parseRupees(l.rate);
          const mrpPaise = parseRupees(l.mrp);
          if (qty === null || free === null) throw new Error(`${name}: enter whole packs`);
          if (ratePaise === null || mrpPaise === null) throw new Error(`${name}: check the rate and MRP`);
          return { productId: l.productId, batchNo: l.batchNo, expiry: l.expiry, packs: qty, freePacks: free, ratePaise, mrpPaise };
        });
        const grn = change((d, now) => act.createGrn(d, now, { supplierId, invoiceNo, invoiceDate, lines: parsed }));
        notify(`${grn.invoiceNo} saved. Stock updated.`);
        onClose();
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit">Save purchase</Button></>}
    >
      <div className={x.stack} style={{ minHeight: 420 }}>
        <FormGrid>
          <Field label="Supplier" full>
            <Select value={supplierId} onChange={setSupplier} options={[SUPPLIER_NONE, ...s.suppliers.map((v) => ({ value: v.id, label: v.name }))]} />
          </Field>
          <Field label="Supplier invoice number"><Input value={invoiceNo} onChange={(e) => setNo(e.target.value)} /></Field>
          <Field label="Invoice date"><Input type="date" max={today} value={invoiceDate} onChange={(e) => setDate(e.target.value)} /></Field>
        </FormGrid>
        <Picker label="Add a medicine" onPick={(id) => setLines([...lines, blank(id)])} search={(q) => productHits(s, stock, today, q)} />
        {!lines.length && <Empty>Search for a medicine to add the first line.</Empty>}
        {lines.map((l) => {
          const p = productOf(s, l.productId);
          return (
            <section key={l.key} className={x.side} style={{ position: "static", padding: 18 }} aria-label={p.name}>
              <div className={x.tools} style={{ justifyContent: "space-between" }}>
                <Two top={p.name} sub={`${p.strength} · pack of ${p.packSize} · GST ${p.gstRateBp / 100}%`} />
                <IconButton icon={Trash2} label={`Remove ${p.name}`} tone="danger" onClick={() => setLines(lines.filter((o) => o.key !== l.key))} />
              </div>
              <div className={x.patient} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                <Field label="Batch"><Input style={{ background: "#fff" }} value={l.batchNo} onChange={set(l.key, "batchNo")} /></Field>
                <Field label="Expiry"><Input style={{ background: "#fff" }} type="month" min={today.slice(0, 7)} value={l.expiry} onChange={set(l.key, "expiry")} /></Field>
                <Field label="Packs"><Input style={{ background: "#fff" }} inputMode="numeric" value={l.packs} onChange={set(l.key, "packs")} /></Field>
                <Field label="Free packs"><Input style={{ background: "#fff" }} inputMode="numeric" placeholder="0" value={l.free} onChange={set(l.key, "free")} /></Field>
                <Field label="Rate per pack (₹)"><Input style={{ background: "#fff" }} inputMode="decimal" value={l.rate} onChange={set(l.key, "rate")} /></Field>
                <Field label="MRP per pack (₹)"><Input style={{ background: "#fff" }} inputMode="decimal" value={l.mrp} onChange={set(l.key, "mrp")} /></Field>
              </div>
            </section>
          );
        })}
        {lines.length > 0 && (
          <dl className={x.sums}>
            <div><dt>Taxable value</dt><dd>{rupees(taxable)}</dd></div>
            <div><dt>GST</dt><dd>{rupees(gst)}</dd></div>
            <div><dt>Invoice total</dt><dd>{rupees(taxable + gst)}</dd></div>
          </dl>
        )}
      </div>
    </Dialog>
  );
}

function GrnDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { s } = useDb();
  const g = s.grns.find((v) => v.id === id);
  if (!g) return null;
  const supplier = s.suppliers.find((v) => v.id === g.supplierId)!;
  return (
    <Dialog wide title={`${supplier.name} · ${g.invoiceNo}`} description={`Entered ${showDate(g.at)} by ${staffName(s, g.by)}`} onClose={onClose}>
      <Facts items={[["Invoice date", showDate(g.invoiceDate)], ["Supplier GSTIN", supplier.gstin], ["Taxable value", rupees(g.taxablePaise)], ["GST", rupees(g.gstPaise)], ["Invoice total", rupees(g.totalPaise)]]} />
      <div style={{ marginTop: 24 }}>
        <Table
          rows={g.lines} rowKey={(l) => l.batchId} label="Purchase lines" empty=""
          columns={[
            { label: "Medicine", main: true, width: "36%", cell: (l) => <Two top={productOf(s, l.productId).name} sub={`Batch ${batchOf(s, l.batchId).batchNo} · ${showMonth(batchOf(s, l.batchId).expiry)}`} /> },
            { label: "Packs", right: true, cell: (l) => `${l.packs}${l.freePacks ? ` + ${l.freePacks} free` : ""}` },
            { label: "Rate", right: true, cell: (l) => rupees(l.ratePaise) },
            { label: "Amount", right: true, cell: (l) => rupees(l.taxablePaise + l.gstPaise) },
          ]}
        />
      </div>
    </Dialog>
  );
}

function Purchase() {
  const { s, stock } = useDb();
  const today = useToday();
  const [tab, setTab] = useState<"entries" | "reorder" | "suppliers">("entries");
  const [q, setQ] = useState("");
  const [entry, setEntry] = useState<string[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const supplier = (id: string) => s.suppliers.find((v) => v.id === id)?.name ?? "";
  const text = q.trim().toLowerCase();
  const low = s.products.map((p) => ({ p, left: act.sellableStock(s, stock, p.id, today) })).filter(({ p, left }) => left < p.minUnits);

  return (
    <>
      <PageHead title="Purchase entry">
        <Button variant="primary" icon={Plus} onClick={() => setEntry([])}>Enter purchase</Button>
      </PageHead>
      <div>
        <Tabs label="Purchase section" value={tab} onChange={setTab} options={[{ value: "entries", label: "Purchases" }, { value: "reorder", label: `To reorder (${low.length})` }, { value: "suppliers", label: "Suppliers" }]} />
        {tab === "entries" && (
          <>
            <Toolbar><SearchBox value={q} onChange={setQ} placeholder="Search invoice number or supplier" /></Toolbar>
            <Table
              rows={s.grns.filter((g) => `${g.invoiceNo} ${supplier(g.supplierId)}`.toLowerCase().includes(text)).reverse()}
              rowKey={(g) => g.id} label="Purchases" empty="No purchases match." reset={text}
              columns={[
                { label: "Invoice", width: "18%", cell: (g) => <Two top={g.invoiceNo} sub={showDate(g.invoiceDate)} /> },
                { label: "Supplier", main: true, cell: (g) => <Two top={supplier(g.supplierId)} sub={`Entered by ${staffName(s, g.by)}`} /> },
                { label: "Medicines", width: 120, right: true, cell: (g) => g.lines.length },
                { label: "GST", width: 130, right: true, cell: (g) => rupees(g.gstPaise) },
                { label: "Total", width: 150, right: true, cell: (g) => rupees(g.totalPaise) },
                { label: "Open", width: 90, actions: true, cell: (g) => <IconButton icon={Eye} label={`Open ${g.invoiceNo}`} onClick={() => setOpen(g.id)} /> },
              ]}
            />
          </>
        )}
        {tab === "reorder" && (
          <>
            {low.length > 0 && <Toolbar><Button icon={Plus} onClick={() => setEntry(low.map((l) => l.p.id))}>Enter a purchase with all of these</Button></Toolbar>}
            <Table
              rows={low} rowKey={(r) => r.p.id} label="Medicines to reorder" empty="Everything is above its reorder level."
              columns={[
                { label: "Medicine", main: true, width: "34%", cell: ({ p }) => <Two top={p.name} sub={`${p.salt} · ${p.strength}`} /> },
                { label: "In stock", right: true, cell: ({ p, left }) => <Badge tone={left ? "warn" : "bad"}>{left ? packs(left, p.packSize) : "None"}</Badge> },
                { label: "Reorder level", right: true, cell: ({ p }) => count(p.minUnits) },
                { label: "Suggested packs", right: true, cell: ({ p, left }) => count(Math.ceil((p.minUnits * 2 - left) / p.packSize)) },
              ]}
            />
          </>
        )}
        {tab === "suppliers" && (
          <ul className={ui.cards}>
            {s.suppliers.map((v) => {
              const bought = s.grns.filter((g) => g.supplierId === v.id);
              return (
                <li key={v.id} className={x.side} style={{ position: "static" }}>
                  <h2 style={{ fontSize: 18 }}>{v.name}</h2>
                  <Facts items={[["GSTIN", v.gstin], ["Drug licence", v.licence], ["Phone", v.phone], ["Payment terms", `${v.termsDays} days`], ["Purchases", count(bought.length)], ["Total bought", rupees(bought.reduce((n, g) => n + g.totalPaise, 0))]]} />
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {entry && <PurchaseDialog start={entry} onClose={() => setEntry(null)} />}
      {open && <GrnDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export default function PurchasePage() {
  return <Screen title="Purchase entry"><Purchase /></Screen>;
}
