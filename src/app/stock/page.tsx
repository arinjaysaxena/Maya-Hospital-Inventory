"use client";

import { useState } from "react";
import { Eye, ShieldAlert, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Badge, Button, Dialog, Facts, IconButton, Metrics, PageHead, SearchBox, Select, Table, Tabs, Toolbar, Two } from "@/components/ui";
import { AdjustDialog, batchOf, expiryState, matchProduct, productOf, ScheduleBadge, staffName, storeName } from "@/components/records";
import { Screen } from "@/components/screen";
import * as act from "@/lib/demo/actions";
import { change, notify, useDb, useToday } from "@/lib/demo/store";
import type { Batch, MovementType } from "@/lib/demo/types";
import { daysToExpiry } from "@/lib/domain/dates";
import { count, packs, rupees, rupeesShort, showDate, showMonth, showTime } from "@/lib/domain/format";

const MOVES: Record<MovementType, string> = {
  opening: "Opening stock", purchase: "Purchase", sale: "Sale", sale_return: "Sale return", sale_cancel: "Bill cancelled",
  tab_issue: "Package issue", tab_return: "Package return", transfer_out: "Transfer out", transfer_in: "Transfer in", adjustment: "Adjustment",
};
const LEVELS = [{ value: "all", label: "All stock levels" }, { value: "low", label: "Low or out of stock" }, { value: "out", label: "Out of stock" }];
const EXPIRY = [
  { value: "all", label: "Any expiry" }, { value: "30", label: "Within 30 days" }, { value: "60", label: "Within 60 days" },
  { value: "90", label: "Within 90 days" }, { value: "blocked", label: "Expired or quarantined" },
];

function QuarantineButton({ b }: { b: Batch }) {
  const today = useToday();
  if (act.isExpired(b, today)) return null;
  return (
    <IconButton
      icon={b.quarantined ? ShieldCheck : ShieldAlert} label={`${b.quarantined ? "Release" : "Quarantine"} batch ${b.batchNo}`}
      onClick={() => {
        try {
          change((d, now) => act.setQuarantine(d, now, b.id, !b.quarantined));
          notify(`Batch ${b.batchNo} ${b.quarantined ? "released" : "quarantined"}.`);
        } catch (e) {
          notify((e as Error).message);
        }
      }}
    />
  );
}

