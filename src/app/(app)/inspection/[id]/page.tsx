import { redirect } from "next/navigation";
import { canSeeTruckInspection } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { spareInspectionPdfFileName } from "@/lib/spares-jobs";
import { truckInspectionDetail, truckInspectionHistory } from "@/server/truck-inspection";
import { DocLink } from "@/components/file-link";
import { SubmitButton } from "@/components/submit-button";

export default async function InspectionDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeTruckInspection(user)) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const row = await truckInspectionDetail(user, id);
  const history = await truckInspectionHistory(user, row.truckId);
  const pdf = `/api/inspection/pdf?id=${row.id}`;
  return (
    <>
      <div className="page-head"><div><p className="label">Inspection</p><h1>{row.plate}</h1><p>{formatNairobiDateTime(row.inspectedAt)}</p></div></div>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      {row.odometerWarn ? <p className="spares-repeat-warn">Odometer jumped more than 5,000 km since the last reading.</p> : null}
      <section className="section">
        <p>Driver {row.driverName} · {row.driverPhone || "—"}</p>
        <p>Odometer {row.odometerKm.toLocaleString("en-KE")} km</p>
        <p>Inspected by {row.inspectedByName}</p>
        <p className="spare-job-links"><DocLink href={pdf} name={spareInspectionPdfFileName({ plate: row.plate, inspectedAt: row.inspectedAt })}>Share PDF</DocLink> · <a href={`/spares/tyres/${row.truckId}`}>Tyres</a></p>
      </section>
      {row.items.map((item) => (
        <article key={item.id} className="section">
          <p><b>{item.label}</b> · {item.status}</p>
          {item.expectedSerial ? <p>Expected {item.expectedSerial} · {item.expectedCondition}{item.serialMatches ? " · serial matches" : item.serialSeen ? ` · found ${item.serialSeen} ${item.conditionSeen}` : ""}</p> : null}
          {item.note ? <p>{item.note}</p> : null}
          {item.photoMime ? <img className="spare-job-thumb" src={`/api/inspection/file?item=${item.id}`} alt={item.label} /> : null}
        </article>
      ))}
      <section className="section">
        <h2>Last inspections</h2>
        {history.map((item) => (
          <p key={item.id}><a href={`/inspection/${item.id}`}>{formatNairobiDateTime(item.inspectedAt)}</a> · {item.hasDamage ? "Has damage" : "No damage"}</p>
        ))}
      </section>
      {row.pendingChange ? <p className="flash bad">Change requested, waiting for Super Admin</p> : (
        <details className="spare-more">
          <summary>Request edit or delete</summary>
          <form className="spares-form" action="/api/inspection" method="post">
            <input type="hidden" name="action" value="change-request" />
            <input type="hidden" name="inspectionId" value={row.id} />
            <input type="hidden" name="back" value={`/inspection/${row.id}`} />
            <label className="field">Request
              <select name="kind" defaultValue="DELETE">
                <option value="EDIT">Edit</option>
                <option value="DELETE">Delete</option>
              </select>
            </label>
            <label className="field">Reason
              <input name="reason" required />
            </label>
            <SubmitButton className="btn secondary">Send to Super Admin</SubmitButton>
          </form>
        </details>
      )}
    </>
  );
}
