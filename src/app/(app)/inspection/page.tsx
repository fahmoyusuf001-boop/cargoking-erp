import { redirect } from "next/navigation";
import { isSuperAdmin } from "@/lib/account-guards";
import { canSeeTruckInspection, isAdmin } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { inspectionLookups, listTruckInspections } from "@/server/truck-inspection";

export default async function InspectionListPage({ searchParams }: { searchParams: Promise<{ truck?: string; day?: string; damage?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeTruckInspection(user)) redirect("/");
  const query = await searchParams;
  const lookups = await inspectionLookups();
  const rows = await listTruckInspections(user, { truckId: query.truck || "", day: query.day || "", damage: query.damage === "1" });
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>Inspection</h1><p>Phone checklist for every truck. Saved inspections stay locked.</p></div></div>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <a className="btn spares-big" href="/inspection/new">New inspection</a>
      {isAdmin(user) || isSuperAdmin(user) ? <p className="spare-job-links"><a href="/inspection/alerts">Damage alerts</a></p> : null}
      <form className="section spares-form" method="get">
        <label className="field">Truck
          <select name="truck" defaultValue={query.truck || ""}>
            <option value="">All trucks</option>
            {lookups.trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration}</option>)}
          </select>
        </label>
        <label className="field">Date
          <input name="day" type="date" defaultValue={query.day || ""} />
        </label>
        <label className="spare-pending-check"><input type="checkbox" name="damage" value="1" defaultChecked={query.damage === "1"} /> Has damage</label>
        <button className="btn secondary spares-big" type="submit">Filter</button>
      </form>
      {rows.length === 0 ? <p className="muted">No inspections in this list.</p> : null}
      {rows.map((row) => (
        <a key={row.id} className="spare-job-list-card" href={`/inspection/${row.id}`}>
          <b>{row.plate}</b>
          <span>{row.hasDamage ? "Has damage" : "No damage"} · {row.odometerKm.toLocaleString("en-KE")} km</span>
          <span>Driver {row.driverName} · {row.inspectedByName}</span>
          <span>{formatNairobiDateTime(row.inspectedAt)}</span>
        </a>
      ))}
    </>
  );
}
