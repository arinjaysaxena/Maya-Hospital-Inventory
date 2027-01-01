import { createHash, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ApiError, ErrorCode } from "@/lib/contracts/common";
import { ERROR_STATUS } from "@/lib/contracts/common";
import { supabaseSummary } from "@/lib/digest/from-supabase";
import { runDigest, type Ledger } from "@/lib/digest/run";
import { channelStatus, send } from "@/lib/digest/send";
import { supabaseConfig } from "@/lib/supabase/config";

export const maxDuration = 60;

const error = (code: ErrorCode, message: string) =>
  Response.json({ error: { code, message } } satisfies ApiError, { status: ERROR_STATUS[code] });
const hash = (v: string) => createHash("sha256").update(v).digest();

function databaseLedger(db: SupabaseClient): Ledger {
  const stamp = () => new Date().toISOString();
  return {
    async claim(day, channel) {
      const first = await db.from("daily_digests").insert({ day, channel, status: "sending" });
      if (!first.error) return true;
      if (first.error.code !== "23505") throw new Error(first.error.message);
      // Already there: only a failed send may be tried again.
      const retry = await db.from("daily_digests").update({ status: "sending", error: null, updated_at: stamp() })
        .eq("day", day).eq("channel", channel).eq("status", "failed").select("day");
      if (retry.error) throw new Error(retry.error.message);
      return retry.data.length === 1;
    },
    async finish(day, channel, result) {
      const row = "messageId" in result ? { status: "sent", provider_message_id: result.messageId } : { status: "failed", error: result.error };
      const { error: e } = await db.from("daily_digests").update({ ...row, updated_at: stamp() }).eq("day", day).eq("channel", channel);
      if (e) throw new Error(e.message);
    },
  };
}

/** Called by Vercel Cron every evening (vercel.json). Sends today's update to the owner. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return error("awaiting_configuration", "CRON_SECRET is not set");
  if (!timingSafeEqual(hash(req.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`))) {
    return error("unauthenticated", "Wrong or missing cron secret");
  }
  const cfg = supabaseConfig();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cfg || !key) return error("awaiting_configuration", "Supabase is not connected, so there is nothing to report");
  const status = channelStatus();
  if (!status.whatsapp.ready && !status.email.ready) return error("awaiting_configuration", "Neither WhatsApp nor Gmail is configured");

  const db = createClient(cfg.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let summary;
  try {
    summary = await supabaseSummary(db, new Date());
  } catch (e) {
    console.error(`Daily update: ${(e as Error).message}`);
    return error("internal", "Could not read today's figures; nothing was sent");
  }
  const result = await runDigest(summary, { ledger: databaseLedger(db), ready: (c) => status[c].ready, send });
  // A failing status makes the run show as failed in Vercel's cron log.
  return Response.json({ day: summary.day, ...result }, { status: Object.values(result).includes("failed") ? 502 : 200 });
}
