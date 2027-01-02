import { redirect } from "next/navigation";
import { canUseTyresTab } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listTyreRegister, tyreDeskLookups } from "@/server/tyre-desk";
import { tyreStatusLabel } from "@/lib/tyre-desk";
import { openServicePendingTruckIds } from "@/server/spares-jobs";
import { SubmitButton } from "@/components/submit-button";

export default async function TyresHomePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; serial?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUseTyresTab(user)) redirect("/");
  const query = await searchParams;
  const [units, lookups, servicePending] = await Promise.all([listTyreRegister(user), tyreDeskLookups(user), openServicePendingTruckIds().catch(() => new Set<string>())]);
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>Tyres</h1></div></div>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="spares-actions">
        <a className="btn spares-big" href="/tyres/fit">Fit a tyre</a>
        <a className="btn spares-big" href="/tyres/remove">Remove a tyre</a>
        <a className="btn spares-big" href="/tyres/check">Tyre check</a>
        <a className="btn secondary spares-big" href="/tyres/reports">Reports</a>
      </div>
      <form className="section spares-form" method="get" action="/tyres/serial">
        <label className="field">Search serial
          <input name="serial" defaultValue={query.serial || ""} placeholder="Serial on the tyre" autoCapitalize="characters" />
        </label>
        <button className="btn secondary spares-big" type="submit">Search</button>
      </form>
      <section className="section">
        <h2>Trucks</h2>
        {lookups.trucks.map((truck) => (
          <p key={truck.id}><a href={`/tyres/${truck.id}`}>{truck.registration}</a> · {truck.ownerName || "—"}{servicePending.has(truck.id) ? <> · <span className="spare-service-pending">Service pending</span></> : null}</p>
        ))}
      </section>
      <section className="section">
        <h2>Register</h2>
        {units.length === 0 ? <p className="muted">No tyres in the register yet. Receive TYR parts with a serial, or add one here.</p> : null}
        {units.map((unit) => (
          <p key={unit.id}><a href={`/tyres/serial?serial=${encodeURIComponent(unit.serial)}`}>{unit.serial}</a> · {unit.brand} · {unit.size} · {unit.kind} · {tyreStatusLabel(unit.status)}</p>
        ))}
      </section>
      <form className="section spares-form" action="/api/tyres" method="post">
        <input type="hidden" name="action" value="register" />
        <input type="hidden" name="back" value="/tyres" />
        <h2>Add a tyre already in store</h2>
        <label className="field">Serial<input name="serial" required autoCapitalize="characters" /></label>
        <label className="field">Brand<input name="brand" required /></label>
        <label className="field">Size<input name="size" required /></label>
        <label className="field">NEW or RE-TREAD
          <select name="kind" defaultValue="NEW"><option>NEW</option><option>RE-TREAD</option></select>
        </label>
        <label className="field">Supplier<input name="supplier" /></label>
        <label className="field">Cost KES<input name="costKes" inputMode="numeric" /></label>
        <SubmitButton className="btn spares-big">Save tyre</SubmitButton>
      </form>
    </>
  );
}
