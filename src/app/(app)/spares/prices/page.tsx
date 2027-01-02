import { redirect } from "next/navigation";
import { canApproveSparePrice, canProposeSparePrice, canSeeSpareCost } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listSparePrices } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePriceNeeds } from "@/components/spare-price-needs";
import { SparePriceList } from "@/components/spare-price-list";

export default async function SparesPricesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; priceFail?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canProposeSparePrice(user) && !canApproveSparePrice(user)) redirect("/spares");
  const query = await searchParams;
  const parts = await listSparePrices(user);
  const seeCost = canSeeSpareCost(user) || canApproveSparePrice(user);
  const needs = parts.filter((part) => part.needsSellingPrice);
  const rowErrors = Object.fromEntries((query.priceFail || "").split("|").flatMap((item) => {
    const split = item.indexOf(":");
    if (split < 1) return [];
    return [[item.slice(0, split), item.slice(split + 1)]];
  }));
  return (
    <>
      <SparesNav user={user} title="Propose prices" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>A selling price stays pending until the Spares manager or an admin approves it. The current approved price stays live until then.</p>
      {canProposeSparePrice(user) ? (
        <section className="section" id="needs-selling-price">
          <h2>Needs selling price</h2>
          <p className="muted">Received parts with no approved selling price and no pending proposal. A price at or below cost is blocked. Empty rows are skipped.</p>
          <SparePriceNeeds
            seeCost={seeCost}
            rowErrors={rowErrors}
            rows={needs.map((part) => ({
              id: part.id,
              code: part.code,
              name: part.name,
              qty: part.qty,
              unit: part.unit,
              floorCostKes: part.floorCostKes,
              costKes: "costKes" in part ? part.costKes : part.floorCostKes,
              sellPriceKes: part.sellPriceKes,
              lastPoCostKes: part.latestReceiptCostKes,
            }))}
          />
        </section>
      ) : null}
      <SparePriceList
        canPropose={canProposeSparePrice(user)}
        rows={parts.map((part) => ({
          id: part.id,
          code: part.code,
          name: part.name,
          sellPriceKes: part.sellPriceKes,
          pendingSellPriceKes: part.pendingSellPriceKes,
          costKes: "costKes" in part ? part.costKes : undefined,
          floorCostKes: part.floorCostKes,
          marginKes: "marginKes" in part && part.sellPriceKes > 0 ? part.marginKes : undefined,
          pendingMarginKes: "pendingMarginKes" in part ? part.pendingMarginKes : undefined,
          pendingMarginPercent: "pendingMarginPercent" in part ? part.pendingMarginPercent : undefined,
        }))}
      />
    </>
  );
}
