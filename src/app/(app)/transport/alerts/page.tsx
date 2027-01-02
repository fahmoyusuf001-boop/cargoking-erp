import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";
import { formatNairobiStamp } from "@/lib/dates";
import { containerSummary } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { transportAlerts } from "@/server/transport-store";

export default async function TransportAlertsPage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const alerts = await transportAlerts();
  return (
    <>
      <SpecialCargoBanner />
      <div className="page-head"><div><p className="label">Transport</p><h1>Alerts</h1><p>No pop-ups. A container still not loaded 3 days after the first one on the BL is flagged here. A newly marked open top or DG container is listed here once.</p></div></div>
      <TransportTabs active="alerts" />
      <table>
        <thead><tr><th>When</th><th>BL</th><th>Alert</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {alerts.map((alert) => (
            <tr key={alert.id}>
              <td>{formatNairobiStamp(alert.createdAt)}</td>
              <td>{alert.bl ? `${alert.bl.blNumber}${containerSummary(alert.bl.containers) ? ` ${containerSummary(alert.bl.containers)}` : ""}` : "—"}</td>
              <td>{alert.message}</td>
              <td><span className={`pill ${alert.status === "OPEN" ? "amber" : "green"}`}>{alert.status === "OPEN" ? "Open" : "Resolved"}</span></td>
              <td>
                {alert.status === "OPEN" && can(user, "TRANSPORT", "edit") ? (
                  <form action="/api/transport/alert" method="post">
                    <input type="hidden" name="id" value={alert.id} />
                    <button className="btn secondary tiny" type="submit">Resolve</button>
                  </form>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!alerts.length ? <p className="muted">No transport alerts.</p> : null}
    </>
  );
}
