"use client";

import { useMemo, useState } from "react";
import {
  SPARE_PRICE_OVER_FIVE,
  spareBelowCostMessage,
  spareMarginPercent,
  sparePriceBelowCost,
  sparePriceFromMargin,
  sparePriceOverFiveTimesCost,
} from "@/lib/spares";
import { SparePartLabel } from "@/components/spare-part-label";
import { SpareCostFlags } from "@/components/spare-cost-fix";
import { SubmitButton } from "@/components/submit-button";

export type SpareNeedPriceRow = {
  id: string;
  code: string;
  name: string;
  qty: number;
  unit: string;
  floorCostKes: number;
  costKes?: number;
  sellPriceKes?: number;
  lastPoCostKes?: number | null;
};

export function SparePriceNeeds({ rows, rowErrors = {}, seeCost = true }: { rows: SpareNeedPriceRow[]; rowErrors?: Record<string, string>; seeCost?: boolean }) {
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [margins, setMargins] = useState<Record<string, string>>({});

  const filled = useMemo(() => rows.filter((row) => (prices[row.id] || "").trim()), [prices, rows]);

  function setPrice(row: SpareNeedPriceRow, value: string) {
    setPrices((current) => ({ ...current, [row.id]: value }));
    const price = Math.round(Number(value));
    if (!value.trim() || !Number.isFinite(price)) {
      setMargins((current) => ({ ...current, [row.id]: "" }));
      return;
    }
    setMargins((current) => ({ ...current, [row.id]: String(spareMarginPercent(price, row.costKes ?? row.floorCostKes)) }));
  }

  function setMargin(row: SpareNeedPriceRow, value: string) {
    setMargins((current) => ({ ...current, [row.id]: value }));
    const margin = Number(value);
    if (!value.trim() || !Number.isFinite(margin)) {
      setPrices((current) => ({ ...current, [row.id]: "" }));
      return;
    }
    setPrices((current) => ({ ...current, [row.id]: String(sparePriceFromMargin(row.costKes ?? row.floorCostKes, margin)) }));
  }

  if (!rows.length) return <p className="muted">No received parts are waiting for a selling price.</p>;

  return (
    <form className="spares-form" action="/api/spares" method="post">
      <input type="hidden" name="action" value="price-all" />
      <input type="hidden" name="back" value="/spares/prices" />
      {rows.map((row) => {
        const price = Math.round(Number(prices[row.id] || ""));
        const margin = Number(margins[row.id] || "");
        const typed = Boolean((prices[row.id] || "").trim() || (margins[row.id] || "").trim());
        const below = typed && (
          (((margins[row.id] || "").trim() !== "") && Number.isFinite(margin) && margin <= 0)
          || (Number.isFinite(price) && sparePriceBelowCost(price, row.floorCostKes))
        );
        const over = typed && Number.isFinite(price) && sparePriceOverFiveTimesCost(price, row.floorCostKes);
        return (
          <article key={row.id} className="spare-mobile-card">
            <input type="hidden" name="partId" value={row.id} />
            <p><SparePartLabel name={row.name} code={row.code} /></p>
            <p>Qty {row.qty} {row.unit}{seeCost ? ` · Cost KES ${(row.costKes ?? row.floorCostKes).toLocaleString("en-KE")}` : ""}</p>
            {seeCost ? <SpareCostFlags costKes={row.costKes ?? row.floorCostKes} sellPriceKes={Number(prices[row.id] || row.sellPriceKes || 0)} lastPoCostKes={row.lastPoCostKes} /> : null}
            <div className="spare-price-fill">
              <label className="field">Selling price (KES)
                <input
                  name={`sellPriceKes_${row.id}`}
                  inputMode="numeric"
                  value={prices[row.id] || ""}
                  onChange={(event) => setPrice(row, event.target.value)}
                />
              </label>
              {seeCost ? (
                <label className="field">Margin %
                  <input
                    inputMode="decimal"
                    value={margins[row.id] || ""}
                    onChange={(event) => setMargin(row, event.target.value)}
                  />
                </label>
              ) : null}
            </div>
            {below ? <p className="flash bad">{spareBelowCostMessage(row.floorCostKes, seeCost)}</p> : null}
            {!below && over ? <p className="spares-repeat-warn">{SPARE_PRICE_OVER_FIVE}</p> : null}
            {rowErrors[row.id] ? <p className="flash bad">{rowErrors[row.id]}</p> : null}
          </article>
        );
      })}
      <SubmitButton className="btn spares-big">Save all</SubmitButton>
      <p className="muted">{filled.length ? `${filled.length} filled row${filled.length === 1 ? "" : "s"} will be sent for manager approval. Empty rows are skipped.` : "Fill a selling price or margin, then Save all. Empty rows are skipped."}</p>
    </form>
  );
}
