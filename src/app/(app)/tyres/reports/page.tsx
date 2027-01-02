import { redirect } from "next/navigation";
import { canUseTyresTab } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { tyreReports } from "@/server/tyre-desk";

export default async function TyreReportsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUseTyresTab(user)) redirect("/");
  const report = await tyreReports(user);
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>Tyre reports</h1></div></div>
      <p><a href="/tyres">Tyres home</a> · <a href="/api/tyres/reports">Excel export</a></p>
      <section className="section">
        <h2>Km and cost per km</h2>
        {report.perTyre.map((row) => <p key={row.serial}>{row.serial} · {row.km} km · {row.costPerKm == null ? "—" : `KES ${row.costPerKm} per km`}</p>)}
      </section>
      <section className="section">
        <h2>Tyres per truck this month</h2>
        {report.perTruck.map((row) => <p key={row.label}>{row.label} · {row.count}</p>)}
      </section>
      <section className="section">
        <h2>Tyres per driver this month</h2>
        {report.perDriver.map((row) => <p key={row.label}>{row.label} · {row.count}</p>)}
      </section>
      <section className="section">
        <h2>Suspected swaps and missing</h2>
        {report.suspected.length === 0 ? <p className="muted">None.</p> : null}
        {report.suspected.map((row) => <p key={row.label}>{row.label}</p>)}
      </section>
      <section className="section">
        <h2>Re-tread history</h2>
        {report.retread.map((row) => <p key={row.serial}>{row.serial} · {row.brand} · {row.status}</p>)}
      </section>
    </>
  );
}
