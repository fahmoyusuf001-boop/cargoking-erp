import Link from "next/link";
import { redirect } from "next/navigation";
import { DocLink, SheetLink } from "@/components/file-link";
import { Tabs } from "@/components/tabs";
import { nairobiToday } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { monthlyTrips, transportAlerts } from "@/server/transport-store";

function ksh(value: number) {
  return `KSh ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default async function MonthlyTripsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const month = query.month || nairobiToday().slice(0, 7);
  const [report, alerts] = await Promise.all([
    monthlyTrips(month, { client: query.client, truck: query.truck, owner: query.owner, destination: query.destination, bl: query.bl }),
    transportAlerts(),
  ]);
  const exportQuery = new URLSearchParams({ month, client: query.client || "", truck: query.truck || "", owner: query.owner || "", destination: query.destination || "", bl: query.bl || "" });
  return (
    <>
      <div className="page-head"><div><p className="label">Transport</p><h1>Monthly trips</h1><p>{report.from.split("-").reverse().join("/")}–{report.to.split("-").reverse().join("/")}</p></div></div>
      <Tabs tabs={[
        { href: "/transport", label: "Register new truck", active: false },
        { href: "/transport/trip", label: "Record trip", active: false },
        { href: "/transport/month", label: "Monthly trips", active: true },
        { href: "/transport/alerts", label: "Alerts", count: alerts.filter((alert) => alert.status === "OPEN").length, active: false },
      ]} />
      <form className="form-grid" method="get">
        <label className="field">Month<input type="month" name="month" defaultValue={month} /></label>
        <label className="field">Client<input name="client" defaultValue={query.client || ""} /></label>
        <label className="field">Truck<input name="truck" defaultValue={query.truck || ""} /></label>
        <label className="field">Owner<input name="owner" defaultValue={query.owner || ""} /></label>
        <label className="field">Destination<input name="destination" defaultValue={query.destination || ""} /></label>
        <label className="field">BL<input name="bl" defaultValue={query.bl || ""} /></label>
        <button className="btn" type="submit">Show</button>
      </form>
      <p>
        <SheetLink className="btn ghost" href={`/api/transport/export?${exportQuery}`}>Excel</SheetLink>
        {query.owner ? <> <DocLink className="btn secondary" href={`/api/transport/statement?month=${month}&owner=${encodeURIComponent(query.owner)}`}>Print PDF</DocLink></> : null}
      </p>
      {!query.owner ? (
        <table>
          <thead><tr><th>Transporter</th><th>Trips</th><th>Containers</th><th>Amount owed</th><th>PDF</th></tr></thead>
          <tbody>
            {report.groups.map((group) => (
              <tr key={group.owner}>
                <td><Link href={`/transport/month?month=${month}&owner=${encodeURIComponent(group.owner)}`}>{group.owner}</Link></td>
                <td>{group.trips}</td>
                <td>{group.containers}</td>
                <td>{ksh(group.owed)}</td>
                <td><DocLink className="btn secondary tiny" href={`/api/transport/statement?month=${month}&owner=${encodeURIComponent(group.owner)}`}>Print PDF</DocLink></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table>
          <thead><tr><th></th><th>Loaded</th><th>Container</th><th>BL</th><th>Client</th><th>Destination</th><th>Base</th><th>Extra</th><th>Fuel</th><th>Net owed</th><th>Due</th><th></th></tr></thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.id}>
                <td>{report.alertBl.has(row.blId) ? <span title={`${row.consignee}, BL ${row.blNumber} still has a container not loaded. check Alerts tab`}>⚠️</span> : null}</td>
                <td>{row.date}</td>
                <td>{row.container}</td>
                <td>{row.blNumber}</td>
                <td>{row.client}</td>
                <td>{row.destination}</td>
                <td>{ksh(row.base)}</td>
                <td>{ksh(row.extra)}</td>
                <td>{ksh(row.fuel)}{row.fuelPending ? " · waiting for a manager" : ""}</td>
                <td>{ksh(row.net)}</td>
                <td>{row.due}</td>
                <td>
                  {row.open && can(user, "TRANSPORT", "edit") ? (
                    <form action="/api/transport/close" method="post"><input type="hidden" name="tripId" value={row.id} /><input type="hidden" name="back" value={`/transport/month?month=${month}&owner=${encodeURIComponent(query.owner || "")}`} /><button className="btn secondary tiny" type="submit">Close trip</button></form>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!report.groups.length ? <p className="muted">No trips loaded in this month.</p> : null}
    </>
  );
}
