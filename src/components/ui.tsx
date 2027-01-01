"use client";

import Link from "next/link";
import { Search, X, type LucideIcon } from "lucide-react";
import {
  useId, useLayoutEffect, useRef, useState,
  type ComponentProps, type ReactNode, type RefObject,
} from "react";
import ui from "./styles/ui.module.css";
import dlg from "./styles/dialog.module.css";
import pg from "./styles/pager.module.css";
import x from "./styles/extra.module.css";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "soft" | "ghost" | "danger";
type Look = { variant?: Variant; icon?: LucideIcon; small?: boolean };
const look = (variant: Variant, small?: boolean, extra?: string) => cx(ui.button, ui[variant], small && ui.small, extra);

export function Button({ variant = "soft", icon: Icon, small, className, children, ...rest }: Look & ComponentProps<"button">) {
  return (
    <button type="button" className={look(variant, small, className)} {...rest}>
      {Icon && <Icon size={18} aria-hidden />}
      {children}
    </button>
  );
}

export function LinkButton({ variant = "soft", icon: Icon, small, className, children, ...rest }: Look & ComponentProps<typeof Link>) {
  return (
    <Link className={look(variant, small, className)} {...rest}>
      {Icon && <Icon size={18} aria-hidden />}
      {children}
    </Link>
  );
}

export function IconButton({ icon: Icon, label, tone, ...rest }: { icon: LucideIcon; label: string; tone?: "danger" } & ComponentProps<"button">) {
  return (
    <button type="button" className={ui.iconButton} aria-label={label} title={label} data-tone={tone} {...rest}>
      <Icon size={18} aria-hidden />
    </button>
  );
}

export type Tone = "ok" | "warn" | "bad" | "info" | "muted";
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={ui.badge} data-tone={tone} data-size="sm">{children}</span>
);

export const Empty = ({ children }: { children: ReactNode }) => <p className={ui.empty}>{children}</p>;

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className={ui.head}>
      <h1 className={ui.title}>{title}</h1>
      {children && <div className={ui.actions}>{children}</div>}
    </header>
  );
}

export function Metrics({ items }: { items: { label: string; value: string }[] }) {
  return (
    <ul className={ui.metrics}>
      {items.map((m, i) => (
        <li key={m.label} className={ui.metric} data-tone={String((i % 4) + 1)}>
          <span className={ui.metricLabel}>{m.label}</span>
          <span className={ui.metricValue} style={{ "--chars": m.value.length } as React.CSSProperties}>{m.value}</span>
        </li>
      ))}
    </ul>
  );
}

export function Banner({ icon: Icon, text, children }: { icon: LucideIcon; text: string; children?: ReactNode }) {
  return (
    <div className={ui.banner} role="status" style={{ marginBottom: 24 }}>
      <p className={ui.bannerText}><Icon size={22} aria-hidden />{text}</p>
      {children}
    </div>
  );
}

export function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={ui.sectionHead}>
      <h2 className={ui.sectionTitle}>{title}</h2>
      {children}
    </div>
  );
}

export function Tabs<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className={ui.tabs} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={ui.tab} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const Toolbar = ({ children }: { children: ReactNode }) => <div className={ui.toolbar}>{children}</div>;

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className={cx(ui.search, x.filterSearch)}>
      <Search size={20} className={x.searchIcon} aria-hidden />
      <input type="search" className={ui.searchInput} value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function Field({ label, hint, full, children }: { label: string; hint?: string; full?: boolean; children: ReactNode }) {
  return (
    <label className={cx(ui.field, full && ui.full)}>
      <span className={ui.fieldLabel}>{label}</span>
      {children}
      {hint && <span className={ui.hint}>{hint}</span>}
    </label>
  );
}

export const Input = ({ className, ...rest }: ComponentProps<"input">) => (
  <input className={cx(ui.input, className)} autoComplete="off" {...rest} />
);

