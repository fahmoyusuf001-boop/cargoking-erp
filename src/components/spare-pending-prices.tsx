"use client";

import { useState } from "react";
import { SPARE_NO_PRICE_YET, spareBelowCostMessage, spareCurrentPriceLabel, spareHasApprovedPrice, spareMarginPercent, sparePriceBelowCost } from "@/lib/spares";
import { SparePartLabel } from "@/components/spare-part-label";
import { SubmitButton } from "@/components/submit-button";
import { SpareCostFlags } from "@/components/spare-cost-fix";

export type SparePendingPriceRow = {
  id: string;
  code: string;
  name: string;
  sellPriceKes: number;
  pendingSellPriceKes: number;
  costKes?: number;
  latestReceiptCostKes?: number;
  floorCostKes?: number;
  pendingMarginKes?: number | null;
  pendingMarginPercent?: number | null;
};

export function SparePendingPrices({ rows, back = "/spares/approvals" }: { rows: SparePendingPriceRow[]; seeProfit?: boolean; back?: string }) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  if (!rows.length) return <p className="muted">No pending prices are waiting.</p>;
  return (
    <div className="spares-form">
      {rows.map((part) => {
        const floor = part.floorCostKes ?? part.latestReceiptCostKes ?? part.costKes ?? 0;
        const cost = part.costKes ?? floor;
        const typed = (edits[part.id] || "").trim();
        const price = typed ? Math.round(Number(typed)) : part.pendingSellPriceKes;
        const below = sparePriceBelowCost(price, floor);
        const margin = spareMarginPercent(price, cost);
        return (
          <article key={part.id} className="spare-mobile-card">
            <p><SparePartLabel name={part.name} code={part.code} /></p>
            <p>
              Cost KES {cost.toLocaleString("en-KE")}
              {" · "}{spareHasApprovedPrice(part.sellPriceKes) ? spareCurrentPriceLabel(part.sellPriceKes) : SPARE_NO_PRICE_YET}
              {" · "}Proposed KES {part.pendingSellPriceKes.toLocaleString("en-KE")}
              {" · "}Margin {margin}%
            </p>
            <label className="field">Edited price (optional)
              <input inputMode="numeric" value={edits[part.id] || ""} onChange={(event) => setEdits((current) => ({ ...current, [part.id]: event.target.value }))} placeholder={String(part.pendingSellPriceKes)} />
            </label>
            <SpareCostFlags costKes={cost} sellPriceKes={price} lastPoCostKes={part.latestReceiptCostKes} />
            {below ? <p className="flash bad">{spareBelowCostMessage(floor)}</p> : null}
            <div className="row">
              <form action="/api/spares" method="post">
                <input type="hidden" name="action" value="decide-price" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="partId" value={part.id} />
                <input type="hidden" name="decision" value="approve" />
                <input type="hidden" name="approvedPrice" value={typed} />
                <SubmitButton className="btn" disabled={below}>Approve</SubmitButton>
              </form>
              <form action="/api/spares" method="post">
                <input type="hidden" name="action" value="decide-price" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="partId" value={part.id} />
                <input type="hidden" name="decision" value="reject" />
                <SubmitButton className="btn secondary">Reject</SubmitButton>
              </form>
            </div>
          </article>
        );
      })}
      <form action="/api/spares" method="post">
        <input type="hidden" name="action" value="decide-prices" />
        <input type="hidden" name="back" value={back} />
        {rows.map((part) => <input key={part.id} type="hidden" name="partId" value={part.id} />)}
        <SubmitButton className="btn spares-big">Approve all</SubmitButton>
      </form>
    </div>
  );
}
