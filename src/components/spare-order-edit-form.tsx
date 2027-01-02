"use client";

import { useState } from "react";
import { spareOrderEditIssue, spareOrderLineLocked } from "@/lib/spare-order-edit";

type Line = {
  id: string;
  code: string;
  name: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCostKes: number;
};

export function SpareOrderEditForm({ orderId, supplier, lines, back }: { orderId: string; supplier: string; lines: Line[]; back: string }) {
  const [supplierName, setSupplierName] = useState(supplier);
  const [draft, setDraft] = useState(() => Object.fromEntries(lines.map((line) => [line.id, { qtyOrdered: String(line.qtyOrdered), unitCostKes: String(line.unitCostKes) }])));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const issue = spareOrderEditIssue({
      supplier: supplierName,
      lines,
      next: lines.filter((line) => !spareOrderLineLocked(line)).map((line) => ({ id: line.id, qtyOrdered: draft[line.id]?.qtyOrdered || "", unitCostKes: draft[line.id]?.unitCostKes || "" })),
    });
    if (issue) {
      setError(issue);
      return;
    }
    setBusy(true);
    setError("");
    const body = new FormData();
    body.set("action", "edit-order");
    body.set("back", back);
    body.set("orderId", orderId);
    body.set("supplierName", supplierName);
    for (const line of lines) {
      if (spareOrderLineLocked(line)) continue;
      body.append("lineId", line.id);
      body.set(`qty_${line.id}`, draft[line.id]?.qtyOrdered || "");
      body.set(`cost_${line.id}`, draft[line.id]?.unitCostKes || "");
    }
    const response = await fetch("/api/spares", { method: "POST", body, headers: { accept: "application/json" } });
    const data = await response.json() as { error?: string; message?: string };
    setBusy(false);
    if (!response.ok) {
      setError(data.error || "Could not update that purchase order");
      return;
    }
    window.location.href = `${back}?ok=${encodeURIComponent(data.message || "Purchase order updated")}`;
  }

  return (
    <form className="section spares-form" onSubmit={(event) => save(event)}>
      <label className="field">Supplier
        <input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} />
      </label>
      {lines.map((line) => {
        const locked = spareOrderLineLocked(line);
        return (
          <fieldset key={line.id} className="section">
            <legend><b>{line.code}</b> {line.name}</legend>
            <p>Received {line.qtyReceived}{locked ? " · fully received, read-only" : line.qtyReceived > 0 ? " · quantity cannot go below this" : ""}</p>
            {locked ? (
              <p>Ordered {line.qtyOrdered} · unit cost KES {line.unitCostKes.toLocaleString("en-KE")}</p>
            ) : (
              <>
                <label className="field">Quantity ordered
                  <input inputMode="numeric" value={draft[line.id]?.qtyOrdered || ""} onChange={(event) => setDraft((current) => ({ ...current, [line.id]: { ...current[line.id], qtyOrdered: event.target.value } }))} />
                </label>
                <label className="field">Unit cost (KES)
                  <input inputMode="numeric" value={draft[line.id]?.unitCostKes || ""} onChange={(event) => setDraft((current) => ({ ...current, [line.id]: { ...current[line.id], unitCostKes: event.target.value } }))} />
                </label>
              </>
            )}
          </fieldset>
        );
      })}
      {error ? <p className="flash bad">{error}</p> : null}
      <button className="btn spares-big" type="submit" disabled={busy}>Save order</button>
    </form>
  );
}
