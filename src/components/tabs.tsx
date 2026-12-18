"use client";

import { useState } from "react";

/** Full page links. Next.js <Link> keeps the same path and only changes the query, and that soft navigation does not refresh these server pages, so a tab click looks dead. */
export function Tabs({ tabs, className }: { tabs: { href: string; label: string; count?: number; active: boolean }[]; plain?: boolean; className?: string }) {
  const [pending, setPending] = useState("");
  return (
    <div className={className ? `tabs ${className}` : "tabs"}>
      {tabs.map((tab) => {
        const pressed = pending === tab.href;
        return (
          <a key={tab.href} href={tab.href} className={tab.active ? "tab on" : pressed ? "tab pending" : "tab"} aria-current={tab.active ? "page" : undefined} onClick={() => setPending(tab.href)}>
            {tab.label}
            {typeof tab.count === "number" ? <span className="count">{tab.count}</span> : null}
          </a>
        );
      })}
    </div>
  );
}
