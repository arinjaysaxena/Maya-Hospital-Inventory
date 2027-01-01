"use client";

import { useState } from "react";
import { Check, Pencil, RotateCcw, X } from "lucide-react";
import { Badge, Button, Dialog, Field, FormGrid, IconButton, Input, PageHead, SearchBox, Select, Table, Tabs, Toolbar, Two } from "@/components/ui";
import { batchOf, matchProduct, productOf, ScheduleBadge, staffName, storeName } from "@/components/records";
import { Screen } from "@/components/screen";
import * as act from "@/lib/demo/actions";
import { change, notify, resetDemo, useDb } from "@/lib/demo/store";
import type { Staff } from "@/lib/demo/types";
import { count, parseQty, parseRupees, rupees, showDate, showTime } from "@/lib/domain/format";
import { OwnerUpdate } from "./owner-update";
import x from "@/components/styles/extra.module.css";

const SECTIONS = [
  { value: "approvals", label: "Approvals" }, { value: "medicines", label: "Medicines" }, { value: "staff", label: "Staff" },
  { value: "owner", label: "Owner update" }, { value: "settings", label: "Settings" }, { value: "audit", label: "Audit log" },
] as const;
const ROLES: Record<Staff["role"], string> = { admin: "Admin", pharmacist: "Pharmacist", storekeeper: "Storekeeper", accountant: "Accountant" };

