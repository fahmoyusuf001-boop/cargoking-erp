"use client";

import { useState } from "react";
import { nextFieldPanel, type FieldPanel } from "@/lib/field-loading";

export function FieldInlineForm({
  label,
  saveLabel,
  action,
  hidden,
  context,
  children,
}: {
  label: string;
  saveLabel: string;
  action: string;
  context?: string;
  hidden: { name: string; value: string }[];
  children: React.ReactNode;
}) {
  const [panel, setPanel] = useState<FieldPanel>({ open: false, generation: 0 });
  function act(kind: "toggle" | "cancel") {
    setPanel((current) => nextFieldPanel(current, kind));
  }
  return (
    <div>
      <button type="button" className="btn secondary tiny" aria-expanded={panel.open} onClick={() => act("toggle")}>{label}</button>
      {panel.open ? (
        <form key={panel.generation} className="form-grid" action={action} method="post" style={{ marginTop: 8, minWidth: 280 }}>
          {hidden.map((field) => <input key={field.name} type="hidden" name={field.name} value={field.value} />)}
          {context ? <p className="muted">{context}</p> : null}
          {children}
          <div className="row">
            <button className="btn" type="submit">{saveLabel}</button>
            <button className="btn secondary" type="button" onClick={() => act("cancel")}>Cancel</button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
