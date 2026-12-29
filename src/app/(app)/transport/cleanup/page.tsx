import Link from "next/link";
import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { OwnerCleanupRow } from "@/components/owner-cleanup-row";
import { TruckCleanupRow } from "@/components/truck-cleanup-row";
import { isSuperAdmin } from "@/lib/account-guards";
import { can, isAdmin } from "@/lib/permissions";
import { truckOwnerName } from "@/lib/transport";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { listOwnerCompanyCleanup, listTruckCleanup } from "@/server/truck-cleanup";
import { ensureFuelCompanies } from "@/server/fuel-store";

export default async function TruckCleanupPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; view?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  if (!isAdmin(user) && !isSuperAdmin(user)) redirect("/transport");
  const query = await searchParams;
  const truckView = query.view === "trucks";
  await ensureFuelCompanies();
  const [items, grouped, companies, trucks] = await Promise.all([
    listTruckCleanup(),
    listOwnerCompanyCleanup(),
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
          <p>Admin review for trucks with a single-word owner or company, duplicate plates, or the same plate under two owners. Rename an owner or company once to update every truck, or open the per-truck list for plates, delete, archive, and merge.</p>
        </div>
      </div>
      <TransportTabs active="cleanup" />
      <div className="row cleanup-switch">
        <Link className={truckView ? "btn secondary" : "btn"} href="/transport/cleanup">By owner/company ({grouped.groups.length})</Link>
        <Link className={truckView ? "btn" : "btn secondary"} href="/transport/cleanup?view=trucks">By truck ({items.length})</Link>
      </div>
      {truckView ? (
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
      ) : (
        <section className="section">
          <table>
            <thead>
              <tr>
                <th>Owner / company</th>
                <th>Trucks</th>
                <th>Rename once</th>
              </tr>
            </thead>
            <tbody>
              {grouped.groups.map((group) => (
                <OwnerCleanupRow
                  key={group.key}
                  group={group}
                  companies={grouped.companies}
                  existingNames={grouped.existingNames}
                />
              ))}
            </tbody>
          </table>
          {grouped.groups.length === 0 ? <p className="muted">No owner or company names need cleanup. Open By truck for duplicate plates and other truck issues.</p> : null}
        </section>
      )}
    </>
  );
}