function Approvals() {
  const { s } = useDb();
  const decide = (id: string, ok: boolean) => {
    try {
      change((d, now) => act.decideAdjustment(d, now, id, ok));
      notify(ok ? "Approved. Stock updated." : "Rejected. Stock unchanged.");
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const order = (v: string) => (v === "pending" ? 0 : 1);
  return (
    <Table
      rows={[...s.adjustments].reverse().sort((a, b) => order(a.status) - order(b.status))} rowKey={(a) => a.id} label="Stock adjustments" empty="No adjustments yet."
      columns={[
        { label: "Medicine", main: true, width: "26%", cell: (a) => <Two top={productOf(s, batchOf(s, a.batchId).productId).name} sub={`Batch ${batchOf(s, a.batchId).batchNo} · ${storeName(s, a.storeId)}`} /> },
        { label: "Change", width: 90, right: true, cell: (a) => `${a.qty > 0 ? "+" : "−"}${Math.abs(a.qty)}` },
        { label: "At cost", width: 120, right: true, cell: (a) => rupees(a.valuePaise) },
        { label: "Reason", cell: (a) => <Two top={a.reason} sub={a.note} /> },
        { label: "Entered by", cell: (a) => <Two top={staffName(s, a.by)} sub={showDate(a.at)} /> },
        {
          label: "Decision", width: 210, actions: true, cell: (a) => a.status === "pending" ? (
            <>
              <IconButton icon={X} label="Reject" tone="danger" onClick={() => decide(a.id, false)} />
              <Button small variant="primary" icon={Check} onClick={() => decide(a.id, true)}>Approve</Button>
            </>
          ) : <Badge tone={a.status === "posted" ? "ok" : "bad"}>{a.status === "posted" ? "Posted" : "Rejected"}</Badge>,
        },
      ]}
    />
  );
}

function Medicines() {
  const { s } = useDb();
  const [q, setQ] = useState("");
  return (
    <>
      <Toolbar><SearchBox value={q} onChange={setQ} placeholder="Search medicine, salt or maker" /></Toolbar>
      <Table
        rows={s.products.filter((p) => matchProduct(p, q))} rowKey={(p) => p.id} label="Medicine list" empty="No medicines match." reset={q}
        columns={[
          { label: "Medicine", main: true, width: "32%", cell: (p) => <Two top={p.name} sub={`${p.salt} · ${p.strength}`} /> },
          { label: "Maker", cell: (p) => p.manufacturer },
          { label: "Pack", cell: (p) => `${p.packSize} ${p.unit}${p.packSize > 1 ? "s" : ""}` },
          { label: "HSN", width: 120, cell: (p) => p.hsn },
          { label: "GST", width: 80, right: true, cell: (p) => `${p.gstRateBp / 100}%` },
          { label: "Schedule", width: 130, cell: (p) => <ScheduleBadge p={p} /> },
          { label: "Reorder at", width: 120, right: true, cell: (p) => count(p.minUnits) },
        ]}
      />
    </>
  );
}

function StaffDialog({ staff, onClose }: { staff: Staff; onClose: () => void }) {
  const [limit, setLimit] = useState(String(staff.discountLimitBp / 100));
  const [active, setActive] = useState(staff.active ? "yes" : "no");
  return (
    <Dialog
      title={staff.name} description={ROLES[staff.role]} onClose={onClose}
      onSubmit={() => {
        if (!/^\d{1,3}(\.\d{1,2})?$/.test(limit.trim())) throw new Error("Enter the discount limit as a percentage");
        change((d, now) => act.saveStaff(d, now, staff.id, { discountLimitBp: Math.round(Number(limit) * 100), active: active === "yes" }));
        notify(`${staff.name} saved.`);
        onClose();
      }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit">Save</Button></>}
    >
      <FormGrid>
        <Field label="Discount limit (%)"><Input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>
        <Field label="Can sign in"><Select value={active} onChange={setActive} options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]} /></Field>
      </FormGrid>
    </Dialog>
  );
}

function StaffList() {
  const { s } = useDb();
  const [edit, setEdit] = useState<Staff | null>(null);
  return (
    <>
      <Table
        rows={s.staff} rowKey={(u) => u.id} label="Staff" empty=""
        columns={[
          { label: "Name", main: true, cell: (u) => u.name },
          { label: "Role", cell: (u) => ROLES[u.role] },
          { label: "Discount limit", right: true, cell: (u) => `${u.discountLimitBp / 100}%` },
          { label: "Status", width: 140, cell: (u) => <Badge tone={u.active ? "ok" : "muted"}>{u.active ? "Active" : "Inactive"}</Badge> },
          { label: "Edit", width: 90, actions: true, cell: (u) => <IconButton icon={Pencil} label={`Edit ${u.name}`} onClick={() => setEdit(u)} /> },
        ]}
      />
      {edit && <StaffDialog staff={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function Settings() {
  const { s } = useDb();
  const [f, setF] = useState({
    gstin: s.settings.gstin, licence: s.settings.licence, footer: s.settings.footer,
    days: String(s.settings.returnWindowDays), limit: String(s.settings.approvalAbovePaise / 100),
  });
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const days = parseQty(f.days);
    const limit = parseRupees(f.limit);
    if (days === null || limit === null) return setError("Enter the return window in days and the approval limit in rupees.");
    try {
      change((d, now) => act.saveSettings(d, now, { gstin: f.gstin.trim(), licence: f.licence.trim(), footer: f.footer.trim(), returnWindowDays: days, approvalAbovePaise: limit }));
      setError("");
      notify("Settings saved.");
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className={x.stack} style={{ maxWidth: 760, gap: 40 }}>
      <form onSubmit={save} className={x.stack}>
        <FormGrid>
          <Field label="Hospital GSTIN"><Input {...bind("gstin")} /></Field>
          <Field label="Drug licence numbers"><Input {...bind("licence")} /></Field>
          <Field label="Return window (days)"><Input inputMode="numeric" {...bind("days")} /></Field>
          <Field label="Adjustments need approval above (₹)"><Input inputMode="decimal" {...bind("limit")} /></Field>
          <Field label="Bill footer" full><Input {...bind("footer")} /></Field>
        </FormGrid>
        {error && <p className={x.lineError} role="alert">{error}</p>}
        <div><Button variant="primary" type="submit">Save settings</Button></div>
      </form>
      <section className={x.awaiting}>
        <h2 style={{ fontSize: 18 }}>Demo data</h2>
        <p className={x.hitMeta} style={{ fontSize: 14 }}>Everything here is made up and stored only in this browser. Resetting removes your test bills and changes.</p>
        <Button variant="danger" icon={RotateCcw} onClick={() => setAsking(true)}>Reset demo data</Button>
      </section>
      {asking && (
        <Dialog
          title="Reset demo data?" description="Your test bills, purchases and changes in this browser will be removed." onClose={() => setAsking(false)}
          onSubmit={() => { resetDemo(); setAsking(false); notify("Demo data reset."); }}
          footer={<><Button variant="ghost" onClick={() => setAsking(false)}>Keep</Button><Button variant="danger" type="submit">Reset</Button></>}
        >
          <p>Real records are not affected.</p>
        </Dialog>
      )}
    </div>
  );
}

function Audit() {
  const { s } = useDb();
  return (
    <Table
      rows={[...s.audit].reverse()} rowKey={(a) => a.id} label="Audit log" empty="Nothing logged yet." size={15}
      columns={[
        { label: "When", width: "20%", cell: (a) => <Two top={showDate(a.at)} sub={showTime(a.at)} /> },
        { label: "Action", main: true, width: "24%", cell: (a) => a.action },
        { label: "Detail", cell: (a) => a.detail },
        { label: "Staff", width: "20%", cell: (a) => staffName(s, a.by) },
      ]}
    />
  );
}

function Admin() {
  const { s } = useDb();
  const [tab, setTab] = useState<(typeof SECTIONS)[number]["value"]>("approvals");
  return (
    <>
      <PageHead title="Admin" />
      <div>
        <Tabs label="Admin section" value={tab} onChange={setTab} options={SECTIONS} />
        {tab === "approvals" && <Approvals />}
        {tab === "medicines" && <Medicines />}
        {tab === "staff" && <StaffList />}
        {tab === "owner" && <OwnerUpdate />}
        {tab === "settings" && <Settings key={s.seededAt} />}
        {tab === "audit" && <Audit />}
      </div>
    </>
  );
}

export default function AdminPage() {
  return <Screen title="Admin"><Admin /></Screen>;
}
