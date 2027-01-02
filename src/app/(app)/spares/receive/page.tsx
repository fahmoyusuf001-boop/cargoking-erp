import { redirect } from "next/navigation";
import { isSuperAdmin } from "@/lib/account-guards";
import { canProposeSparePrice, canReceiveSpares, canSeeSpareCost } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listOpenSpareOrders } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePartSearch } from "@/components/spare-part-search";
import { spareNeedPriceMessage, spareQtyLabel, spareReceiveLineLabel } from "@/lib/spares";
import { spareNeedsTyreSerial } from "@/lib/tyres";
import { SubmitButton } from "@/components/submit-button";

export default async function SparesReceivePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; needPrice?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const needPrice = Math.max(0, Math.round(Number(query.needPrice) || 0));
  const orders = await listOpenSpareOrders(user);
  const seeCost = canSeeSpareCost(user);
  return (
    <>
      <SparesNav user={user} title="Receive against PO" />
      {query.ok && needPrice > 0 ? (
        <p className="flash good">
          Stock received. {spareNeedPriceMessage(needPrice)}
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
          <h2><a href={`/spares/orders/${order.id}`}>{order.supplier}</a></h2>
          <p className="muted">{order.status}{order.status === "PARTIAL" ? ` · Balance to come: ${spareQtyLabel(order.qtyBalance)}` : ""}</p>
          {isSuperAdmin(user) ? <p><a className="btn secondary" href={`/spares/orders/${order.id}/edit?back=/spares/receive`}>Edit order</a></p> : null}
          {order.lines.map((line) => (
            <label key={line.id} className="field" data-spare-receive-line="" data-code={line.code} data-name={line.name}>
              {spareReceiveLineLabel({
                name: line.name,
                code: line.code,
                qtyOrdered: line.qtyOrdered,
                qtyReceived: line.qtyReceived,
                unitCostKes: seeCost && "unitCostKes" in line ? line.unitCostKes : undefined,
              })}
              <b className="spare-balance-come">Balance to come: {spareQtyLabel(line.qtyBalance)}</b>
              <input type="hidden" name="lineId" value={line.id} />
              <input name={`qty_${line.id}`} inputMode="numeric" placeholder="Qty received now" />
              {canProposeSparePrice(user) ? <input name={`sellPrice_${line.id}`} inputMode="numeric" placeholder="Proposed selling price, if none yet" /> : null}
              {spareNeedsTyreSerial(line) ? (
                <>
                  <textarea name={`serials_${line.id}`} rows={2} placeholder="One serial per tyre. No serial, no stock." />
                  <input name={`brand_${line.id}`} placeholder="Brand" />
                  <input name={`size_${line.id}`} placeholder="Size" />
                  <select name={`kind_${line.id}`} defaultValue="NEW"><option>NEW</option><option>RE-TREAD</option></select>
                </>
              ) : null}
            </label>
          ))}
          <label className="field">Supplier invoice number
            <input name="invoiceNumber" required />
          </label>
          <label className="field">Invoice photo
            <input name="photo" type="file" accept="image/*" />
          </label>
          <SubmitButton className="btn spares-big">Receive stock</SubmitButton>
        </form>
      ))}
    </>
  );
}