function Stock() {
  const { s, stock } = useDb();
  const today = useToday();
  const [tab, setTab] = useState<"medicines" | "batches" | "moves">("medicines");
  const [store, setStore] = useState("all");
  const [level, setLevel] = useState("all");
  const [expiry, setExpiry] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<{ batchId: string; storeId: string } | null>(null);

  const qtyOf = (b: Batch) => act.batchStock(s, stock, b.id, store);
  const held = s.batches.map((b) => ({ b, p: productOf(s, b.productId), qty: qtyOf(b), days: daysToExpiry(b.expiry, today) }));
  const usable = (productId: string) => held.reduce((n, h) => (h.p.id === productId && act.isSellable(h.b, today) ? n + h.qty : n), 0);
  const medicines = s.products.filter((p) => matchProduct(p, q)).map((p) => ({ p, qty: usable(p.id) }))
    .filter(({ p, qty }) => level === "all" || (level === "out" ? qty === 0 : qty < p.minUnits));
  const blocked = (h: (typeof held)[number]) => h.days < 0 || h.b.quarantined;
  const batches = held
    .filter((h) => h.qty !== 0 && (matchProduct(h.p, q) || h.b.batchNo.toLowerCase().includes(q.trim().toLowerCase())))
    .filter((h) => expiry === "all" || (expiry === "blocked" ? blocked(h) : h.days >= 0 && h.days <= Number(expiry)))
    .sort((a, b) => a.b.expiry.localeCompare(b.b.expiry));
  const moves = s.movements.filter((m) => {
    const b = batchOf(s, m.batchId);
    return (store === "all" || m.storeId === store)
      && (matchProduct(productOf(s, b.productId), q) || `${b.batchNo} ${m.ref}`.toLowerCase().includes(q.trim().toLowerCase()));
  }).reverse();
  const value = held.reduce((n, h) => n + Math.round((h.qty * h.b.purchaseRatePaise) / h.p.packSize), 0);
  const detail = open ? productOf(s, open) : null;
  const reset = `${q}|${store}|${level}|${expiry}`;

  return (
    <>
      <PageHead title="Stock & expiry" />
      <Metrics items={[
        { label: "Stock value at cost", value: rupeesShort(value) },
        { label: "Medicines in stock", value: count(s.products.filter((p) => usable(p.id) > 0).length) },
        { label: "Expiring in 90 days", value: count(held.filter((h) => h.qty > 0 && h.days >= 0 && h.days <= 90).length) },
        { label: "Expired or quarantined", value: count(held.filter((h) => h.qty > 0 && blocked(h)).length) },
      ]} />
      <div>
        <Tabs label="Stock view" value={tab} onChange={setTab} options={[{ value: "medicines", label: "Medicines" }, { value: "batches", label: "Batches & expiry" }, { value: "moves", label: "Stock movements" }]} />
        <Toolbar>
          <SearchBox value={q} onChange={setQ} placeholder="Search medicine, salt or batch" />
          <div style={{ width: 210 }}>
            <Select aria-label="Store" value={store} onChange={setStore} options={[{ value: "all", label: "All stores" }, ...s.stores.map((t) => ({ value: t.id, label: t.name }))]} />
          </div>
          {tab === "medicines" && <div style={{ width: 210 }}><Select aria-label="Stock level" value={level} onChange={setLevel} options={LEVELS} /></div>}
          {tab === "batches" && <div style={{ width: 230 }}><Select aria-label="Expiry" value={expiry} onChange={setExpiry} options={EXPIRY} /></div>}
        </Toolbar>
        {tab === "medicines" && (
          <Table
            rows={medicines} rowKey={(r) => r.p.id} label="Medicines" empty="No medicines match." reset={reset}
            columns={[
              { label: "Medicine", main: true, width: "32%", cell: ({ p }) => <Two top={p.name} sub={`${p.salt} · ${p.strength}`} /> },
              { label: "Schedule", width: 120, cell: ({ p }) => <ScheduleBadge p={p} /> },
              { label: "Rack", width: 80, cell: ({ p }) => p.rack },
              { label: "In stock", right: true, cell: ({ p, qty }) => <Two top={qty ? packs(qty, p.packSize) : "None"} sub={`${count(qty)} ${p.unit}s`} /> },
              { label: "Status", width: 140, cell: ({ p, qty }) => <Badge tone={!qty ? "bad" : qty < p.minUnits ? "warn" : "ok"}>{!qty ? "Out of stock" : qty < p.minUnits ? "Low" : "In stock"}</Badge> },
              { label: "Open", width: 90, actions: true, cell: ({ p }) => <IconButton icon={Eye} label={`Open ${p.name}`} onClick={() => setOpen(p.id)} /> },
            ]}
          />
        )}
        {tab === "batches" && (
          <Table
            rows={batches} rowKey={(r) => r.b.id} label="Batches" empty="No batches match." reset={reset}
            columns={[
              { label: "Medicine", main: true, width: "28%", cell: ({ b, p }) => <Two top={p.name} sub={`Batch ${b.batchNo}`} /> },
              { label: "Expiry", width: 120, cell: ({ b }) => showMonth(b.expiry) },
              { label: "Status", width: 150, cell: ({ b }) => <Badge tone={expiryState(b, today).tone}>{expiryState(b, today).label}</Badge> },
              { label: "Quantity", right: true, cell: ({ p, qty }) => packs(qty, p.packSize) },
              { label: "MRP", right: true, width: 110, cell: ({ b }) => rupees(b.mrpPaise) },
              {
                label: "Actions", width: 130, actions: true, cell: ({ b }) => (
                  <>
                    <QuarantineButton b={b} />
                    <IconButton icon={SlidersHorizontal} label={`Adjust batch ${b.batchNo}`} onClick={() => setAdjust({ batchId: b.id, storeId: store === "all" ? act.MAIN : store })} />
                  </>
                ),
              },
            ]}
          />
        )}
        {tab === "moves" && (
          <Table
            rows={moves} rowKey={(m) => m.id} label="Stock movements" empty="No movements match." reset={reset}
            columns={[
              { label: "When", width: "18%", cell: (m) => <Two top={showDate(m.at)} sub={showTime(m.at)} /> },
              { label: "Medicine", main: true, cell: (m) => <Two top={productOf(s, batchOf(s, m.batchId).productId).name} sub={`Batch ${batchOf(s, m.batchId).batchNo} · ${storeName(s, m.storeId)}`} /> },
              { label: "Type", width: 150, cell: (m) => MOVES[m.type] },
              { label: "Reference", cell: (m) => <Two top={m.ref} sub={staffName(s, m.by)} /> },
              { label: "Units", width: 110, right: true, cell: (m) => `${m.qty > 0 ? "+" : "−"}${count(Math.abs(m.qty))}` },
            ]}
          />
        )}
      </div>
      {detail && !adjust && (
        <Dialog wide title={detail.name} description={`${detail.salt} · ${detail.strength} · ${detail.form}`} onClose={() => setOpen(null)}>
          <Facts items={[
            ["Manufacturer", detail.manufacturer], ["Pack", `${detail.packSize} ${detail.unit}${detail.packSize > 1 ? "s" : ""}`], ["HSN", detail.hsn],
            ["GST", `${detail.gstRateBp / 100}%`], ["Reorder level", count(detail.minUnits)], ["Rack", detail.rack],
          ]} />
          <div style={{ marginTop: 24 }}>
            <Table
              rows={s.batches.filter((b) => b.productId === detail.id).flatMap((b) => s.stores.map((t) => ({ b, t, qty: act.batchStock(s, stock, b.id, t.id) }))).filter((r) => r.qty !== 0).sort((a, b) => a.b.expiry.localeCompare(b.b.expiry))}
              rowKey={(r) => `${r.b.id}${r.t.id}`} label="Batches of this medicine" empty="No stock in any store."
              columns={[
                { label: "Batch", main: true, cell: ({ b, t }) => <Two top={b.batchNo} sub={t.name} /> },
                { label: "Expiry", cell: ({ b }) => <Two top={showMonth(b.expiry)} sub={expiryState(b, today).label} /> },
                { label: "Quantity", right: true, cell: ({ qty }) => packs(qty, detail.packSize) },
                { label: "MRP", right: true, cell: ({ b }) => rupees(b.mrpPaise) },
                { label: "Adjust", actions: true, width: 130, cell: ({ b, t }) => <Button small onClick={() => setAdjust({ batchId: b.id, storeId: t.id })}>Adjust</Button> },
              ]}
            />
          </div>
        </Dialog>
      )}
      {adjust && <AdjustDialog {...adjust} onClose={() => setAdjust(null)} />}
    </>
  );
}

export default function StockPage() {
  return <Screen title="Stock & expiry"><Stock /></Screen>;
}
