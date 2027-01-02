import { spareCostFlags, spareMarginPercent } from "@/lib/spares";

export function SpareCostFlags({
  costKes,
  sellPriceKes,
  lastPoCostKes,
}: {
  costKes: number;
  sellPriceKes: number;
  lastPoCostKes?: number | null;
}) {
  const flags = spareCostFlags({ costKes, sellPriceKes, lastPoCostKes });
  return (
    <div>
      <p>Buying cost KES {costKes.toLocaleString("en-KE")}{sellPriceKes > 0 ? ` · Margin ${spareMarginPercent(sellPriceKes, costKes)}%` : ""}</p>
      {flags.map((flag) => <p key={flag} className="flash bad">{flag}</p>)}
    </div>
  );
}
