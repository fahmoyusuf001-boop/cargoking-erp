import { redirect } from "next/navigation";
import { canApproveSparePrice, canProposeSparePrice, canSeeSpareProfit } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listSparePrices } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePriceNeeds } from "@/components/spare-price-needs";
import { SparePriceList } from "@/components/spare-price-list";
import { SparePendingPrices } from "@/components/spare-pending-prices";

export default async function SparesPricesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; priceFail?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canProposeSparePrice(user) && !canApproveSparePrice(user)) redirect("/spares");
  const query = await searchParams;
  const parts = await listSparePrices(user);
  const admin = canApproveSparePrice(user);
  const needs = parts.filter((part) => part.needsSellingPrice);
  const pending = parts.filter((part) => part.pendingSellPriceKes != null);
  const rowErrors = Object.fromEntries((query.priceFail || "").split("|").flatMap((item) => {
    const split = item.indexOf(":");
    if (split < 1) return [];
    return [[item.slice(0, split), item.slice(split + 1)]];
  }));
  return (
    <>
      <SparesNav user={user} title={admin ? "Price approval" : "Propose prices"} />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>A selling price stays pending until an admin approves it. Clerks never see cost or margin.</p>
      {admin ? (
        <section className="section" id="pending-prices">
          <h2>Pending prices</h2>
          <SparePendingPrices
            seeProfit={canSeeSpareProfit(user)}
            rows={pending.map((part) => ({
              id: part.id,
              code: part.code,
              name: part.name,
              sellPriceKes: part.sellPriceKes,
              pendingSellPriceKes: part.pendingSellPriceKes || 0,
              costKes: "costKes" in part ? part.costKes : undefined,
              latestReceiptCostKes: "latestReceiptCostKes" in part ? part.latestReceiptCostKes : undefined,
              floorCostKes: "floorCostKes" in part ? part.floorCostKes : undefined,
              pendingMarginKes: "pendingMarginKes" in part ? part.pendingMarginKes : undefined,
              pendingMarginPercent: "pendingMarginPercent" in part ? part.pendingMarginPercent : undefined,
            }))}
          />
        </section>
      ) : null}
      {canProposeSparePrice(user) ? (
        <section className="section" id="needs-selling-price">
          <h2>Needs selling price</h2>
          <p className="muted">Received parts with no approved selling price and no pending proposal. Margin % fills the price from cost, rounded to whole KES. A price at or below cost is rejected.</p>
          <SparePriceNeeds
            rowErrors={rowErrors}
            rows={needs.map((part) => ({
              id: part.id,
              code: part.code,
              name: part.name,
              qty: part.qty,
              unit: part.unit,
              floorCostKes: "floorCostKes" in part ? Number(part.floorCostKes) : 0,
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
          floorCostKes: "floorCostKes" in part ? part.floorCostKes : undefined,
          marginKes: "marginKes" in part && part.sellPriceKes > 0 ? part.marginKes : undefined,
          pendingMarginKes: "pendingMarginKes" in part ? part.pendingMarginKes : undefined,
          pendingMarginPercent: "pendingMarginPercent" in part ? part.pendingMarginPercent : undefined,
        }))}
      />
    </>
  );
}
