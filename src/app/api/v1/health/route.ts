import { connection } from "next/server";
import { supabaseConfig, whatsappConfigured } from "@/lib/supabase/config";
import type { HealthResponse } from "@/lib/contracts/sync";
import pkg from "../../../../../package.json";

/** Real checks only: reports "awaiting_configuration" until services are connected. */
export async function GET() {
  await connection(); // always evaluate at request time, never prerender
  const cfg = supabaseConfig();
  let supabase: HealthResponse["supabase"] = "awaiting_configuration";

  if (cfg) {
    try {
      const res = await fetch(`${cfg.url}/auth/v1/health`, {
        headers: { apikey: cfg.anonKey },
        signal: AbortSignal.timeout(3000),
        cache: "no-store",
      });
      supabase = res.ok ? "connected" : "unreachable";
    } catch {
      supabase = "unreachable";
    }
  }

  const body: HealthResponse = {
    app: "ok",
    supabase,
    whatsapp: whatsappConfigured() ? "configured" : "awaiting_configuration",
    version: pkg.version,
  };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
