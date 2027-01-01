import { redirect } from "next/navigation";
import { canUseTyresTab } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { tyreDeskLookups } from "@/server/tyre-desk";
import { TYRE_REMOVE_REASONS } from "@/lib/tyre-desk";
import { SpareTruckSearch } from "@/components/spare-truck-search";
import { SpareDriverSearch } from "@/components/spare-driver-search";
import { TyrePositionPick } from "@/components/tyre-position-pick";
import { SubmitButton } from "@/components/submit-button";

export default async function TyreRemovePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUseTyresTab(user)) redirect("/");
  const query = await searchParams;
  const lookups = await tyreDeskLookups(user);
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>Remove a tyre</h1></div></div>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <p><a href="/tyres">Tyres home</a></p>
      <form className="section spares-form" action="/api/tyres" method="post" encType="multipart/form-data">
        <input type="hidden" name="action" value="remove" />
        <input type="hidden" name="back" value="/tyres/remove" />
        <SpareTruckSearch trucks={lookups.trucks} />
        <TyrePositionPick />
        <SpareDriverSearch drivers={lookups.drivers} />
        <label className="field">Reason
          <select name="reason" required defaultValue="">
            <option value="">Choose reason</option>
            {TYRE_REMOVE_REASONS.map((reason) => <option key={reason.key} value={reason.key}>{reason.label}</option>)}
          </select>
        </label>
        <label className="field">Odometer km<input name="odometerKm" inputMode="numeric" required /></label>
        <label className="field">Photo of the old tyre back in the store
          <input className="spare-job-camera" name="photo" type="file" accept="image/*" capture="environment" />
        </label>
        <p className="muted">Photo is required unless the tyre is Missing. Missing alerts admins immediately.</p>
        <SubmitButton className="btn spares-big">Remove tyre</SubmitButton>
      </form>
    </>
  );
}
