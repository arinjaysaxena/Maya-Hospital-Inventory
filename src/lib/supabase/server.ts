import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseConfig } from "./config";

/**
 * Supabase client acting as the caller: the request's bearer token is forwarded,
 * so Row Level Security applies. Returns null when Supabase is not configured.
 */
export function supabaseForRequest(req: Request): SupabaseClient | null {
  const cfg = supabaseConfig();
  if (!cfg) return null;
  const auth = req.headers.get("authorization");
  return createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: auth ? { Authorization: auth } : {} },
  });
}
