import { redirect } from "next/navigation";
import { canProposeSparePrice, canReceiveSpares, canRequestSpareDelete, canSeeSpares, canSeeSparesSummary, sparesHomeTitle } from "@/lib/permissions";
import { SPARE_NO_PRICE_YET, spareHasApprovedPrice } from "@/lib/spares";
import { getCurrentUser } from "@/lib/session";
import { sparesHome } from "@/server/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareDeleteRequest } from "@/components/spare-delete-request";
import { SparePartSearch } from "@/components/spare-part-search";
import { spareFitsLabel } from "@/lib/spares-catalog";
import { SparePartLabel } from "@/components/spare-part-label";

export default async function SparesHomePage({ searchParams }: { searchParams: Promise<{ q?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user)) redirect("/");
  const query = await searchParams;
  const home = await sparesHome(user, query.q || "");
  const canDelete = canRequestSpareDelete(user);
  const waitingParts = canDelete ? await pendingSpareDeleteIds("PART", home.parts.map((part) => part.id)) : new Set<string>();
  return (
    <>
      <SparesNav user={user} title={sparesHomeTitle(user)} />
      <SparesFlash ok={query.ok} error={query.error} />
      {canSeeSparesSummary(user) ? (
        <div className="spares-actions">
          <a className="btn spares-big" href="/spares/summary">Summary</a>
        </div>
      ) : null}
      {canReceiveSpares(user) ? (
        <div className="spares-actions">
          <a className="btn spares-big" href="/spares/receive">Receive</a>
          <a className="btn spares-big" href="/spares/issue">Issue / Sale</a>
          <a className="btn spares-big" href="/spares/count">Stock count</a>
          <a className="btn spares-big" href="/spares/sales">Sale invoices</a>
        </div>
      ) : null}
      {canProposeSparePrice(user) && home.needPriceCount > 0 ? (
        <p><a href="/spares/prices#needs-selling-price">{home.needPriceCount} part{home.needPriceCount === 1 ? "" : "s"} need a selling price</a></p>
      ) : null}
      <SparePartSearch initialQuery={query.q || ""} />
      <p className="muted">{home.lowStock} low-stock part{home.lowStock === 1 ? "" : "s"} · {home.pendingIssues} waiting approval</p>
      <div className="spare-desktop-table table-scroll">
        <table>
          <thead>
            <tr>
              <th>Name</th><th>Code</th><th>Fits</th><th>Shelf</th><th>Qty</th><th>Price</th>
              {home.seeCost ? <th>Cost</th> : null}
              {home.seeProfit ? <th>Margin</th> : null}
              {canDelete ? <th>Delete</th> : null}
            </tr>
          </thead>
          <tbody>
            {home.parts.map((part) => (
              <tr key={part.id}>
                <td><a href={`/spares/parts/${part.id}`}><SparePartLabel name={part.name} code={part.code} /></a></td>
                <td className="spare-part-label"><span>{part.code}</span></td>
                <td>{spareFitsLabel(part.fits)}</td>
                <td>{part.shelfLocation || "—"}</td>
                <td>{part.qty <= 0 ? "Not in stock" : `${part.qty} ${part.unit}`}</td>
                <td>{spareHasApprovedPrice(part.sellPriceKes) ? part.sellPriceKes.toLocaleString("en-KE") : SPARE_NO_PRICE_YET}</td>
                {home.seeCost ? <td>{"costKes" in part ? part.costKes : ""}</td> : null}
                {home.seeProfit ? <td>{"marginKes" in part ? part.marginKes : ""}</td> : null}
                {canDelete ? (
                  <td>
                    <SpareDeleteRequest entity="PART" entityId={part.id} back="/spares" waiting={waitingParts.has(part.id)} canRequest />
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="spare-mobile-cards">
        {home.parts.map((part) => (
          <article key={part.id} className="spare-mobile-card">
            <p><a href={`/spares/parts/${part.id}`}><SparePartLabel name={part.name} code={part.code} /></a></p>
            <p>Fits {spareFitsLabel(part.fits)} · Shelf {part.shelfLocation || "—"}</p>
            <p>Qty {part.qty <= 0 ? "Not in stock" : `${part.qty} ${part.unit}`} · Price {spareHasApprovedPrice(part.sellPriceKes) ? part.sellPriceKes.toLocaleString("en-KE") : SPARE_NO_PRICE_YET}</p>
            {home.seeCost && "costKes" in part ? <p>Cost {part.costKes}</p> : null}
            {home.seeProfit && "marginKes" in part ? <p>Margin {part.marginKes}</p> : null}
            {canDelete ? <SpareDeleteRequest entity="PART" entityId={part.id} back="/spares" waiting={waitingParts.has(part.id)} canRequest /> : null}
          </article>
        ))}
      </div>
    </>
  );
}
