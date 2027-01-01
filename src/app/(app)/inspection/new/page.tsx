import { redirect } from "next/navigation";
import { canSeeTruckInspection } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { inspectionLookups } from "@/server/truck-inspection";
import { TruckInspectionForm } from "@/components/truck-inspection-form";

export default async function NewInspectionPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeTruckInspection(user)) redirect("/");
  const query = await searchParams;
  const lookups = await inspectionLookups();
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>New inspection</h1></div></div>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <TruckInspectionForm trucks={lookups.trucks} drivers={lookups.drivers} tyresByTruck={lookups.tyresByTruck} />
    </>
  );
}
