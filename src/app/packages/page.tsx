"use client";

import { useState } from "react";
import { Lock, PackagePlus, Plus, Undo2 } from "lucide-react";
import { Badge, Button, Dialog, Empty, Facts, Field, FormGrid, IconButton, Input, PageHead, Picker, Select, Table, Tabs, Two } from "@/components/ui";
import { batchOf, productHits, productOf } from "@/components/records";
import { Screen } from "@/components/screen";
import * as act from "@/lib/demo/actions";
import { change, notify, useDb, useToday } from "@/lib/demo/store";
import type { DemoState, Tab } from "@/lib/demo/types";
import { count, parseQty, rupees, showDate } from "@/lib/domain/format";
import ui from "@/components/styles/ui.module.css";
import x from "@/components/styles/extra.module.css";

function usage(s: DemoState, t: Tab) {
  const pack = s.packages.find((k) => k.id === t.packageId)!;
  const value = act.tabValue(t);
  const pct = Math.round((value / pack.pricePaise) * 100);
  return { pack, value, pct, tone: pct >= 100 ? "bad" as const : pct >= pack.alertPct ? "warn" as const : "ok" as const };
}

function Meter({ tab }: { tab: Tab }) {
  const { s } = useDb();
  const { pct, tone, value, pack } = usage(s, tab);
  return (
    <div>
      <div className={x.meter} data-tone={tone} role="meter" aria-label="Package used" aria-valuenow={Math.min(100, pct)} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <p className={x.hitMeta} style={{ marginTop: 8 }}>{rupees(value)} of {rupees(pack.pricePaise)} at MRP · {pct}%</p>
    </div>
  );
}

