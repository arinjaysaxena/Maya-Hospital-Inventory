"use client";

import { useMemo, useSyncExternalStore } from "react";
import { istDay } from "../domain/dates";
import { stockMap } from "./actions";
import { createSeed, DEMO_VERSION } from "./seed";
import type { DemoState } from "./types";

/**
 * Dummy data is for reviewing the screens. It is on in local development, and in a
 * deployed build only when NEXT_PUBLIC_DEMO_DATA=1. Otherwise screens say
 * "awaiting configuration" and never show made-up figures.
 */
export const DEMO_ON = process.env.NEXT_PUBLIC_DEMO_DATA === "1" || process.env.NODE_ENV === "development";

const KEY = "maya-demo-db";
let state: DemoState | null = null;
const listeners = new Set<() => void>();

function save(next: DemoState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the demo still works until the page is closed.
  }
  listeners.forEach((l) => l());
}

function read(): DemoState {
  if (state) return state;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as DemoState | null;
    if (stored?.version === DEMO_VERSION) return (state = stored);
  } catch {
    // Unreadable copy: start again from fresh demo data.
  }
  return (state = createSeed(new Date()));
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Null while the page is being prerendered. */
export const useDemoState = () => useSyncExternalStore(subscribe, read, () => null);

/** Demo data for screens; only rendered once the data is ready. */
export function useDb() {
  const s = useDemoState();
  if (!s) throw new Error("useDb must be used inside AppShell");
  const stock = useMemo(() => stockMap(s), [s]);
  return { s, stock };
}

/** Runs an action on a copy, and keeps the copy only if no rule was broken. */
export function change<T>(fn: (s: DemoState, now: Date) => T): T {
  const next = structuredClone(read());
  const result = fn(next, new Date());
  save(next);
  return result;
}

export const resetDemo = () => save(createSeed(new Date()));

/* ───────────── Clock: changes once a minute ───────────── */


const readMinute = () => Math.floor(Date.now() / 60_000);
const subscribeMinute = (l: () => void) => {
  const t = setInterval(l, 15_000);
  return () => clearInterval(t);
};
export function useNow(): Date | null {
  const m = useSyncExternalStore(subscribeMinute, readMinute, () => 0);
  return useMemo(() => (m ? new Date(m * 60_000) : null), [m]);
}
export function useToday(): string {
  const now = useNow();
  return now ? istDay(now) : "1970-01-01";
}

/* ───────────── Toast ───────────── */

let toast: { text: string; n: number } | null = null;
const toastListeners = new Set<() => void>();
export function notify(text: string | null) {
  toast = text ? { text, n: (toast?.n ?? 0) + 1 } : null;
  toastListeners.forEach((l) => l());
}
const subscribeToast = (l: () => void) => {
  toastListeners.add(l);
  return () => toastListeners.delete(l);
};
export const useToast = () => useSyncExternalStore(subscribeToast, () => toast, () => null);
