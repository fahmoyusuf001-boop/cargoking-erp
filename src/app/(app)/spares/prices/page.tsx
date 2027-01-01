import { redirect } from "next/navigation";
import { canApproveSparePrice, canProposeSparePrice, canRequestSpareDelete, canSeeSpareProfit } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listSparePrices } from "@/server/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePriceNeeds } from "@/components/spare-price-needs";
import { SparePriceList } from "@/components/spare-price-list";
import { SparePendingPrices } from "@/components/spare-pending-prices";

export default async function SparesPricesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canProposeSparePrice(user) && !canApproveSparePrice(user)) redirect("/spares");
  const query = await searchParams;
  const parts = await listSparePrices(user);
  const admin = canApproveSparePrice(user);
  const canDelete = canRequestSpareDelete(user);
  const waitingPrices = canDelete ? await pendingSpareDeleteIds("PRICE", parts.filter((part) => part.pendingSellPriceKes != null).map((part) => part.id)) : new Set<string>();
  const needs = parts.filter((part) => part.needsSellingPrice);
  const pending = parts.filter((part) => part.pendingSellPriceKes != null);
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
              pendingMarginKes: "pendingMarginKes" in part ? part.pendingMarginKes : undefined,
              pendingMarginPercent: "pendingMarginPercent" in part ? part.pendingMarginPercent : undefined,
            }))}
          />
        </section>
      ) : null}
      {canProposeSparePrice(user) ? (
        <section className="section" id="needs-selling-price">
          <h2>Needs selling price</h2>
          <p className="muted">Received parts with no approved selling price and no pending proposal. Margin % fills the price from the latest receipt cost, rounded to whole KES.</p>
          <SparePriceNeeds
            rows={needs.map((part) => ({
              id: part.id,
              code: part.code,
              name: part.name,
              qty: part.qty,
              unit: part.unit,
              latestReceiptCostKes: "latestReceiptCostKes" in part ? Number(part.latestReceiptCostKes) : 0,
            }))}
          />
        </section>
      ) : null}
      <SparePriceList
        canPropose={canProposeSparePrice(user)}
        canDelete={canDelete}
        waitingIds={[...waitingPrices]}
        rows={parts.map((part) => ({
          id: part.id,
          code: part.code,
          name: part.name,
          sellPriceKes: part.sellPriceKes,
          pendingSellPriceKes: part.pendingSellPriceKes,
          costKes: "costKes" in part ? part.costKes : undefined,
          marginKes: "marginKes" in part ? part.marginKes : undefined,
        }))}
      />
    </>
  );
}
