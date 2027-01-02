import Link from "next/link";
import { redirect } from "next/navigation";
import { canOpenSpareJobCard, canSeeSpares } from "@/lib/permissions";
import { SPARE_JOB_LIST_TABS, SPARE_JOB_STEPS, spareJobListTab } from "@/lib/spares-jobs";
import { getCurrentUser } from "@/lib/session";
import { listSpareJobCards } from "@/server/spares-jobs";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareEmpty } from "@/components/spare-empty";

export default async function SpareJobsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; tab?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user)) redirect("/");
  const query = await searchParams;
  const tab = spareJobListTab(query.tab);
  const cards = await listSpareJobCards(user, tab);
  return (
    <>
      <SparesNav user={user} title="Job cards" />
      <SparesFlash ok={query.ok} error={query.error} />
      {canOpenSpareJobCard(user) ? <a className="btn spares-big" href="/spares/jobs/new">Open job card</a> : null}
      <nav className="spare-job-tabs" aria-label="Job card lists">
        {SPARE_JOB_LIST_TABS.map((item) => (
          <a key={item.id} className={`btn ${tab === item.id ? "" : "secondary"}`} href={`/spares/jobs?tab=${item.id}`}>{item.label}</a>
        ))}
      </nav>
      <p className="spare-job-links"><a href="/spares/jobs/theft">Anti-theft report</a></p>
      {cards.length === 0 ? <SpareEmpty>No job cards in this list. Open a job card when a Cargoking or Nexus truck comes in.</SpareEmpty> : null}
      {cards.map((card) => (
        <a key={card.id} className={`spare-job-list-card ${card.overdue ? "spares-overdue" : ""}`} href={`/spares/jobs/${card.id}`}>
          <b>{card.plate}</b>
          {card.servicePending ? <span className="spare-service-pending">Service pending</span> : null}
          <span>{card.status === "CLOSED" ? "Closed" : SPARE_JOB_STEPS.find((row) => row.step === card.step)?.title}</span>
          <span>Opened by {card.openedByName}</span>
          <span>Open {card.openFor}{card.status === "CLOSED" ? ` · ${card.number}` : ""}{card.overdue ? " · Open more than 3 days" : ""}</span>
        </a>
      ))}
    </>
  );
}
