import { redirect } from "next/navigation";
import { canSeeSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareLookups, sparesReports } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { DocLink } from "@/components/file-link";

export default async function SparesReportsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user)) redirect("/");
  const query = await searchParams;
  const report = await sparesReports(user);
  const lookups = await spareLookups();
  return (
    <>
      <SparesNav user={user} title="Top-spending trucks" />
      <SparesFlash ok={query.ok} error={query.error} />
      {report.seeStockValue ? <p>Stock value KES {report.stockValueKes?.toLocaleString("en-KE")}</p> : null}
      <section className="section">
        <h2>Spend by fits</h2>
        <p>Prime mover KES {report.spendByFits.primeMoverKes.toLocaleString("en-KE")}</p>
        <p>Trailer KES {report.spendByFits.trailerKes.toLocaleString("en-KE")}</p>
        <p>Both KES {report.spendByFits.bothKes.toLocaleString("en-KE")}</p>
      </section>
      <section className="section">
        <h2>Top-spending trucks</h2>
        {report.topTrucks.map((row) => (
          <p key={row.plate}>{row.plate} · spend KES {row.spendKes.toLocaleString("en-KE")}{"costKes" in row ? ` · parts cost ${row.costKes}` : ""}</p>
        ))}
      </section>
      <section className="section">
        <h2>Top-moving parts</h2>
        {report.topParts.map((row) => <p key={row.code}>{row.code} · {row.name} · {row.qty}</p>)}
      </section>
      <section className="section">
        <h2>Low stock</h2>
        {report.lowStock.map((row) => <p key={row.code}>{row.code} · {row.name} · {row.qty} left · reorder {row.reorderLevel}</p>)}
        {report.lowStock.length === 0 ? <p className="muted">No low-stock parts.</p> : null}
      </section>
      <section className="section">
        <h2>Not yet stocked: {report.notYetStocked}</h2>
      </section>
      {report.seeProfit ? (
        <section className="section">
          <h2>Profit per part this month</h2>
          {report.profit.map((row) => <p key={row.code}>{row.code} · {row.name} · KES {row.profitKes.toLocaleString("en-KE")}</p>)}
        </section>
      ) : null}
      <section className="section">
        <h2>Customer statements</h2>
        {lookups.customers.map((customer) => (
          <p key={customer.id}>{customer.name} · <DocLink href={`/api/spares/statement?customerId=${customer.id}`} name={`${customer.name} statement.pdf`}>Statement PDF</DocLink> · <DocLink href={`/api/spares/statement?customerId=${customer.id}`} name={`${customer.name} statement.pdf`}>Share PDF</DocLink></p>
        ))}
      </section>
    </>
  );
}
