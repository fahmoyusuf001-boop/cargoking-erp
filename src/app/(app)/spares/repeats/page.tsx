import { redirect } from "next/navigation";
import { canSeeSparesSummary } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareFrequentRepeats } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { DocLink, SheetLink } from "@/components/file-link";

export default async function SpareRepeatsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSparesSummary(user)) redirect("/spares");
  const query = await searchParams;
  const report = await spareFrequentRepeats(user, { from: query.from, to: query.to });
  const exportQuery = `from=${report.from}&to=${report.to}`;
  return (
    <>
      <SparesNav user={user} title="Frequent repeats" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p className="muted">Trucks and parts issued more than once in the selected dates. Sorted by count, then shortest interval. Default range is the {report.warningDays}-day warning window.</p>
      <form className="form-grid" action="/spares/repeats" method="get">
        <label className="field">From<input type="date" name="from" defaultValue={report.from} /></label>
        <label className="field">To<input type="date" name="to" defaultValue={report.to} /></label>
        <button className="btn" type="submit">Show repeats</button>
      </form>
      <div className="spares-export">
        <SheetLink className="btn secondary" href={`/api/spares/repeats?format=xlsx&${exportQuery}`}>Export Excel</SheetLink>
        <DocLink className="btn secondary" href={`/api/spares/repeats?format=pdf&${exportQuery}`} name="AYG AUTO SPARES Frequent repeats.pdf">Export PDF</DocLink>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Truck</th><th>Part</th><th>Count</th><th>Shortest interval</th><th>Last date</th><th>Invoice</th><th>Job card</th></tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={`${row.plate}-${row.code}`}>
                <td>{row.plate}</td>
                <td>{row.code} · {row.name}</td>
                <td>{row.count}</td>
                <td>{row.shortestDays} days</td>
                <td>{row.lastDate}</td>
                <td>{row.invoiceNo}</td>
                <td>{row.jobCardNo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.rows.length === 0 ? <p>No truck and part was repeated in this period.</p> : null}
    </>
  );
}
