import { redirect } from "next/navigation";
import { canSeeSpares, canSeeTruckInspection, canUseSparesAccounts } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { truckTyrePage } from "@/server/tyres";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { TYRE_POSITIONS } from "@/lib/tyres";

export default async function TruckTyresPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user) && !canSeeTruckInspection(user)) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const page = await truckTyrePage(user, id);
  return (
    <>
      {canSeeSpares(user) || canUseSparesAccounts(user) ? <SparesNav user={user} title={`${page.truck.registration} tyres`} /> : <div className="page-head"><div><p className="label">Fleet</p><h1>{page.truck.registration} tyres</h1></div></div>}
      <SparesFlash ok={query.ok} error={query.error} />
      <p>{page.truck.ownerName || "—"}</p>
      <p className="spare-job-links"><a href="/spares/tyres">Search another truck or serial</a></p>
      <section className="section">
        <h2>Current tyres</h2>
        {TYRE_POSITIONS.map((position) => {
          const fitted = page.current.find((row) => row.position === position.key);
          return (
            <p key={position.key}>
              <b>{position.label}</b>
              {fitted ? ` · ${fitted.serial} · ${fitted.condition}` : " · none recorded"}
            </p>
          );
        })}
      </section>
      <section className="section">
        <h2>History</h2>
        {page.history.length === 0 ? <p className="muted">No tyre fitments yet.</p> : null}
        {page.history.map((row) => (
          <p key={row.id}>
            {row.serial} · {row.positionLabel} · {row.condition} · fitted {formatNairobiDateTime(row.fittedAt)} by {row.fittedByName}
            {row.removedAt ? ` · removed ${formatNairobiDateTime(row.removedAt)}${row.removedReason ? ` · ${row.removedReason}` : ""}` : " · still fitted"}
          </p>
        ))}
      </section>
    </>
  );
}
