import { redirect } from "next/navigation";
import { canProposeSparePrice, canReceiveSpares, canRequestSpareDelete, canSeeSpareCost } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listOpenSpareOrders } from "@/server/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareDeleteRequest } from "@/components/spare-delete-request";
import { SparePartSearch } from "@/components/spare-part-search";

export default async function SparesReceivePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; needPrice?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const needPrice = Math.max(0, Math.round(Number(query.needPrice) || 0));
  const orders = await listOpenSpareOrders(user);
  const seeCost = canSeeSpareCost(user);
  const canDelete = canRequestSpareDelete(user);
  const waitingOrders = canDelete ? await pendingSpareDeleteIds("ORDER", orders.map((order) => order.id)) : new Set<string>();
  return (
    <>
      <SparesNav user={user} title="Receive against PO" />
      {query.ok && needPrice > 0 ? (
        <p className="flash good">
          Stock received. {needPrice} part{needPrice === 1 ? "" : "s"} need a selling price
          {canProposeSparePrice(user) ? <> · <a href="/spares/prices#needs-selling-price">Needs selling price</a></> : null}
        </p>
      ) : <SparesFlash ok={query.ok} error={query.error} />}
      {query.ok && needPrice > 0 && query.error ? <SparesFlash error={query.error} /> : null}
      {orders.length === 0 ? <p className="muted">No open purchase orders.</p> : <SparePartSearch filterReceive />}
      {orders.map((order) => (
        <form key={order.id} className="section spares-form" action="/api/spares" method="post" encType="multipart/form-data">
          <input type="hidden" name="action" value="receive" />
          <input type="hidden" name="back" value="/spares/receive" />
          <input type="hidden" name="orderId" value={order.id} />
          <h2>{order.supplier}</h2>
          <p className="muted">{order.status}</p>
          {order.lines.map((line) => (
            <label key={line.id} className="field" data-spare-receive-line="" data-code={line.code} data-name={line.name}>
              {line.name} · {line.code} · ordered {line.qtyOrdered} · received {line.qtyReceived}
              {seeCost && "unitCostKes" in line ? ` · cost ${line.unitCostKes}` : ""}
              <input type="hidden" name="lineId" value={line.id} />
              <input name={`qty_${line.id}`} inputMode="numeric" placeholder="Qty received now" />
            </label>
          ))}
          <label className="field">Supplier invoice number
            <input name="invoiceNumber" required />
          </label>
          <label className="field">Invoice photo
            <input name="photo" type="file" accept="image/*" />
          </label>
          <button className="btn spares-big" type="submit">Receive stock</button>
          {canDelete ? <SpareDeleteRequest entity="ORDER" entityId={order.id} back="/spares/receive" waiting={waitingOrders.has(order.id)} canRequest /> : null}
        </form>
      ))}
    </>
  );
}
