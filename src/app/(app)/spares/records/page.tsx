import { redirect } from "next/navigation";
import { isSuperAdmin } from "@/lib/account-guards";
import { canRequestSpareDelete } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listSpareDeleteTargets } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareRecordsBoard } from "@/components/spare-records-board";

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
      <SpareRecordsBoard board={{
        parts: board.parts,
        suppliers: board.suppliers,
        customers: board.customers,
        orders: board.orders,
        receipts: board.receipts,
        issues: board.issues,
        invoices: board.invoices,
        returns: board.returns,
        payments: board.payments,
        counts: board.counts,
        prices: board.prices,
      }} canEditOrders={isSuperAdmin(user)} />
    </>
  );
}
