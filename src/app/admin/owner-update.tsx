"use client";

import { useEffect, useState } from "react";
import { Mail, MessageCircle, Send } from "lucide-react";
import { Badge, Button, SectionHead } from "@/components/ui";
import { notify, useDb, useNow } from "@/lib/demo/store";
import { demoSummary } from "@/lib/digest/from-demo";
import { emailContent, whatsappText } from "@/lib/digest/summary";
import type { Channel } from "@/lib/digest/send";
import x from "@/components/styles/extra.module.css";

type Status = Record<Channel, { ready: boolean; missing: string[] }>;

/** Preview of the 9 pm update, and a test send to the owner set in the environment. */
export function OwnerUpdate() {
  const { s } = useDb();
  const now = useNow();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<Channel | null>(null);

  useEffect(() => {
    let gone = false;
    fetch("/api/v1/digest/test", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((v: Status | null) => { if (!gone) setStatus(v); })
      .catch(() => {});
    return () => { gone = true; };
  }, []);

  if (!now) return null;
  const summary = demoSummary(s, now);
  const email = emailContent(summary);

  const test = async (channel: Channel) => {
    setBusy(channel);
    try {
      const res = await fetch("/api/v1/digest/test", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channel, summary }),
      });
      const body = (await res.json().catch(() => null)) as { error?: { message: string } } | null;
      notify(res.ok ? `Test update accepted by ${channel === "email" ? "Gmail" : "WhatsApp"}. Check the owner’s inbox.` : body?.error?.message ?? "The test could not be sent.");
    } catch {
      notify("The test could not be sent. Is the app still running?");
    } finally {
      setBusy(null);
    }
  };

  const head = (channel: Channel, title: string) => {
    const c = status?.[channel];
    return (
      <>
        <SectionHead title={title}>
          <div className={x.tools}>
            <Badge tone={c?.ready ? "ok" : "muted"}>{c?.ready ? "Configured" : "Awaiting configuration"}</Badge>
            <Button small variant="primary" icon={Send} disabled={!c?.ready || busy !== null} onClick={() => test(channel)}>
              {busy === channel ? "Sending…" : "Send test"}
            </Button>
          </div>
        </SectionHead>
        {c && !c.ready && (
          <p style={{ padding: "0 24px 16px", fontSize: 13, overflowWrap: "anywhere" }}>
            {c.missing.length ? `Set in .env.local: ${c.missing.join(", ")}` : "A value in .env.local is not valid. Check the number, email address and provider."}
          </p>
        )}
      </>
    );
  };

  return (
    <div className={x.stack} style={{ gap: 32 }}>
      <p style={{ maxWidth: 760 }}>
        Once the live app is set up, the owner gets this update every evening around 9 pm on WhatsApp and Gmail. Below is today’s, made from the demo data.
      </p>
      <div className={x.previews}>
        <section>
          {head("whatsapp", "WhatsApp")}
          <div className={x.chat}><MessageCircle size={18} aria-hidden /><p>{whatsappText(summary)}</p></div>
        </section>
        <section>
          {head("email", "Gmail")}
          <p className={x.mailSubject}><Mail size={18} aria-hidden />{email.subject}</p>
          <iframe title="Email preview" className={x.mail} sandbox="" srcDoc={email.html} />
        </section>
      </div>
    </div>
  );
}
