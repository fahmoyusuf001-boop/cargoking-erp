"use client";

import { useMemo, useState } from "react";
import { SparePartLabel } from "@/components/spare-part-label";
import { SpareDeleteRequest } from "@/components/spare-delete-request";

export type SparePriceListRow = {
  id: string;
  code: string;
  name: string;
  sellPriceKes: number;
  pendingSellPriceKes: number | null;
  costKes?: number;
  marginKes?: number;
};

export function SparePriceList({
  rows,
  canPropose,
  waitingIds,
  canDelete,
}: {
  rows: SparePriceListRow[];
  canPropose: boolean;
  waitingIds: string[];
  canDelete: boolean;
}) {
  const [query, setQuery] = useState("");
  const waiting = useMemo(() => new Set(waitingIds), [waitingIds]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const sorted = [...rows].sort((left, right) => left.name.localeCompare(right.name) || left.code.localeCompare(right.code));
    if (!needle) return sorted;
    return sorted.filter((row) => `${row.name} ${row.code}`.toLowerCase().includes(needle));
  }, [query, rows]);

  return (
    <section className="section">
      <h2>All prices</h2>
      <label className="field">Search parts
        <input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Type a name or code" />
      </label>
      {visible.map((part) => (
        <article key={part.id} className="spare-mobile-card">
          <p><SparePartLabel name={part.name} code={part.code} /></p>
          <p>Current price KES {part.sellPriceKes.toLocaleString("en-KE")}
            {part.costKes != null ? ` · Cost ${part.costKes}` : ""}
            {part.marginKes != null ? ` · Margin ${part.marginKes}` : ""}
            {part.pendingSellPriceKes != null ? ` · Pending ${part.pendingSellPriceKes}` : ""}
          </p>
          {canPropose ? (
            <form className="row" action="/api/spares" method="post">
              <input type="hidden" name="action" value="price" />
              <input type="hidden" name="back" value="/spares/prices" />
              <input type="hidden" name="partId" value={part.id} />
              <input name="sellPriceKes" inputMode="numeric" placeholder="New selling price" />
              <button className="btn" type="submit">Propose price</button>
            </form>
          ) : null}
          {canDelete && part.pendingSellPriceKes != null ? (
            <SpareDeleteRequest entity="PRICE" entityId={part.id} back="/spares/prices" waiting={waiting.has(part.id)} canRequest />
          ) : null}
        </article>
      ))}
    </section>
  );
}
