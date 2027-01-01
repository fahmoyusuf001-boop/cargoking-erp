import { redirect } from "next/navigation";
import { canApproveSparePrice, canProposeSparePrice, canRequestSpareDelete } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listSparePrices } from "@/server/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareDeleteRequest } from "@/components/spare-delete-request";

export default async function SparesPricesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canProposeSparePrice(user) && !canApproveSparePrice(user)) redirect("/spares");
  const query = await searchParams;
  const parts = await listSparePrices(user);
  const admin = canApproveSparePrice(user);
  const canDelete = canRequestSpareDelete(user);
  const waitingPrices = canDelete ? await pendingSpareDeleteIds("PRICE", parts.filter((part) => part.pendingSellPriceKes != null).map((part) => part.id)) : new Set<string>();
  return (
    <>
      <SparesNav user={user} title={admin ? "Price approval" : "Propose prices"} />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>A selling price stays pending until an admin approves it. Clerks never see cost or margin.</p>
      {parts.map((part) => (
        <article key={part.id} className="section">
          <h2>{part.name} · {part.code}</h2>
          <p>Current price KES {part.sellPriceKes.toLocaleString("en-KE")}
            {"costKes" in part ? ` · Cost ${part.costKes}` : ""}
            {"marginKes" in part ? ` · Margin ${part.marginKes}` : ""}
            {part.pendingSellPriceKes != null ? ` · Pending ${part.pendingSellPriceKes}` : ""}
          </p>
          {canProposeSparePrice(user) ? (
            <form className="row" action="/api/spares" method="post">
              <input type="hidden" name="action" value="price" />
              <input type="hidden" name="back" value="/spares/prices" />
              <input type="hidden" name="partId" value={part.id} />
              <input name="sellPriceKes" inputMode="numeric" placeholder="New selling price" />
              <button className="btn" type="submit">Propose price</button>
            </form>
          ) : null}
          {admin && part.pendingSellPriceKes != null ? (
            <form className="row" action="/api/spares" method="post">
              <input type="hidden" name="action" value="decide-price" />
              <input type="hidden" name="back" value="/spares/prices" />
              <input type="hidden" name="partId" value={part.id} />
              <button className="btn" name="decision" value="approve" type="submit">Approve price</button>
              <button className="btn secondary" name="decision" value="reject" type="submit">Reject</button>
            </form>
          ) : null}
          {canDelete && part.pendingSellPriceKes != null ? (
            <SpareDeleteRequest entity="PRICE" entityId={part.id} back="/spares/prices" waiting={waitingPrices.has(part.id)} canRequest />
          ) : null}
        </article>
      ))}
    </>
  );
}
