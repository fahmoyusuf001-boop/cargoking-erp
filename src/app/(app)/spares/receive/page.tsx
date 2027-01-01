import { redirect } from "next/navigation";
import { canReceiveSpares, canSeeSpareCost } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listOpenSpareOrders } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";

export default async function SparesReceivePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const orders = await listOpenSpareOrders(user);
  const seeCost = canSeeSpareCost(user);
  return (
    <>
      <SparesNav user={user} title="Receive against PO" />
      <SparesFlash ok={query.ok} error={query.error} />
      {orders.length === 0 ? <p className="muted">No open purchase orders.</p> : null}
      {orders.map((order) => (
        <form key={order.id} className="section spares-form" action="/api/spares" method="post" encType="multipart/form-data">
          <input type="hidden" name="action" value="receive" />
          <input type="hidden" name="back" value="/spares/receive" />
          <input type="hidden" name="orderId" value={order.id} />
          <h2>{order.supplier}</h2>
          <p className="muted">{order.status}</p>
          {order.lines.map((line) => (
            <label key={line.id} className="field">
              {line.code} · {line.name} · ordered {line.qtyOrdered} · received {line.qtyReceived}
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
        </form>
      ))}
    </>
  );
}
