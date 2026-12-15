import Link from "next/link";
import { redirect } from "next/navigation";
import { Tabs } from "@/components/tabs";
import { can } from "@/lib/permissions";
import { OWNER_COMPANIES } from "@/lib/transport";
import { getCurrentUser } from "@/lib/session";
import { SearchBanner } from "@/components/search-banner";
import { listTrucks, transportAlerts } from "@/server/transport-store";
import { searchInModule } from "@/server/module-search";

export default async function TransportPage({ searchParams }: { searchParams: Promise<{ type?: string; ok?: string; error?: string; find?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const notice = query.find ? await searchInModule(user, "transport", query.find) : null;
  const [trucks, alerts] = await Promise.all([listTrucks(query.type), transportAlerts()]);
  const openAlerts = alerts.filter((alert) => alert.status === "OPEN").length;
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <SearchBanner notice={notice} />
      <div className="page-head"><div><p className="label">Transport</p><h1>Register new truck</h1></div></div>
      <Tabs tabs={[
        { href: "/transport", label: "Register new truck", active: true },
        { href: "/transport/trip", label: "Record trip", active: false },
        { href: "/transport/month", label: "Monthly trips", active: false },
        { href: "/transport/alerts", label: "Alerts", count: openAlerts, active: false },
      ]} />
      <form method="get" className="row">
        <label>Type
          <select name="type" defaultValue={query.type || "ALL"}>
            <option value="ALL">All</option>
            <option>Flatbed</option>
            <option>Skeleton</option>
          </select>
        </label>
        <button className="btn secondary" type="submit">Filter</button>
      </form>
      <section className="section">
        <table>
          <thead><tr><th>Plate</th><th>Trailer</th><th>Type</th><th>Owner</th><th>Phone</th><th>Driver</th></tr></thead>
          <tbody>
            {trucks.map((truck) => (
              <tr key={truck.id}>
                <td>{truck.registration}</td>
                <td>{truck.trailerPlate || "—"}</td>
                <td>{truck.truckType}</td>
                <td>{truck.transporterName || truck.ownerCompany || "—"}</td>
                <td>{truck.ownerPhone || "—"}</td>
                <td>{truck.driver?.name || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {can(user, "TRANSPORT", "edit") ? (
        <section className="section">
          <h2>New truck</h2>
          <form className="form-grid" action="/api/transport/truck" method="post">
            <label className="field">Plate<input name="plate" required /></label>
            <label className="field">Trailer plate<input name="trailerPlate" /></label>
            <label className="field">Make / model<input name="makeModel" /></label>
            <label className="field">Year<input name="year" inputMode="numeric" /></label>
            <label className="field">Chassis number<input name="chassisNumber" /></label>
            <label className="field">Type
              <select name="truckType"><option>Flatbed</option><option>Skeleton</option></select>
            </label>
            <label className="field">Owner company
              <select name="ownerCompany">{OWNER_COMPANIES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
            </label>
            <label className="field">Specify company<input name="ownerOther" /></label>
            <label className="field">Owner name<input name="ownerName" /></label>
            <label className="field">ID or company reg no.<input name="ownerIdNo" /></label>
            <label className="field">KRA PIN<input name="kraPin" /></label>
            <label className="field">Owner phone<input name="ownerPhone" required /></label>
            <label className="field">Driver name<input name="driverName" /></label>
            <label className="field">Driver ID<input name="driverIdNo" /></label>
            <label className="field">Licence no.<input name="driverLicence" /></label>
            <label className="field">Driver phone<input name="driverPhone" /></label>
            <button className="btn" type="submit">Register truck</button>
          </form>
        </section>
      ) : null}
      <p className="muted"><Link href="/fleet">Older fleet list</Link></p>
    </>
  );
}
