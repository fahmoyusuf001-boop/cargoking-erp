import Link from "next/link";
import { redirect } from "next/navigation";
import { canApproveSpares, canReceiveSpares, canRequestSpareDelete, canUseSparesAccounts } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listOverdueSpareInvoices, listSaleInvoices } from "@/server/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareDeleteRequest } from "@/components/spare-delete-request";

export default async function SparesSalesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user) && !canApproveSpares(user) && !canUseSparesAccounts(user)) redirect("/spares");
  const query = await searchParams;
  const sales = await listSaleInvoices(user);
  const overdue = canApproveSpares(user) || canUseSparesAccounts(user) ? await listOverdueSpareInvoices(user) : [];
  const canDelete = canRequestSpareDelete(user);
  const waitingSales = canDelete ? await pendingSpareDeleteIds("INVOICE", sales.filter((sale) => sale.invoiceStatus === "INVOICED").map((sale) => sale.id)) : new Set<string>();
  const waitingIssues = canDelete ? await pendingSpareDeleteIds("ISSUE", sales.filter((sale) => sale.invoiceStatus !== "INVOICED").map((sale) => sale.id)) : new Set<string>();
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
      {sales.map((sale) => (
        <article key={sale.id} className={`section ${sale.overdue ? "spares-overdue" : ""}`}>
          <h2>{sale.plate} · {sale.customer}</h2>
          <p>{sale.invoiceStatus === "AWAITING_PAYMENT" ? "Approved — choose payment and generate the invoice" : sale.invoiceStatus === "CREDIT_PENDING" ? "Credit waiting for manager approval" : `${sale.invoiceNo || "Invoice"} · ${sale.payMode}`} · KES {sale.totalKes.toLocaleString("en-KE")}</p>
          {sale.repeatNote ? <p className="spares-repeat-warn">{sale.repeatNote}</p> : null}
          {sale.invoiceStatus === "AWAITING_PAYMENT" && canReceiveSpares(user) ? <Link className="btn spares-big" href={`/spares/sales/${sale.id}`}>Choose payment</Link> : null}
          {sale.invoiceStatus === "INVOICED" ? <Link className="btn secondary" href={`/spares/sales/${sale.id}`}>Open invoice</Link> : null}
          {canDelete ? (
            <SpareDeleteRequest
              entity={sale.invoiceStatus === "INVOICED" ? "INVOICE" : "ISSUE"}
              entityId={sale.id}
              back="/spares/sales"
              waiting={sale.invoiceStatus === "INVOICED" ? waitingSales.has(sale.id) : waitingIssues.has(sale.id)}
              canRequest
            />
          ) : null}
        </article>
      ))}
    </>
  );
}
