import { redirect } from "next/navigation";
import { formatDisplayDate, nairobiToday } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export default async function FleetPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const today = nairobiToday();
  const [trucks, drivers, trips] = await Promise.all([
    prisma.truck.findMany({ orderBy: { registration: "asc" } }),
    prisma.driver.findMany({ orderBy: { name: "asc" } }),
    prisma.trip.findMany({ include: { bl: true, truck: true, driver: true }, take: 40 }),
  ]);
  return (
    <>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Fleet</p><h1>Trucks, drivers, trips</h1><p>Own trucks are flagged. A warning is raised when an own truck is used off a CFS load — confirm the rule with the owner.</p></div></div>
      <section className="section">
        <h2>Trucks</h2>
        <table>
          <thead><tr><th>Registration</th><th>Type</th><th>Fleet</th><th>Status</th><th>Insurance</th><th>Inspection</th></tr></thead>
          <tbody>
            {trucks.map((truck) => {
              const insurance = truck.insuranceExpiry?.toISOString().slice(0, 10);
              return (
                <tr key={truck.id}>
                  <td>{truck.registration}</td>
                  <td>{truck.truckType}</td>
                  <td>{truck.ownFleet ? "Own" : truck.transporterName || "Hired"}</td>
                  <td>{truck.status}</td>
                  <td>{insurance && insurance < today ? `Expired ${formatDisplayDate(insurance)}` : formatDisplayDate(insurance)}</td>
                  <td>{formatDisplayDate(truck.inspectionExpiry?.toISOString().slice(0, 10))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {can(user, "TRANSPORT", "edit") ? (
          <form className="form-grid" style={{ marginTop: 12 }} action="/api/forms" method="post">
            <input type="hidden" name="_action" value="add-truck" />
            <input type="hidden" name="_back" value="/fleet" />
            <label className="field">Registration<input name="registration" required /></label>
            <label className="field">Type<input name="truckType" defaultValue="Flatbed" /></label>
            <label className="field">Own fleet<select name="ownFleet"><option value="yes">Yes</option><option value="no">Hired</option></select></label>
            <button className="btn" type="submit">Add truck</button>
          </form>
        ) : null}
      </section>
      <section className="section">
        <h2>Drivers</h2>
        <ul>{drivers.map((driver) => <li key={driver.id}>{driver.name} · licence {formatDisplayDate(driver.licenceExpiry?.toISOString().slice(0, 10))}</li>)}</ul>
      </section>
      <section className="section">
        <h2>Recent legs</h2>
        <table>
          <thead><tr><th>BL</th><th>Destination</th><th>Truck</th><th>Status</th><th>Outside Nairobi</th></tr></thead>
          <tbody>
            {trips.map((trip) => (
              <tr key={trip.id}>
                <td><a href={`/bls/${trip.blId}`}>{trip.bl.blNumber}</a></td>
                <td>{trip.destinationName}</td>
                <td>{trip.truck?.registration || trip.outsideTransporter || "—"}</td>
                <td>{trip.status}</td>
                <td>{trip.outsideNairobi ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