export function Select({ options, onChange, className, ...rest }: {
  options: { value: string; label: string }[]; onChange: (v: string) => void;
} & Omit<ComponentProps<"select">, "onChange">) {
  return (
    <select className={cx(ui.input, x.select, className)} onChange={(e) => onChange(e.target.value)} {...rest}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export const FormGrid = ({ children }: { children: ReactNode }) => <div className={ui.form}>{children}</div>;
export const Facts = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className={ui.facts}>
    {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
  </dl>
);

/** Main text with a muted second line. */
export const Two = ({ top, sub }: { top: ReactNode; sub?: ReactNode }) => (
  <span><span>{top}</span>{sub && <span className={ui.altMuted} style={{ marginTop: 3 }}>{sub}</span>}</span>
);

/* ───────────── Table with pages ───────────── */

export type Column<T> = {
  label: string;
  cell: (row: T) => ReactNode;
  width?: number | string;
  right?: boolean;
  main?: boolean;
  actions?: boolean;
};

export function Table<T>({ rows, columns, rowKey, label, empty, size = 12, reset = "" }: {
  rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; label: string; empty: string; size?: number; reset?: string;
}) {
  const [at, setAt] = useState({ reset, page: 1 });
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(at.reset === reset ? at.page : 1, pages);
  if (!rows.length) return <Empty>{empty}</Empty>;
  const shown = rows.slice((page - 1) * size, page * size);
  const go = (p: number) => setAt({ reset, page: Math.min(pages, Math.max(1, p)) });
  return (
    <div>
      <div className={cx(ui.tableWrap, x.dense)}>
        <table className={ui.table} aria-label={label}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.label} style={{ width: c.width }} className={c.right ? x.right : undefined} aria-label={c.actions ? c.label : undefined}>
                  {c.actions ? null : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((c) => (
                  <td
                    key={c.label} className={cx(c.right && x.right, c.right && x.num)}
                    data-label={c.main || c.actions ? undefined : c.label}
                    data-main={c.main || undefined} data-actions={c.actions || undefined}
                  >
                    {c.actions ? <div className={ui.cellActions}>{c.cell(row)}</div> : c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className={pg.root}>
          <div className={pg.row}>
            <p className={pg.summary} role="status">
              Showing {(page - 1) * size + 1} to {Math.min(page * size, rows.length)} of {rows.length}
            </p>
            <nav className={pg.nav} aria-label={`${label}, pages`}>
              <button type="button" className={pg.step} aria-disabled={page === 1} onClick={() => go(page - 1)}>Previous</button>
              <p className={pg.compact} style={{ display: "block", padding: "0 8px" }}>Page {page} of {pages}</p>
              <button type="button" className={pg.step} aria-disabled={page === pages} onClick={() => go(page + 1)}>Next</button>
            </nav>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────── Dialog ───────────── */

/** Mount to open. `onSubmit` may throw; the message is shown in the dialog. */
export function Dialog({ title, description, wide, onClose, onSubmit, footer, children }: {
  title: string; description?: string; wide?: boolean; onClose: () => void;
  onSubmit?: () => void; footer?: ReactNode; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);

  const inner = (
    <>
      <header className={dlg.head}>
        <div>
          <h2 className={dlg.title}>{title}</h2>
          {description && <p className={dlg.description}>{description}</p>}
        </div>
        <button type="button" className={dlg.close} aria-label="Close" onClick={onClose}><X size={20} aria-hidden /></button>
      </header>
      <div className={dlg.body}>
        {children}
        {error && <p className={dlg.error} role="alert">{error}</p>}
      </div>
      {footer && <footer className={dlg.foot}>{footer}</footer>}
    </>
  );
  return (
    <dialog ref={ref} className={dlg.dialog} data-wide={wide || undefined} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      {onSubmit ? (
        <form
          className={dlg.inner}
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            try {
              onSubmit();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
            }
          }}
        >
          {inner}
        </form>
      ) : <div className={dlg.inner}>{inner}</div>}
    </dialog>
  );
}

/* ───────────── Search and pick ───────────── */

export type Hit = { id: string; title: string; meta: string; side?: ReactNode };

export function Picker({ label, search, onPick, inputRef }: {
  label: string; search: (q: string) => Hit[]; onPick: (id: string) => void; inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const hits = open && q.trim() ? search(q.trim().toLowerCase()).slice(0, 8) : [];
  const active = Math.min(at, hits.length - 1);
  const pick = (hit?: Hit) => {
    if (!hit) return;
    onPick(hit.id);
    setQ("");
    setOpen(false);
    setAt(0);
  };
  return (
    <div className={cx(ui.search, x.picker)}>
      <Search size={20} className={x.searchIcon} aria-hidden />
      <input
        ref={inputRef} className={ui.searchInput} value={q} placeholder={label} aria-label={label} autoComplete="off"
        role="combobox" aria-expanded={hits.length > 0} aria-controls={id} aria-autocomplete="list"
        aria-activedescendant={hits.length ? `${id}-${active}` : undefined}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setAt(0); }}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(hits.length - 1, active + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(0, active - 1)); }
          else if (e.key === "Enter") { e.preventDefault(); pick(hits[active]); }
          else if (e.key === "Escape" && q) { e.preventDefault(); e.stopPropagation(); setQ(""); }
        }}
      />
      {open && q.trim() && (
        <ul id={id} role="listbox" aria-label={label} className={x.hits}>
          {!hits.length && <li className={x.hitMeta}>Nothing matches “{q.trim()}”.</li>}
          {hits.map((h, i) => (
            <li
              key={h.id} id={`${id}-${i}`} role="option" aria-selected={i === active} className={x.hit}
              onPointerEnter={() => setAt(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(h)}
            >
              <span>{h.title}<span className={x.hitMeta}>{h.meta}</span></span>
              {h.side}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