function OpenTabDialog({ onClose, onOpened }: { onClose: () => void; onOpened: (id: string) => void }) {
  const { s } = useDb();
  const [f, setF] = useState({ name: "", uhid: "", doctor: "", ward: "", packageId: s.packages[0].id });
  const bind = (k: "name" | "uhid" | "doctor" | "ward") => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  return (
    <Dialog
      title="Open package tab" description="Medicines issued to this patient are tracked against the package price." onClose={onClose}
      onSubmit={() => {
        const tab = change((d, now) => act.openTab(d, now, {
          patient: { name: f.name.trim(), uhid: f.uhid.trim() }, packageId: f.packageId, doctor: f.doctor.trim(), ward: f.ward.trim(),
        }));
        notify(`${tab.no} opened.`);
        onOpened(tab.id);
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit">Open tab</Button></>}
    >
      <FormGrid>
        <Field label="Patient name"><Input {...bind("name")} /></Field>
        <Field label="UHID"><Input {...bind("uhid")} /></Field>
        <Field label="Package" full><Select value={f.packageId} onChange={(packageId) => setF({ ...f, packageId })} options={s.packages.map((k) => ({ value: k.id, label: `${k.name} · ${rupees(k.pricePaise)}` }))} /></Field>
        <Field label="Doctor"><Input placeholder="Optional" {...bind("doctor")} /></Field>
        <Field label="Ward and bed"><Input placeholder="Optional" {...bind("ward")} /></Field>
      </FormGrid>
    </Dialog>
  );
}

function IssueDialog({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const { s, stock } = useDb();
  const today = useToday();
  const issued = (productId: string) => tab.lines.reduce((n, l) => (l.productId === productId ? n + l.qty : n), 0);
  // Starts with what is left of the package kit, as a suggestion.
  const [items, setItems] = useState(() => usage(s, tab).pack.kit
    .map((k) => ({ productId: k.productId, qty: String(Math.max(0, k.qty - issued(k.productId))) })).filter((k) => k.qty !== "0"));
  return (
    <Dialog
      title={`Issue to ${tab.patient.name}`} description="Nearest-expiry stock is used first. Clear a quantity to skip it." onClose={onClose}
      onSubmit={() => {
        const wanted = items.filter((i) => i.qty.trim() && i.qty.trim() !== "0").map((i) => {
          const qty = parseQty(i.qty);
          if (qty === null) throw new Error(`${productOf(s, i.productId).name}: enter a whole number`);
          return { productId: i.productId, qty };
        });
        change((d, now) => act.issueToTab(d, now, tab.id, wanted));
        notify(`Issued to ${tab.no}.`);
        onClose();
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Back</Button><Button variant="primary" type="submit">Issue</Button></>}
    >
      <div className={x.stack} style={{ minHeight: 380 }}>
        <Picker
          label="Add another medicine" search={(q) => productHits(s, stock, today, q)}
          onPick={(productId) => items.some((i) => i.productId === productId) ? notify("Already in the list.") : setItems([...items, { productId, qty: "1" }])}
        />
        {!items.length && <Empty>The kit is fully issued. Search to add more.</Empty>}
        {items.map((i) => {
          const p = productOf(s, i.productId);
          return (
            <Field key={p.id} label={`${p.name} (${p.unit}s)`} hint={`${count(act.sellableStock(s, stock, p.id, today))} in stock · ${issued(p.id)} issued so far`}>
              <Input inputMode="numeric" value={i.qty} onChange={(e) => setItems(items.map((o) => (o.productId === p.id ? { ...o, qty: e.target.value } : o)))} />
            </Field>
          );
        })}
      </div>
    </Dialog>
  );
}

function TabReturnDialog({ tab, batchId, onClose }: { tab: Tab; batchId: string; onClose: () => void }) {
  const { s } = useDb();
  const [qty, setQty] = useState("");
  const p = productOf(s, batchOf(s, batchId).productId);
  return (
    <Dialog
      title={`Return ${p.name}`} description={`From ${tab.no} back into batch ${batchOf(s, batchId).batchNo}`} onClose={onClose}
      onSubmit={() => {
        change((d, now) => act.returnFromTab(d, now, tab.id, batchId, parseQty(qty) ?? 0));
        notify("Returned to stock.");
        onClose();
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Back</Button><Button variant="primary" type="submit">Save return</Button></>}
    >
      <Field label={`Quantity (${p.unit}s)`}><Input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
    </Dialog>
  );
}

function TabDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { s } = useDb();
  const [next, setNext] = useState<"issue" | "close" | { batchId: string } | null>(null);
  const t = s.tabs.find((v) => v.id === id);
  if (!t) return null;
  if (next === "issue") return <IssueDialog tab={t} onClose={() => setNext(null)} />;
  if (next && typeof next === "object") return <TabReturnDialog tab={t} batchId={next.batchId} onClose={() => setNext(null)} />;
  if (next === "close") {
    return (
      <Dialog
        title={`Close ${t.no}?`} description="The tab is locked. Nothing more can be issued or returned." onClose={() => setNext(null)}
        onSubmit={() => { change((d, now) => act.closeTab(d, now, t.id)); notify(`${t.no} closed.`); setNext(null); }}
        footer={<><Button variant="ghost" onClick={() => setNext(null)}>Keep open</Button><Button variant="primary" type="submit">Close tab</Button></>}
      >
        <Meter tab={t} />
      </Dialog>
    );
  }
  const { pack } = usage(s, t);
  const ids = [...new Set([...pack.kit.map((k) => k.productId), ...t.lines.map((l) => l.productId)])];
  const rows = ids.map((productId) => {
    const own = t.lines.filter((l) => l.productId === productId);
    return {
      productId, planned: pack.kit.find((k) => k.productId === productId)?.qty ?? 0,
      issued: own.reduce((n, l) => n + l.qty, 0), value: own.reduce((n, l) => n + l.valuePaise, 0),
      returnable: own.find((l) => own.reduce((n, o) => (o.batchId === l.batchId ? n + o.qty : n), 0) > 0)?.batchId,
    };
  });
  return (
    <Dialog
      wide title={`${t.patient.name} · ${t.no}`} description={`${pack.name} · ${t.patient.uhid}`} onClose={onClose}
      footer={!t.closedAt && <><Button variant="ghost" icon={Lock} onClick={() => setNext("close")}>Close tab</Button><Button variant="primary" icon={PackagePlus} onClick={() => setNext("issue")}>Issue medicines</Button></>}
    >
      <div className={x.stack}>
        <Facts items={[["Doctor", t.doctor || "Not set"], ["Ward and bed", t.ward || "Not set"], ["Opened", showDate(t.openedAt)], ["Status", t.closedAt ? `Closed ${showDate(t.closedAt)}` : "Open"]]} />
        <div className={x.side} style={{ position: "static", padding: 18 }}><Meter tab={t} /></div>
        <Table
          rows={rows} rowKey={(r) => r.productId} label="Medicines on this tab" empty="Nothing issued yet."
          columns={[
            { label: "Medicine", main: true, width: "36%", cell: (r) => productOf(s, r.productId).name },
            { label: "In kit", right: true, cell: (r) => r.planned || "Extra" },
            { label: "Issued", right: true, cell: (r) => r.issued },
            { label: "Value", right: true, cell: (r) => rupees(r.value) },
            { label: "Return", actions: true, width: 90, cell: (r) => !t.closedAt && r.returnable && <IconButton icon={Undo2} label={`Return ${productOf(s, r.productId).name}`} onClick={() => setNext({ batchId: r.returnable! })} /> },
          ]}
        />
      </div>
    </Dialog>
  );
}

function Packages() {
  const { s } = useDb();
  const [view, setView] = useState<"open" | "closed" | "packages">("open");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const tabs = s.tabs.filter((t) => Boolean(t.closedAt) === (view === "closed")).reverse();
  return (
    <>
      <PageHead title="Package tabs"><Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Open tab</Button></PageHead>
      <div>
        <Tabs label="Package view" value={view} onChange={setView} options={[{ value: "open", label: "Open tabs" }, { value: "closed", label: "Closed tabs" }, { value: "packages", label: "Packages" }]} />
        {view !== "packages" && !tabs.length && <Empty>No {view} tabs.</Empty>}
        <ul className={ui.cards}>
          {view !== "packages" && tabs.map((t) => {
            const u = usage(s, t);
            return (
              <li key={t.id} className={x.side} style={{ position: "static" }}>
                <div className={x.tools} style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                  <Two top={<span style={{ fontSize: 18 }}>{t.patient.name}</span>} sub={`${t.no} · ${t.patient.uhid}`} />
                  <Badge tone={t.closedAt ? "muted" : u.tone}>{t.closedAt ? "Closed" : u.pct >= 100 ? "Over package" : u.tone === "warn" ? "Near limit" : "On track"}</Badge>
                </div>
                <p>{u.pack.name}<span className={x.hitMeta}>{[t.ward, t.doctor].filter(Boolean).join(" · ")}</span></p>
                <Meter tab={t} />
                <Button variant="primary" small onClick={() => setOpen(t.id)}>{t.closedAt ? "View summary" : "Open"}</Button>
              </li>
            );
          })}
          {view === "packages" && s.packages.map((k) => (
            <li key={k.id} className={x.side} style={{ position: "static" }}>
              <Two top={<span style={{ fontSize: 18 }}>{k.name}</span>} sub={`Alert at ${k.alertPct}% of the price`} />
              <strong style={{ fontSize: 24, fontWeight: 500 }}>{rupees(k.pricePaise)}</strong>
              <dl className={x.sums}>{k.kit.map((i) => <div key={i.productId}><dt>{productOf(s, i.productId).name}</dt><dd>{i.qty}</dd></div>)}</dl>
            </li>
          ))}
        </ul>
      </div>
      {adding && <OpenTabDialog onClose={() => setAdding(false)} onOpened={(id) => { setAdding(false); setView("open"); setOpen(id); }} />}
      {open && <TabDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export default function PackagesPage() {
  return <Screen title="Package tabs"><Packages /></Screen>;
}
