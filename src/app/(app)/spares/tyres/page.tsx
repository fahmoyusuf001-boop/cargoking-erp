import { redirect } from "next/navigation";
import { canSeeSpares, canSeeTruckInspection, canUseSparesAccounts } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listTyreTrucks, searchTyreSerial } from "@/server/tyres";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { TyreTruckPick } from "@/components/tyre-serial-search";
import { SpareEmpty } from "@/components/spare-empty";

export default async function SparesTyresPage({ searchParams }: { searchParams: Promise<{ serial?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user) && !canSeeTruckInspection(user)) redirect("/");
  const query = await searchParams;
  const trucks = await listTyreTrucks(user);
  const hits = query.serial ? await searchTyreSerial(user, query.serial) : [];
  return (
    <>
      {canSeeSpares(user) || canUseSparesAccounts(user) ? <SparesNav user={user} title="Tyres" /> : <div className="page-head"><div><p className="label">Fleet</p><h1>Tyres</h1></div></div>}
      <SparesFlash ok={query.ok} error={query.error} />
      {trucks.length === 0 ? <SpareEmpty>No trucks to show yet. Tyre serials appear here after a tyre is fitted on a job card or Issue.</SpareEmpty> : <TyreTruckPick trucks={trucks} />}
      <form className="section spares-form" method="get">
        <label className="field">Search by serial
          <input name="serial" defaultValue={query.serial || ""} placeholder="Serial moulded on the tyre" />
        </label>
        <button className="btn secondary spares-big" type="submit">Search serial</button>
      </form>
      {query.serial && hits.length === 0 ? <SpareEmpty>No tyre with that serial. Check the number moulded on the tyre and search again.</SpareEmpty> : null}
      {hits.map((row) => (
        <a key={row.id} className="spare-job-list-card" href={row.truckId ? `/spares/tyres/${row.truckId}` : "/spares/tyres"}>
          <b>{row.serial}</b>
          <span>{row.plate} · {row.positionLabel} · {row.condition}</span>
          <span>{row.removedAt ? "Removed" : "Fitted now"}</span>
        </a>
      ))}
    </>
  );
}
