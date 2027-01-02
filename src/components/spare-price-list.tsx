"use client";

import { useMemo, useState } from "react";
import { SPARE_NO_PRICE_YET, SPARE_PRICE_OVER_FIVE, spareBelowCostMessage, spareCurrentPriceLabel, spareHasApprovedPrice, sparePendingPriceLabel, sparePriceBelowCost, sparePriceOverFiveTimesCost } from "@/lib/spares";
import { SparePartLabel } from "@/components/spare-part-label";
import { SubmitButton } from "@/components/submit-button";

export type SparePriceListRow = {
  id: string;
  code: string;
  name: string;
  sellPriceKes: number;
  pendingSellPriceKes: number | null;
  costKes?: number;
  floorCostKes?: number;
  marginKes?: number;
  pendingMarginKes?: number | null;
  pendingMarginPercent?: number | null;
};

export function SparePriceList({
  rows,
  canPropose,
}: {
  rows: SparePriceListRow[];
  canPropose: boolean;
}) {
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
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
      {visible.map((part) => {
        const cost = part.floorCostKes ?? part.costKes ?? 0;
        const draft = drafts[part.id] || "";
        const price = Math.round(Number(draft));
        const typed = Boolean(draft.trim()) && Number.isFinite(price);
        return (
          <article key={part.id} className="spare-mobile-card">
            <p><SparePartLabel name={part.name} code={part.code} /></p>
            <p>{spareHasApprovedPrice(part.sellPriceKes) ? spareCurrentPriceLabel(part.sellPriceKes) : SPARE_NO_PRICE_YET}
              {part.costKes != null ? ` · Cost ${part.costKes}` : ""}
              {spareHasApprovedPrice(part.sellPriceKes) && part.marginKes != null ? ` · Margin ${part.marginKes}` : ""}
              {part.pendingSellPriceKes != null ? ` · ${sparePendingPriceLabel(part.pendingSellPriceKes, part.floorCostKes ?? part.costKes, part.pendingMarginKes != null)}` : ""}
            </p>
            {canPropose ? (
              <form className="row" action="/api/spares" method="post">
                <input type="hidden" name="action" value="price" />
                <input type="hidden" name="back" value="/spares/prices" />
                <input type="hidden" name="partId" value={part.id} />
                <input className="input" name="sellPriceKes" inputMode="numeric" placeholder="New selling price" value={draft} onChange={(event) => setDrafts((current) => ({ ...current, [part.id]: event.target.value }))} />
                <SubmitButton className="btn">Propose price</SubmitButton>
                {typed && sparePriceBelowCost(price, cost) ? <p className="flash bad">{spareBelowCostMessage(cost, part.costKes != null)}</p> : null}
                {typed && !sparePriceBelowCost(price, cost) && sparePriceOverFiveTimesCost(price, cost) ? <p className="spares-repeat-warn">{SPARE_PRICE_OVER_FIVE}</p> : null}
              </form>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
