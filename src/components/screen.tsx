"use client";

import type { ReactNode } from "react";
import { DEMO_ON, useDemoState } from "@/lib/demo/store";
import { PageHead } from "./ui";
import sh from "./styles/shell.module.css";
import x from "./styles/extra.module.css";

/** Shows a screen once there is data for it; says so honestly when there is none. */
export function Screen({ title, children }: { title: string; children: ReactNode }) {
  const ready = useDemoState();
  if (!DEMO_ON) {
    return (
      <>
        <PageHead title={title} />
        <div className={x.awaiting}>
          <p style={{ fontSize: 18 }}>Awaiting configuration</p>
          <p className={x.hitMeta} style={{ fontSize: 14 }}>
            The database is not connected yet, so there is nothing to show on this screen.
          </p>
        </div>
      </>
    );
  }
  return ready ? children : <div className={sh.loading} aria-busy="true" />;
}
