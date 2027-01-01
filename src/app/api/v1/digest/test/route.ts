import { connection } from "next/server";
import { z } from "zod";
import { CHANNELS, channelStatus, send } from "@/lib/digest/send";
import { DailySummary } from "@/lib/digest/summary";

/**
 * Local development only: sends the demo update so the owner's WhatsApp and Gmail
 * set-up can be checked before the database exists. It has no login, so it does not
 * exist in a deployed build. Recipients always come from the environment.
 */
const available = () => process.env.NODE_ENV === "development";
const missing = () => new Response(null, { status: 404 });

const TestRequest = z.object({ channel: z.enum(CHANNELS), summary: DailySummary });

export async function GET() {
  await connection();
  return available() ? Response.json(channelStatus()) : missing();
}

export async function POST(req: Request) {
  if (!available()) return missing();
  // Other websites open in the same browser must not be able to trigger a send.
  const origin = req.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== req.headers.get("host") || !req.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: { code: "forbidden_role", message: "Send this from the Admin screen" } }, { status: 403 });
  }
  const body = TestRequest.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: { code: "invalid_request", message: "The update is not valid" } }, { status: 400 });
  const { channel, summary } = body.data;
  if (!channelStatus()[channel].ready) {
    return Response.json({ error: { code: "awaiting_configuration", message: "This channel is not configured yet" } }, { status: 503 });
  }
  try {
    await send(channel, { ...summary, demo: true });
    return Response.json({ sent: true });
  } catch (e) {
    return Response.json({ error: { code: "internal", message: (e as Error).message } }, { status: 502 });
  }
}
