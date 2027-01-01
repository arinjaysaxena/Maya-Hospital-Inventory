"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  Boxes, ClipboardList, FileBarChart, FlaskConical, LayoutGrid, Phone, ReceiptIndianRupee, Settings, Truck, X,
} from "lucide-react";
import { change, DEMO_ON, notify, useDemoState, useNow, useToast } from "@/lib/demo/store";
import { StatusPill } from "./status-pill";
import sh from "./styles/shell.module.css";
import x from "./styles/extra.module.css";

const NAV = [
  { label: "Overview", href: "/", icon: LayoutGrid },
  { label: "Billing", href: "/billing", icon: ReceiptIndianRupee },
  { label: "Purchase entry", href: "/purchase", icon: Truck },
  { label: "Stock & expiry", href: "/stock", icon: Boxes },
  { label: "Reports & registers", href: "/reports", icon: FileBarChart },
  { label: "Package tabs", href: "/packages", icon: ClipboardList },
  { label: "Admin", href: "/admin", icon: Settings },
];
const EMERGENCY = "9839752108";

function Brand() {
  return (
    <Link href="/" className={sh.brand} aria-label="Maya Hospital pharmacy, overview">
      <Image src="/brand/emblem-white.png" alt="" width={52} height={60} className={sh.emblem} loading="eager" />
      <span>
        <span className={sh.wordmark}>Maya Hospital</span>
        <span className={sh.wordmarkSub}>Pharmacy</span>
      </span>
    </Link>
  );
}

function StaffSwitch() {
  const s = useDemoState();
  if (!DEMO_ON || !s) return null;
  return (
    <label className={x.staffBox}>
      <span>Signed in as (demo)</span>
      <select
        className={x.staffSelect} value={s.currentStaffId}
        onChange={(e) => { const id = e.target.value; change((d) => { d.currentStaffId = id; }); }}
      >
        {s.staff.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
    </label>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const now = useNow();
  const toast = useToast();
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const open = menuAt === path; // moving to another page closes the menu

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenuAt(null);
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => notify(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className={sh.frame}>
      <div className={sh.mobileBar}>
        <Brand />
        <button
          type="button" className={sh.menuButton} aria-expanded={open} aria-controls="pharmacy-nav"
          aria-label={open ? "Close menu" : "Open menu"} onClick={() => setMenuAt(open ? null : path)}
        >
          <span /><span /><span />
        </button>
      </div>

      <aside id="pharmacy-nav" className={sh.nav} data-open={open || undefined}>
        <div className={sh.navBrand}><Brand /></div>
        <nav aria-label="Pharmacy">
          <ul className={sh.navList}>
            {NAV.map(({ label, href, icon: Icon }) => (
              <li key={href}>
                <Link href={href} className={sh.navItem} aria-current={path === href ? "page" : undefined}>
                  <Icon size={20} aria-hidden />{label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={sh.navFoot}>
          <a href={`tel:+91${EMERGENCY}`} className={sh.emergency}>
            <Phone size={18} aria-hidden />
            <span>
              <span className={sh.emergencyLabel}>Emergency desk</span>
              <span className={sh.emergencyNumber}>{EMERGENCY}</span>
            </span>
          </a>
          <StaffSwitch />
        </div>
      </aside>
      <button type="button" className={sh.scrim} data-open={open || undefined} aria-label="Close menu" onClick={() => setMenuAt(null)} />

      <div className={sh.main}>
        <header className={sh.toolbar}>
          <p className={sh.date}>
            {now?.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" }) ?? " "}
          </p>
          <div className={x.tools}>
            {DEMO_ON && <span className={x.demo}><FlaskConical size={15} aria-hidden />Demo data, not real</span>}
            <StatusPill />
          </div>
        </header>
        <main className={sh.workspace}>
          {children}
        </main>
        {toast && (
          <div className={sh.toast} role="status" key={toast.n}>
            <p>{toast.text}</p>
            <button type="button" onClick={() => notify(null)} aria-label="Dismiss"><X size={16} aria-hidden /></button>
          </div>
        )}
      </div>
    </div>
  );
}
