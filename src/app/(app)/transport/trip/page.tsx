import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { TripForm } from "@/components/trip-form";
import { can, canEditTripRates } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { tripFormData, transportAlerts } from "@/server/transport-store";

export default async function RecordTripPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const [data, alerts] = await Promise.all([tripFormData(), transportAlerts()]);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Transport</p><h1>Record trip</h1><p>The container must already be on a file. BL, size and consignee fill in and stay locked.</p></div></div>
      <TransportTabs active="trip" alerts={alerts.filter((alert) => alert.status === "OPEN").length} />
      {can(user, "TRANSPORT", "edit") ? <TripForm trucks={data.trucks} containers={data.containers} charges={data.charges} rates={data.rates} canAddRate={canEditTripRates(user)} /> : <p>This login can view transport. A transport clerk records the trip.</p>}
    </>
  );
}
