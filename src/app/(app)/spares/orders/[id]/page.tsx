import { redirect } from "next/navigation";
import { canApproveSpares, canReceiveSpares, canRequestSpareDelete, canUseSparesAccounts } from "@/lib/permissions";
import { spareQtyLabel } from "@/lib/spares";
import { getCurrentUser } from "@/lib/session";
import { spareOrderDetail } from "@/server/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareDeleteRequest } from "@/components/spare-delete-request";
import { SparePartLabel } from "@/components/spare-part-label";

export default async function SpareOrderDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user) && !canApproveSpares(user) && !canUseSparesAccounts(user)) redirect("/spares");
  const { id } = await params;
  const query = await searchParams;
  const order = await spareOrderDetail(user, id);
  const canDelete = canRequestSpareDelete(user);
  const waiting = canDelete ? await pendingSpareDeleteIds("ORDER", [order.id]) : new Set<string>();
  return (
    <>
      <SparesNav user={user} title="Purchase order" />
      <SparesFlash ok={query.ok} error={query.error} />
      <section className="section">
        <h2>{order.supplier}</h2>
        <p>{order.status}{order.status === "PARTIAL" ? ` · Balance to come: ${spareQtyLabel(order.qtyBalance)}` : ""}</p>
        {order.lines.map((line) => (
          <p key={line.id}>
            <SparePartLabel name={line.name} code={line.code} />
            {` · ordered ${spareQtyLabel(line.qtyOrdered)} · received ${spareQtyLabel(line.qtyReceived)} · balance to come ${spareQtyLabel(line.qtyBalance)}`}
            {"unitCostKes" in line && line.unitCostKes != null ? ` · cost ${spareQtyLabel(line.unitCostKes)}` : ""}
          </p>
        ))}
        {order.receipts.map((receipt) => (
          <p key={receipt.id}><a href={`/spares/receipts/${receipt.id}`}>{receipt.invoiceNumber}</a></p>
        ))}
      </section>
      {canDelete ? (
        <section className="section">
          <SpareDeleteRequest entity="ORDER" entityId={order.id} back={`/spares/orders/${order.id}`} waiting={waiting.has(order.id)} canRequest />
        </section>
      ) : null}
    </>
  );
}
