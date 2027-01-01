import Link from "next/link";
import { redirect } from "next/navigation";
import { canOpenSpareJobCard, canSeeSpares } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { SPARE_JOB_STEPS } from "@/lib/spares-jobs";
import { getCurrentUser } from "@/lib/session";
import { listSpareJobCards } from "@/server/spares-jobs";
import { SparesFlash, SparesNav } from "@/components/spares-nav";

export default async function SpareJobsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user)) redirect("/");
  const query = await searchParams;
  const cards = await listSpareJobCards(user);
  return (
    <>
      <SparesNav user={user} title="Job cards" />
      <SparesFlash ok={query.ok} error={query.error} />
      {canOpenSpareJobCard(user) ? <a className="btn spares-big" href="/spares/jobs/new">Open job card</a> : null}
      <p className="spare-job-links"><a href="/spares/jobs/theft">Anti-theft report</a></p>
      {cards.length === 0 ? <p className="muted">No job cards yet.</p> : null}
      {cards.map((card) => (
        <article key={card.id} className={`section ${card.overdue ? "spares-overdue" : ""}`}>
          <h2><Link href={`/spares/jobs/${card.id}`}>{card.number}</Link> · {card.plate}</h2>
          <p>{card.ownerName} · {card.status === "CLOSED" ? "Closed" : SPARE_JOB_STEPS.find((row) => row.step === card.step)?.title}</p>
          <p className="muted">{formatNairobiDateTime(card.openedAt)}{card.overdue ? " · Open more than 3 days" : ""}</p>
        </article>
      ))}
    </>
  );
}
