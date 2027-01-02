import Link from "next/link";
import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";
import { isSuperAdmin } from "@/lib/account-guards";
import { can, isAdmin } from "@/lib/permissions";
import { groupTruckOwners, ownerKey, truckMatchesQuery } from "@/lib/transport";
import { truckFuelDetails } from "@/lib/fuel-records";
import { getCurrentUser } from "@/lib/session";
import { SearchBanner } from "@/components/search-banner";
import { OpenTruckTrips } from "@/components/open-truck-trips";
import { TruckCompanyAddForm, TruckRegisterForm, TruckRegistryEdit } from "@/components/truck-owner-fields";
import { listTrucks } from "@/server/transport-store";
import { ensureFuelCompanies } from "@/server/fuel-store";
import { companyVisibleInDropdown } from "@/lib/truck-owner-lock";
import { uniqueCompanyChoices } from "@/lib/owner-name";
import { prisma } from "@/lib/prisma";
import { existingOwnerCompanyNames } from "@/server/similar-owner-name";
import { openTripsForPlate } from "@/server/truck-performance-store";
import { searchInModule } from "@/server/module-search";

export default async function TransportPage({ searchParams }: { searchParams: Promise<{ type?: string; ok?: string; error?: string; find?: string; q?: string; owner?: string; plate?: string; ownerName?: string; phone?: string; company?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  await ensureFuelCompanies();
  const [notice, trucks, companies] = await Promise.all([
    query.find ? searchInModule(user, "transport", query.find) : Promise.resolve(null),
    listTrucks(query.type),
    prisma.fuelCompany.findMany({ orderBy: { name: "asc" } }),
  ]);
  const admin = isAdmin(user) || isSuperAdmin(user);
  const dropdownCompanies = uniqueCompanyChoices(companies.filter((row) => companyVisibleInDropdown(row.name, trucks.flatMap((truck) => [truck.ownerName || "", truck.truckCompany || "", truck.transporterName || "", truck.ownerOther || ""]))));
  const existingNames = await existingOwnerCompanyNames();
  const q = (query.q || "").trim();
  const plateSearch = (query.q || query.find || "").trim();
  const openMatches = plateSearch ? await openTripsForPlate(plateSearch) : [];
  const matched = q ? trucks.filter((truck) => truckMatchesQuery(truck, q)) : trucks;
  const groups = groupTruckOwners(matched);
  const asked = query.owner ? ownerKey(query.owner) : "";
  const selected = asked ? groups.find((group) => group.key === asked) || { key: asked, label: query.owner!.trim(), trucks: [], flatbed: 0, skeleton: 0 } : null;
  const listHref = (owner?: string) => {
    const params = new URLSearchParams();
    if (query.type && query.type !== "ALL") params.set("type", query.type);
    if (q) params.set("q", q);
    if (owner) params.set("owner", owner);
    const text = params.toString();
    return text ? `/transport?${text}` : "/transport";
  };
  return (
    <>
      <SpecialCargoBanner />
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <SearchBanner notice={notice} />
      <OpenTruckTrips trips={openMatches} canClose={can(user, "TRANSPORT", "edit")} back={plateSearch ? `/transport?${query.find ? "find" : "q"}=${encodeURIComponent(plateSearch)}` : "/transport"} />
      {/\d/.test(plateSearch) && !openMatches.length ? <p className="muted">No open trip for that truck.</p> : null}
      <div className="page-head"><div><p className="label">Transport</p><h1>Register new truck</h1></div></div>
      <TransportTabs active="register" />
      <form method="get" className="row">
        {selected ? <input type="hidden" name="owner" value={selected.key} /> : null}
        <label className="field">Search plate or owner<input name="q" defaultValue={q} /></label>
        <label>Type
          <select name="type" defaultValue={query.type || "ALL"}>
            <option value="ALL">All</option>
            <option>Flatbed</option>
            <option>Skeleton</option>
          </select>
        </label>
        <button className="btn secondary" type="submit">Filter</button>
      </form>
      {selected ? (
        <section className="section">
          <div className="page-head">
            <h2>{selected.label}</h2>
            <Link className="btn secondary" href={listHref()}>All owners</Link>
          </div>
          <p className="muted">{selected.trucks.length} truck{selected.trucks.length === 1 ? "" : "s"} · {selected.flatbed} flatbed · {selected.skeleton} skeleton</p>
          <table>
            <thead><tr><th>Plate</th><th>Trailer</th><th>Type</th><th>Phone</th><th>Driver</th></tr></thead>
            <tbody>
              {selected.trucks.map((truck) => (
                <tr key={truck.id}>
                  <td>{truck.registration}</td>
                  <td>{truck.trailerPlate || "—"}</td>
                  <td>{truck.truckType}</td>
                  <td>{truck.ownerPhone || "—"}</td>
                  <td>{truck.driver?.name || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {selected.trucks.length === 0 ? <p className="muted">No trucks for this owner.</p> : null}
        </section>
      ) : (
        <section className="section">
          <table>
            <thead><tr><th>Owner</th><th>Trucks</th><th>Flatbed</th><th>Skeleton</th></tr></thead>
            <tbody>
              {groups.map((group) => (
                <tr key={group.key}>
                  <td><Link href={listHref(group.key)}>{group.label}</Link></td>
                  <td>{group.trucks.length}</td>
                  <td>{group.flatbed}</td>
                  <td>{group.skeleton}</td>
                </tr>
              ))}
              {groups.length ? (
                <tr>
                  <td>Total</td>
                  <td>{groups.reduce((sum, group) => sum + group.trucks.length, 0)}</td>
                  <td>{groups.reduce((sum, group) => sum + group.flatbed, 0)}</td>
                  <td>{groups.reduce((sum, group) => sum + group.skeleton, 0)}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
          {groups.length === 0 ? <p className="muted">No trucks match.</p> : null}
        </section>
      )}
      <section className="section">
        <h2>Trucks</h2>
        <table>
          <thead><tr><th>Truck Number</th><th>Truck Owner</th><th>Truck Company</th><th>Status</th>{admin ? <th></th> : null}</tr></thead>
          <tbody>
            {trucks.map((truck) => {
              const ready = truckFuelDetails(truck);
              const inactive = truck.status === "INACTIVE" || truck.status === "RETIRED";
              return (
                <tr key={truck.id}>
                  <td>{truck.registration}</td>
                  <td>{ready?.owner || truck.ownerName || "—"}</td>
                  <td>{ready?.company || truck.truckCompany || "—"}</td>
                  <td>{inactive ? "Inactive" : ready ? "Active" : "Complete owner and company before fuel"}</td>
                  {admin ? (
                    <td>
                      <TruckRegistryEdit
                        truckId={truck.id}
                        registration={truck.registration}
                        ownerDefault={truck.ownerName || ""}
                        companyDefault={truck.truckCompany || ""}
                        companies={dropdownCompanies}
                        existingNames={existingNames}
                        canConfirmSimilar
                      />
                      <form action="/api/transport/truck" method="post">
                        <input type="hidden" name="id" value={truck.id} />
                        <input type="hidden" name="action" value={inactive ? "activate" : "deactivate"} />
                        <button className="btn secondary tiny" type="submit">{inactive ? "Activate" : "Deactivate"}</button>
                      </form>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
        {trucks.length === 0 ? <p className="muted">No trucks registered yet.</p> : null}
      </section>
      {admin ? (
        <TruckCompanyAddForm existingNames={existingNames} canConfirmSimilar />
      ) : null}
      {can(user, "TRANSPORT", "edit") ? (
        <section className="section">
          <h2>New truck</h2>
          <TruckRegisterForm
            companies={dropdownCompanies}
            existingNames={existingNames}
            canConfirmSimilar={admin}
            plateDefault={query.plate || ""}
            ownerDefault={query.ownerName || ""}
            phoneDefault={query.phone || ""}
            companyDefault={query.company || ""}
          />
        </section>
      ) : null}
      <p className="muted"><Link href="/fleet">Older fleet list</Link></p>
    </>
  );
}
