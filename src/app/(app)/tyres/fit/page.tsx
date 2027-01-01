import { redirect } from "next/navigation";
import { canUseTyresTab } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { tyreDeskLookups } from "@/server/tyre-desk";
import { SpareTruckSearch } from "@/components/spare-truck-search";
import { SpareDriverSearch } from "@/components/spare-driver-search";
import { TyreSerialPick } from "@/components/tyre-serial-pick";
import { TyrePositionPick } from "@/components/tyre-position-pick";
import { SubmitButton } from "@/components/submit-button";

export default async function TyreFitPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUseTyresTab(user)) redirect("/");
  const query = await searchParams;
  const lookups = await tyreDeskLookups(user);
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>Fit a tyre</h1></div></div>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <p><a href="/tyres">Tyres home</a></p>
      <form className="section spares-form" action="/api/tyres" method="post">
        <input type="hidden" name="action" value="fit" />
        <input type="hidden" name="back" value="/tyres/fit" />
        <SpareTruckSearch trucks={lookups.trucks} />
        <TyrePositionPick />
        <TyreSerialPick serials={lookups.units.map((unit) => unit.serial)} />
        <SpareDriverSearch drivers={lookups.drivers} />
        <label className="field">Odometer km<input name="odometerKm" inputMode="numeric" required /></label>
        <SubmitButton className="btn spares-big">Fit tyre</SubmitButton>
      </form>
    </>
  );
}
