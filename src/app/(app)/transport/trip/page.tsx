import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { TripForm } from "@/components/trip-form";
import { can, canEditTripRates } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { tripFormData } from "@/server/transport-store";
import { readOwnFleetSettings } from "@/server/own-fleet-loads";

export default async function RecordTripPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; warn?: string; container?: string; bl?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const [data, ownFleet] = await Promise.all([tripFormData(), readOwnFleetSettings()]);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.warn ? <p className="warn">{query.warn}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Transport</p><h1>Record trip</h1><p>The container must already be on a file. BL, size and consignee fill in and stay locked.</p></div></div>
      <TransportTabs active="trip" />
      {can(user, "TRANSPORT", "edit") ? <TripForm trucks={data.trucks} containers={data.containers} looseBls={data.looseBls} rates={data.rates} canAddRate={canEditTripRates(user)} mileageLocks={data.mileageLocks} allowedTruckOwners={ownFleet.allowedTruckOwners} initialContainer={query.container || ""} initialBl={query.bl || ""} /> : <p>This login can view transport. A transport clerk records the trip.</p>}
    </>
  );
}
