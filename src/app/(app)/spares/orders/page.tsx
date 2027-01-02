import { redirect } from "next/navigation";
import { isSuperAdmin } from "@/lib/account-guards";
import { canApproveSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listSpareOrders, spareLookups } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePartSearch } from "@/components/spare-part-search";
import { spareQtyLabel } from "@/lib/spares";
import { SparePartLabel } from "@/components/spare-part-label";
import { SpareEmpty } from "@/components/spare-empty";

export default async function SparesOrdersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; category?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canApproveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const lookups = await spareLookups();
  const orders = await listSpareOrders(user);
  return (
    <>
      <SparesNav user={user} title="Purchase orders" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p><a className="btn" href="/spares/parts/new">Add part</a></p>
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="order" />
        <input type="hidden" name="back" value="/spares/orders" />
        <label className="field">Supplier
          <input name="supplierName" required />
        </label>
        <SparePartSearch pickPart />
        <label className="field">Part
          <select name="partId" required>
            <option value="">Choose part</option>
            {lookups.parts.map((part) => <option key={part.id} value={part.id}>{part.name} · {part.code}</option>)}
          </select>
        </label>
        <label className="field">Quantity
          <input name="qty" required />
        </label>
        <label className="field">Unit cost (KES)
          <input name="unitCostKes" required />
        </label>
        <button className="btn spares-big" type="submit">Save purchase order</button>
      </form>
      <section className="section">
        <h2>Orders</h2>
        {orders.length === 0 ? <SpareEmpty>No purchase orders yet. Save an order above, then receive the stock when it arrives.</SpareEmpty> : null}
        {orders.map((order) => (
          <article key={order.id} className="spare-mobile-card">
            <p><a href={`/spares/orders/${order.id}`}><b>{order.supplier}</b></a> · {order.status}</p>
            {isSuperAdmin(user) && (order.status === "ORDERED" || order.status === "PARTIAL") ? <p><a className="btn secondary" href={`/spares/orders/${order.id}/edit?back=/spares/orders`}>Edit order</a></p> : null}
            {order.status === "PARTIAL" ? <p><b>Balance to come: {spareQtyLabel(order.qtyBalance)}</b></p> : null}
            {order.lines.map((line) => (
              <p key={line.id}>
                <SparePartLabel name={line.name} code={line.code} />
                {` · ordered ${spareQtyLabel(line.qtyOrdered)} · received ${spareQtyLabel(line.qtyReceived)} · balance to come ${spareQtyLabel(line.qtyBalance)}`}
                {"unitCostKes" in line && line.unitCostKes != null ? ` · cost ${spareQtyLabel(line.unitCostKes)}` : ""}
              </p>
            ))}
          </article>
        ))}
      </section>
    </>
  );
}
