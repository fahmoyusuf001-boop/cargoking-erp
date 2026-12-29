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
import { listOwnerCompanyCleanup, listTruckCleanup, recentOwnerRenames } from "@/server/truck-cleanup";
import { ensureFuelCompanies } from "@/server/fuel-store";
import { companyVisibleInDropdown } from "@/lib/truck-owner-lock";

export default async function TruckCleanupPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; view?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  if (!isAdmin(user) && !isSuperAdmin(user)) redirect("/transport");
  const query = await searchParams;
  const truckView = query.view === "trucks";
  await ensureFuelCompanies();
  const [items, grouped, companies, trucks, renames, discounts] = await Promise.all([
    listTruckCleanup(),
    listOwnerCompanyCleanup(),
    prisma.fuelCompany.findMany({ orderBy: { name: "asc" } }),
    prisma.truck.findMany({ orderBy: { registration: "asc" } }),
    recentOwnerRenames(),
    prisma.fuelCompanyDiscount.findMany({ select: { companyName: true } }),
  ]);
  const usedNames = trucks.flatMap((truck) => [truck.ownerName || "", truck.truckCompany || "", truck.transporterName || "", truck.ownerOther || ""]);
  const dropdownCompanies = companies.filter((row) => companyVisibleInDropdown(row.name, usedNames));
  const discountCompanies = [...new Set(discounts.map((row) => row.companyName))];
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
                  companies={dropdownCompanies}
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
                  companies={dropdownCompanies}
                  existingNames={grouped.existingNames}
                  discountCompanies={discountCompanies}
                />
              ))}
            </tbody>
          </table>
          {grouped.groups.length === 0 ? <p className="muted">No owner or company names need cleanup. Open By truck for duplicate plates, owner mismatches, and other truck issues.</p> : null}
        </section>
      )}
      {renames.length ? (
        <section className="section">
          <h2>Recent renames</h2>
          {renames.map((row) => (
            <form key={row.id} className="row" action="/api/transport/truck-cleanup" method="post">
              <input type="hidden" name="action" value="undo-rename" />
              <input type="hidden" name="auditId" value={row.id} />
              <span>{row.summary}</span>
              <label className="tick"><input type="checkbox" name="confirmUndo" value="1" /> Confirm undo if later edits exist</label>
              <button className="btn secondary tiny" type="submit">Undo rename</button>
            </form>
          ))}
        </section>
      ) : null}
    </>
  );
}
