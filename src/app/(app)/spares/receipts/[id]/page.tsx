import { redirect } from "next/navigation";
import { canApproveSpares, canReceiveSpares, canRequestSpareDelete, canUseSparesAccounts } from "@/lib/permissions";
import { spareQtyLabel } from "@/lib/spares";
import { getCurrentUser } from "@/lib/session";
import { spareReceiptDetail } from "@/server/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareDeleteRequest } from "@/components/spare-delete-request";
import { SparePartLabel } from "@/components/spare-part-label";

export default async function SpareReceiptDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user) && !canApproveSpares(user) && !canUseSparesAccounts(user)) redirect("/spares");
  const { id } = await params;
  const query = await searchParams;
  const receipt = await spareReceiptDetail(user, id);
  const canDelete = canRequestSpareDelete(user);
  const waiting = canDelete ? await pendingSpareDeleteIds("RECEIPT", [receipt.id]) : new Set<string>();
  return (
    <>
      <SparesNav user={user} title="Receipt" />
      <SparesFlash ok={query.ok} error={query.error} />
      <section className="section">
        <h2>{receipt.invoiceNumber}</h2>
        <p>{receipt.supplier} · <a href={`/spares/orders/${receipt.orderId}`}>Purchase order</a></p>
        {receipt.lines.map((line) => (
          <p key={line.id}>
            <SparePartLabel name={line.name} code={line.code} />
            {` · ${spareQtyLabel(line.qty)}`}
            {"unitCostKes" in line && line.unitCostKes != null ? ` · cost ${spareQtyLabel(line.unitCostKes)}` : ""}
          </p>
        ))}
      </section>
      {canDelete ? (
        <section className="section">
          <SpareDeleteRequest entity="RECEIPT" entityId={receipt.id} back={`/spares/receipts/${receipt.id}`} waiting={waiting.has(receipt.id)} canRequest />
        </section>
      ) : null}
    </>
  );
}
