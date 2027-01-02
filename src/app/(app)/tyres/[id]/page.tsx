import { redirect } from "next/navigation";
import { canUseTyresTab } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { tyreTruckPage } from "@/server/tyre-desk";
import { TYRE_POSITIONS, tyrePositionLabel } from "@/lib/tyres";
import { openServicePendingTruckIds, truckServiceSummary } from "@/server/spares-jobs";

export default async function TyreTruckPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUseTyresTab(user)) redirect("/");
  const { id } = await params;
  const page = await tyreTruckPage(user, id);
  const servicePending = await openServicePendingTruckIds().catch(() => new Set<string>());
  const service = await truckServiceSummary(page.truck.id).catch(() => null);
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>{page.truck.registration} tyres</h1></div></div>
      <p>{page.truck.ownerName || "—"}{servicePending.has(page.truck.id) ? <> · <span className="spare-service-pending">Service pending</span></> : null}</p>
      {service ? <p>{service.line}</p> : null}
      {service?.tripsSince != null ? <p>Trips since: {service.tripsSince}</p> : null}
      {service?.kmSince != null ? <p>Km since: {service.kmSince.toLocaleString("en-KE")}</p> : null}
      <p><a href="/tyres">Tyres home</a> · <a href={`/tyres/check?truck=${page.truck.id}`}>Tyre check</a></p>
      <section className="section">
        <h2>Current tyres</h2>
        {TYRE_POSITIONS.map((position) => {
          const fitted = page.current.find((row) => row.position === position.key);
          return <p key={position.key}><b>{position.label}</b>{fitted ? ` · ${fitted.serial} · ${fitted.condition}` : " · none recorded"}</p>;
        })}
      </section>
      <section className="section">
        <h2>History</h2>
        {page.history.length === 0 ? <p className="muted">No tyre history yet.</p> : null}
        {page.history.map((row) => (
          <p key={row.id}>{row.serial} · {tyrePositionLabel(row.position)} · {row.condition} · fitted {formatNairobiDateTime(row.fittedAt)}{row.removedAt ? ` · removed ${formatNairobiDateTime(row.removedAt)} · ${row.removedReason || ""}` : " · still fitted"}</p>
        ))}
      </section>
    </>
  );
}
