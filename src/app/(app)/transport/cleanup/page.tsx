import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { TruckCleanupRow } from "@/components/truck-cleanup-row";
import { isSuperAdmin } from "@/lib/account-guards";
import { can, isAdmin } from "@/lib/permissions";
import { truckOwnerName } from "@/lib/transport";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { listTruckCleanup } from "@/server/truck-cleanup";
import { ensureFuelCompanies } from "@/server/fuel-store";

export default async function TruckCleanupPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  if (!isAdmin(user) && !isSuperAdmin(user)) redirect("/transport");
  const query = await searchParams;
  await ensureFuelCompanies();
  const [items, companies, trucks] = await Promise.all([
    listTruckCleanup(),
    prisma.fuelCompany.findMany({ orderBy: { name: "asc" } }),
    prisma.truck.findMany({ orderBy: { registration: "asc" } }),
  ]);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Transport</p>
          <h1>Needs Cleanup ({items.length})</h1>
          <p>Admin review for trucks with a single-word owner or company, duplicate plates, or the same plate under two owners. Edit the names, or delete a truck that is not linked to trips, fuel, or field loading.</p>
        </div>
      </div>
      <TransportTabs active="cleanup" />
      <section className="section">
        <table>
          <thead>
            <tr>
              <th>Registration</th>
              <th>Truck Owner</th>
              <th>Truck Company</th>
              <th>Why it is flagged</th>
              <th>Admin actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <TruckCleanupRow
                key={item.key}
                item={item}
                companies={companies}
                trucks={trucks.map((truck) => ({ id: truck.id, registration: truck.registration, owner: truckOwnerName(truck) }))}
              />
            ))}
          </tbody>
        </table>
        {items.length === 0 ? <p className="muted">No trucks need cleanup.</p> : null}
      </section>
    </>
  );
}
