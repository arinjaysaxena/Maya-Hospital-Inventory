import { CHANNELS, type Channel } from "./send.ts";
import type { DailySummary } from "./summary.ts";

export type Outcome = "sent" | "already_handled" | "awaiting_configuration" | "failed";

/** Remembers what was sent, so a repeated job never messages the owner twice. */
export type Ledger = {
  /** True if this run may send; false if another run already sent or is sending. */
  claim(day: string, channel: Channel): Promise<boolean>;
  finish(day: string, channel: Channel, result: { messageId: string } | { error: string }): Promise<void>;
};

/** Each channel is independent: a WhatsApp failure never stops the email. */
export async function runDigest(
  summary: DailySummary,
  deps: { ledger: Ledger; ready: (c: Channel) => boolean; send: (c: Channel, s: DailySummary) => Promise<string>; log?: (m: string) => void },
): Promise<Record<Channel, Outcome>> {
  const log = deps.log ?? console.error;
  const one = async (c: Channel): Promise<Outcome> => {
    if (!deps.ready(c)) return "awaiting_configuration";
    try {
      if (!(await deps.ledger.claim(summary.day, c))) return "already_handled";
    } catch (e) {
      log(`Daily update, ${c}: could not record the send, so nothing was sent. ${(e as Error).message}`);
      return "failed";
    }
    let result: { messageId: string } | { error: string };
    try {
      result = { messageId: await deps.send(c, summary) };
    } catch (e) {
      result = { error: (e as Error).message.slice(0, 500) };
      log(`Daily update, ${c}: ${result.error}`);
    }
    try {
      await deps.ledger.finish(summary.day, c, result);
    } catch (e) {
      log(`Daily update, ${c}: result not recorded. ${(e as Error).message}`);
    }
    return "messageId" in result ? "sent" : "failed";
  };
  const [whatsapp, email] = await Promise.all(CHANNELS.map(one));
  return { whatsapp, email };
}
