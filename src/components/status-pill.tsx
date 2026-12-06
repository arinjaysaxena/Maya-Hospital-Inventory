"use client";

import { useEffect, useState } from "react";
import { Cloud, CloudOff, Settings2 } from "lucide-react";
import type { HealthResponse } from "@/lib/contracts/sync";

type State =
  | { kind: "checking" }
  | { kind: "offline" }
  | { kind: "awaiting" }
  | { kind: "unreachable" }
  | { kind: "online" };

/** Online / offline / awaiting-configuration pill, from real checks only. */
export function StatusPill() {
  const [state, setState] = useState<State>({ kind: "checking" });

  useEffect(() => {
    let cancelled = false;
    async function check() {
      if (!navigator.onLine) return setState({ kind: "offline" });
      try {
        const res = await fetch("/api/v1/health", { cache: "no-store" });
        const h = (await res.json()) as HealthResponse;
        if (cancelled) return;
        setState({
          kind:
            h.supabase === "connected"
              ? "online"
              : h.supabase === "awaiting_configuration"
                ? "awaiting"
                : "unreachable",
        });
      } catch {
        if (!cancelled) setState({ kind: "offline" });
      }
    }
    check();
    const t = setInterval(check, 30_000);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => {
      cancelled = true;
      clearInterval(t);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, []);

  const styles: Record<State["kind"], [string, string, typeof Cloud]> = {
    checking: ["bg-white text-muted border-line", "Checking…", Cloud],
    online: ["bg-royal-50 text-royal border-royal", "Online", Cloud],
    offline: ["bg-orange-50 text-ink border-orange-200", "Offline", CloudOff],
    unreachable: ["bg-orange-50 text-ink border-orange-200", "Cloud unreachable", CloudOff],
    awaiting: ["bg-white text-muted border-line", "Cloud: awaiting configuration", Settings2],
  };
  const [cls, label, Icon] = styles[state.kind];

  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium ${cls}`}
    >
      <Icon size={16} aria-hidden />
      {label}
    </span>
  );
}
