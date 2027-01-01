import { redirect } from "next/navigation";
import { isSuperAdmin } from "@/lib/account-guards";
import { isAdmin } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { listInspectionAlerts } from "@/server/truck-inspection";
import { SubmitButton } from "@/components/submit-button";

export default async function InspectionAlertsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isAdmin(user) && !isSuperAdmin(user)) redirect("/inspection");
  const query = await searchParams;
  const alerts = await listInspectionAlerts(user);
  return (
    <>
      <div className="page-head"><div><p className="label">Inspection</p><h1>Damage alerts</h1></div></div>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      {alerts.length === 0 ? <p className="muted">No damage alerts.</p> : null}
      {alerts.map((alert) => (
        <article key={alert.id} className="section">
          <p><b>{alert.message}</b></p>
          <p className="muted">{formatNairobiDateTime(alert.createdAt)} · {alert.status === "OPEN" ? "Open" : "Action taken"}</p>
          <p><a href={`/inspection/${alert.inspectionId}`}>Open inspection</a> · <a href={`/api/inspection/file?item=${alert.itemId}`}>Photo</a></p>
          {alert.status === "OPEN" ? (
            <form className="spares-form" action="/api/inspection" method="post">
              <input type="hidden" name="action" value="action-taken" />
              <input type="hidden" name="alertId" value={alert.id} />
              <input type="hidden" name="back" value="/inspection/alerts" />
              <label className="field">Action taken
                <input name="note" required />
              </label>
              <SubmitButton className="btn spares-big">Action taken</SubmitButton>
            </form>
          ) : <p>{alert.actionNote}</p>}
        </article>
      ))}
    </>
  );
}
