import { SPARE_NO_PRICE_YET, spareBelowCostMessage, spareCurrentPriceLabel, spareHasApprovedPrice, sparePendingPriceLabel, sparePriceBelowCost } from "@/lib/spares";
import { SparePartLabel } from "@/components/spare-part-label";
import { SubmitButton } from "@/components/submit-button";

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

export function SparePendingPrices({ rows, seeProfit }: { rows: SparePendingPriceRow[]; seeProfit: boolean }) {
  if (!rows.length) return <p className="muted">No pending prices are waiting.</p>;
  return (
    <div className="spares-form">
      {rows.map((part) => {
        const cost = part.floorCostKes ?? part.latestReceiptCostKes ?? part.costKes;
        const below = cost != null && sparePriceBelowCost(part.pendingSellPriceKes, cost);
        return (
          <article key={part.id} className="spare-mobile-card">
            <label className="spare-pending-check">
              <input form="spare-approve-prices" type="checkbox" name="partId" value={part.id} defaultChecked={!below} disabled={below} />
              <SparePartLabel name={part.name} code={part.code} />
            </label>
            <p>
              {cost != null ? `Cost KES ${cost.toLocaleString("en-KE")} · ` : ""}
              {spareHasApprovedPrice(part.sellPriceKes) ? spareCurrentPriceLabel(part.sellPriceKes) : SPARE_NO_PRICE_YET}
              {` · ${sparePendingPriceLabel(part.pendingSellPriceKes, cost, seeProfit && cost != null)}`}
            </p>
            {below && cost != null ? <p className="flash bad">{spareBelowCostMessage(cost)}</p> : null}
            <form action="/api/spares" method="post">
              <input type="hidden" name="action" value="decide-price" />
              <input type="hidden" name="back" value="/spares/prices#pending-prices" />
              <input type="hidden" name="partId" value={part.id} />
              <input type="hidden" name="decision" value="reject" />
              <SubmitButton className="btn secondary">Reject</SubmitButton>
            </form>
          </article>
        );
      })}
      <form id="spare-approve-prices" action="/api/spares" method="post">
        <input type="hidden" name="action" value="decide-prices" />
        <input type="hidden" name="back" value="/spares/prices#pending-prices" />
        <SubmitButton className="btn spares-big">Approve selected</SubmitButton>
      </form>
    </div>
  );
}
