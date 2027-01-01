import { redirect } from "next/navigation";
import { canOpenSpareJobCard } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { jobCardLookups } from "@/server/spares-jobs";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareJobOpenForm } from "@/components/spare-job-open-form";

export default async function NewSpareJobPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; truck?: string; open?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canOpenSpareJobCard(user)) redirect("/spares/jobs");
  const query = await searchParams;
  const lookups = await jobCardLookups();
  const existing = lookups.openCards.find((card) => card.id === query.open) || null;
  return (
    <>
      <SparesNav user={user} title="Truck in" />
      <SparesFlash ok={query.ok} error={existing ? undefined : query.error} />
      {existing ? (
        <p className="flash bad">
          {existing.plate} already has an open job card.{" "}
          <a href={`/spares/jobs/${existing.id}`}>Open {existing.number}</a>
        </p>
      ) : null}
      <div className="spare-job-progress" aria-label="Step 1 of 7"><span style={{ width: "14%" }} /></div>
      <p className="spare-job-step">Step 1 of 7 · Truck in</p>
      <SpareJobOpenForm trucks={lookups.trucks} drivers={lookups.drivers} people={lookups.people} openCards={lookups.openCards} initialTruckId={query.truck || ""} />
    </>
  );
}
