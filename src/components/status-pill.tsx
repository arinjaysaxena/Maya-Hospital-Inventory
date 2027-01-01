"use client";

import { useEffect, useState } from "react";
import { Cloud, CloudOff, Settings2 } from "lucide-react";
import type { HealthResponse } from "@/lib/contracts/sync";
import { Badge, type Tone } from "./ui";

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

  const styles: Record<State["kind"], [Tone, string, typeof Cloud]> = {
    checking: ["muted", "Checking…", Cloud],
    online: ["ok", "Online", Cloud],
    offline: ["warn", "Offline", CloudOff],
    unreachable: ["warn", "Cloud unreachable", CloudOff],
    awaiting: ["muted", "Cloud: awaiting configuration", Settings2],
  };
  const [tone, label, Icon] = styles[state.kind];

  return (
    <span role="status">
      <Badge tone={tone}>
        <Icon size={15} style={{ marginRight: 8 }} aria-hidden />
        {label}
      </Badge>
    </span>
  );
}
