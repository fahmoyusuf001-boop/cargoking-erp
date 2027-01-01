import { redirect } from "next/navigation";
import { canRequestSpareDelete } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listSpareDeleteTargets } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareDeleteRequest } from "@/components/spare-delete-request";

function RecordList({
  title,
  entity,
  rows,
}: {
  title: string;
  entity: string;
  rows: { id: string; label: string; waiting: boolean }[];
}) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {rows.length === 0 ? <p className="muted">None.</p> : null}
      {rows.map((row) => (
        <article key={row.id} className="field-card" style={{ marginBottom: 12 }}>
          <p><b>{row.label}</b></p>
          <SpareDeleteRequest entity={entity} entityId={row.id} back="/spares/records" waiting={row.waiting} canRequest />
        </article>
      ))}
    </section>
  );
}

export default async function SparesRecordsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canRequestSpareDelete(user)) redirect("/spares");
  const query = await searchParams;
  const board = await listSpareDeleteTargets(user);
  return (
    <>
      <SparesNav user={user} title="Spares records" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>A delete stays waiting until a Super Admin approves it. Nothing is removed from the books until then.</p>
      <RecordList title="Parts" entity="PART" rows={board.parts} />
      <RecordList title="Suppliers" entity="SUPPLIER" rows={board.suppliers} />
      <RecordList title="Customers" entity="CUSTOMER" rows={board.customers} />
      <RecordList title="Purchase orders" entity="ORDER" rows={board.orders} />
      <RecordList title="Receipts" entity="RECEIPT" rows={board.receipts} />
      <RecordList title="Sale and issue requests" entity="ISSUE" rows={board.issues} />
      <RecordList title="Invoices" entity="INVOICE" rows={board.invoices} />
      <RecordList title="Returns" entity="RETURN" rows={board.returns} />
      <RecordList title="Payments" entity="PAYMENT" rows={board.payments} />
      <RecordList title="Stock counts" entity="COUNT" rows={board.counts} />
      <RecordList title="Price proposals" entity="PRICE" rows={board.prices} />
    </>
  );
}
