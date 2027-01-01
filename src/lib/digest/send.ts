/** Server only: sends the daily update to the owner. Recipients come from the environment, never from a request. */
import nodemailer from "nodemailer";
import { emailContent, templateValues, WHATSAPP_TEMPLATE, type DailySummary } from "./summary.ts";

const GRAPH = "https://graph.facebook.com/v26.0";
const TIMEOUT_MS = 15_000;

export type Channel = "whatsapp" | "email";
export const CHANNELS: Channel[] = ["whatsapp", "email"];
type Env = Record<string, string | undefined>;

/** "98xxxxxxxx" or "+91 98xxx xxxxx" → "9198xxxxxxxx"; null if it is not a phone number. */
export function whatsappNumber(raw: string | undefined): string | null {
  const d = (raw ?? "").replace(/[\s()+-]/g, "");
  if (/^[6-9]\d{9}$/.test(d)) return `91${d}`;
  return /^[1-9]\d{10,14}$/.test(d) ? d : null;
}

const emailAddress = (raw: string | undefined) => {
  const e = (raw ?? "").trim();
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e) ? e : null;
};

function whatsappConfig(env: Env) {
  const to = whatsappNumber(env.OWNER_WHATSAPP_NUMBER);
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const token = env.WHATSAPP_API_KEY?.trim();
  return env.WHATSAPP_PROVIDER === "meta" && to && token && /^\d+$/.test(phoneId ?? "") ? { to, phoneId, token } : null;
}

function emailConfig(env: Env) {
  const to = emailAddress(env.OWNER_EMAIL);
  const user = emailAddress(env.GMAIL_USER);
  const pass = env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  return to && user && pass ? { to, user, pass } : null;
}

const NEEDS: Record<Channel, string[]> = {
  whatsapp: ["OWNER_WHATSAPP_NUMBER", "WHATSAPP_PROVIDER", "WHATSAPP_API_KEY", "WHATSAPP_PHONE_NUMBER_ID"],
  email: ["OWNER_EMAIL", "GMAIL_USER", "GMAIL_APP_PASSWORD"],
};

/** Whether each channel can send, and which variables are still empty. Never the values. */
export function channelStatus(env: Env = process.env): Record<Channel, { ready: boolean; missing: string[] }> {
  const one = (c: Channel, ready: boolean) => ({ ready, missing: NEEDS[c].filter((k) => !env[k]?.trim()) });
  return { whatsapp: one("whatsapp", Boolean(whatsappConfig(env))), email: one("email", Boolean(emailConfig(env))) };
}

async function sendWhatsapp(s: DailySummary, env: Env, post: typeof fetch): Promise<string> {
  const cfg = whatsappConfig(env);
  if (!cfg) throw new Error("WhatsApp is not configured");
  const res = await post(`${GRAPH}/${cfg.phoneId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      messaging_product: "whatsapp", to: cfg.to, type: "template",
      template: {
        name: WHATSAPP_TEMPLATE.name, language: { code: WHATSAPP_TEMPLATE.language },
        components: [{ type: "body", parameters: templateValues(s).map((text) => ({ type: "text", text })) }],
      },
    }),
  });
  const body = (await res.json().catch(() => null)) as { messages?: { id: string }[]; error?: { code?: number; message?: string } } | null;
  const id = body?.messages?.[0]?.id;
  if (!res.ok || !id) throw new Error(`WhatsApp refused the message (${body?.error?.code ?? res.status}): ${body?.error?.message ?? "no details"}`);
  return id;
}

async function sendEmail(s: DailySummary, env: Env): Promise<string> {
  const cfg = emailConfig(env);
  if (!cfg) throw new Error("Gmail is not configured");
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true, auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS,
  });
  const info = await transport.sendMail({ from: { name: "Maya Hospital Pharmacy", address: cfg.user }, to: cfg.to, ...emailContent(s) });
  return info.messageId;
}

/** Sends on one channel and returns the provider's message id. Throws if it was not accepted. */
export function send(channel: Channel, s: DailySummary, env: Env = process.env, post: typeof fetch = fetch): Promise<string> {
  return channel === "whatsapp" ? sendWhatsapp(s, env, post) : sendEmail(s, env);
}
