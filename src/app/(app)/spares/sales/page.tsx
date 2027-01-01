import Link from "next/link";
import { redirect } from "next/navigation";
import { canApproveSpares, canReceiveSpares, canShareSparePendingInvoice, canUseSparesAccounts } from "@/lib/permissions";
import { sparePendingUnpaid } from "@/lib/spares";
import { DocLink } from "@/components/file-link";
import { getCurrentUser } from "@/lib/session";
import { listOverdueSpareInvoices, listSaleInvoices } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareEmpty } from "@/components/spare-empty";
import { SPARE_OUTSIDE_TRUCK, spareTruckOwnerLine } from "@/lib/spares";

export default async function SparesSalesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user) && !canApproveSpares(user) && !canUseSparesAccounts(user)) redirect("/spares");
  const query = await searchParams;
  const sales = await listSaleInvoices(user);
  const overdue = canApproveSpares(user) || canUseSparesAccounts(user) ? await listOverdueSpareInvoices(user) : [];
  return (
    <>
      <SparesNav user={user} title="Sale invoices" />
      <SparesFlash ok={query.ok} error={query.error} />
      {overdue.length ? (
        <section className="section">
          <h2>Overdue credit</h2>
          {overdue.map((row) => (
            <p key={row.id} className="spares-overdue">{row.invoiceNo} · {row.customer} · {row.plate} · due {row.dueDate?.toISOString().slice(0, 10)} · KES {row.balanceKes.toLocaleString("en-KE")}</p>
          ))}
        </section>
      ) : null}
      {sales.length === 0 ? (
        <SpareEmpty>
          No sales yet. Job card parts for Cargoking/Nexus trucks are Issues — see <a href="/spares/credit">Credit</a> or <a href="/spares/reports">Reports</a>.
        </SpareEmpty>
      ) : null}
      {sales.map((sale) => (
        <article key={sale.id} className={`section ${sale.overdue ? "spares-overdue" : ""}`}>
          <h2>{sale.plate} · {sale.customer}</h2>
          <p>{spareTruckOwnerLine(sale.plate, sale.ownerName)}</p>
          {sale.outsideTruck ? <p className="flash bad">{SPARE_OUTSIDE_TRUCK}</p> : null}
          <p>{sale.invoiceStatus === "AWAITING_PAYMENT" ? "Approved — choose payment and generate the invoice" : sale.invoiceStatus === "CREDIT_PENDING" ? (sale.outsideTruck ? "Credit waiting for Admin approval" : "Credit waiting for manager approval") : `${sale.invoiceNo || "Invoice"} · ${sale.payMode}`} · KES {sale.totalKes.toLocaleString("en-KE")}</p>
          {sale.repeatNote ? <p className="spares-repeat-warn">{sale.repeatNote}</p> : null}
          {sale.invoiceStatus === "AWAITING_PAYMENT" && canReceiveSpares(user) ? <Link className="btn spares-big" href={`/spares/sales/${sale.id}`}>Choose payment</Link> : null}
          {sale.invoiceStatus !== "AWAITING_PAYMENT" || !canReceiveSpares(user) ? <Link className="btn secondary" href={`/spares/sales/${sale.id}`}>Open invoice</Link> : null}
          {canShareSparePendingInvoice(user) && sparePendingUnpaid({ kind: "SALE", status: "APPROVED", payMode: sale.payMode, invoiceStatus: sale.invoiceStatus, paidKes: sale.paidKes, totalKes: sale.totalKes }) ? (
            <DocLink className="btn" href={`/api/spares/pending?id=${sale.id}`} name={`PENDING UNPAID ${sale.plate}.pdf`}>Share PDF</DocLink>
          ) : null}
        </article>
      ))}
    </>
  );
}
