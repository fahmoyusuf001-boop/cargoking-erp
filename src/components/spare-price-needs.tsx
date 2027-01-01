"use client";

import { useMemo, useState } from "react";
import { spareMarginPercent, sparePriceFromMargin } from "@/lib/spares";
import { SparePartLabel } from "@/components/spare-part-label";

export type SpareNeedPriceRow = {
  id: string;
  code: string;
  name: string;
  qty: number;
  unit: string;
  latestReceiptCostKes: number;
};

export function SparePriceNeeds({ rows }: { rows: SpareNeedPriceRow[] }) {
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
    setMargins((current) => ({ ...current, [row.id]: String(spareMarginPercent(price, row.latestReceiptCostKes)) }));
  }

  function setMargin(row: SpareNeedPriceRow, value: string) {
    setMargins((current) => ({ ...current, [row.id]: value }));
    const margin = Number(value);
    if (!value.trim() || !Number.isFinite(margin)) {
      setPrices((current) => ({ ...current, [row.id]: "" }));
      return;
    }
    setPrices((current) => ({ ...current, [row.id]: String(sparePriceFromMargin(row.latestReceiptCostKes, margin)) }));
  }

  if (!rows.length) return <p className="muted">No received parts are waiting for a selling price.</p>;

  return (
    <form className="spares-form" action="/api/spares" method="post">
      <input type="hidden" name="action" value="price-all" />
      <input type="hidden" name="back" value="/spares/prices#needs-selling-price" />
      {rows.map((row) => (
        <article key={row.id} className="spare-mobile-card">
          <input type="hidden" name="partId" value={row.id} />
          <p><SparePartLabel name={row.name} code={row.code} /></p>
          <p>Qty {row.qty} {row.unit} · Latest cost KES {row.latestReceiptCostKes.toLocaleString("en-KE")}</p>
          <div className="spare-price-fill">
            <label className="field">Selling price (KES)
              <input
                name={`sellPriceKes_${row.id}`}
                inputMode="numeric"
                value={prices[row.id] || ""}
                onChange={(event) => setPrice(row, event.target.value)}
              />
            </label>
            <label className="field">Margin %
              <input
                inputMode="decimal"
                value={margins[row.id] || ""}
                onChange={(event) => setMargin(row, event.target.value)}
              />
            </label>
          </div>
        </article>
      ))}
      <button className="btn spares-big" type="submit">Save all</button>
      <p className="muted">{filled.length ? `${filled.length} filled row${filled.length === 1 ? "" : "s"} will be sent for admin approval. Empty rows are skipped.` : "Fill a selling price or margin, then Save all. Empty rows are skipped."}</p>
    </form>
  );
}
