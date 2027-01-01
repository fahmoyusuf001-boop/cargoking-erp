import { redirect } from "next/navigation";
import { canUseTyresTab } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { tyreDeskLookups, tyreTruckPage } from "@/server/tyre-desk";
import { tyrePositionLabel } from "@/lib/tyres";
import { SpareTruckSearch } from "@/components/spare-truck-search";
import { SpareDriverSearch } from "@/components/spare-driver-search";
import { SubmitButton } from "@/components/submit-button";

export default async function TyreCheckPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; truck?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUseTyresTab(user)) redirect("/");
  const query = await searchParams;
  const lookups = await tyreDeskLookups(user);
  const page = query.truck ? await tyreTruckPage(user, query.truck) : null;
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>Tyre check</h1></div></div>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <p><a href="/tyres">Tyres home</a></p>
      <form className="section spares-form" method="get">
        <SpareTruckSearch trucks={lookups.trucks} name="truck" />
        <button className="btn secondary spares-big" type="submit">Show positions</button>
      </form>
      {page ? (
        <form className="section spares-form" action="/api/tyres" method="post" encType="multipart/form-data">
          <input type="hidden" name="action" value="check" />
          <input type="hidden" name="back" value={`/tyres/check?truck=${page.truck.id}`} />
          <input type="hidden" name="truckId" value={page.truck.id} />
          <SpareDriverSearch drivers={lookups.drivers} />
          <label className="field">Odometer km<input name="odometerKm" inputMode="numeric" required /></label>
          {page.current.length === 0 ? <p className="muted">No tyres recorded on this truck.</p> : null}
          {page.current.map((row) => (
            <fieldset key={row.id} className="inspection-item">
              <legend>{tyrePositionLabel(row.position)}</legend>
              <p>Expected serial {row.serial} · {row.condition}</p>
              <label className="spare-pending-check"><input type="checkbox" name={`match_${row.position}`} value="1" /> Serial matches</label>
              <label className="field">Serial found<input name={`serial_${row.position}`} autoCapitalize="characters" /></label>
              <label className="field">NEW or RE-TREAD found
                <select name={`kind_${row.position}`} defaultValue={row.condition}><option>NEW</option><option>RE-TREAD</option></select>
              </label>
              <label className="field">Tread mm<input name={`tread_${row.position}`} inputMode="numeric" required /></label>
              <label className="field">Pressure<input name={`pressure_${row.position}`} inputMode="numeric" required /></label>
              <label className="field">Photo if the serial or condition does not match
                <input className="spare-job-camera" name={`photo_${row.position}`} type="file" accept="image/*" capture="environment" />
              </label>
            </fieldset>
          ))}
          <SubmitButton className="btn spares-big">Save tyre check</SubmitButton>
        </form>
      ) : null}
    </>
  );
}
