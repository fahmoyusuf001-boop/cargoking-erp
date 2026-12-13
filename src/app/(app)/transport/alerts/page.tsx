import { redirect } from "next/navigation";
import { Tabs } from "@/components/tabs";
import { formatNairobiStamp } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { transportAlerts } from "@/server/transport-store";

export default async function TransportAlertsPage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const alerts = await transportAlerts();
  const open = alerts.filter((alert) => alert.status === "OPEN");
  return (
    <>
      <div className="page-head"><div><p className="label">Transport</p><h1>Alerts</h1><p>No pop-ups. A container still not loaded 3 days after the first one on the BL is flagged here.</p></div></div>
      <Tabs tabs={[
        { href: "/transport", label: "Register new truck", active: false },
        { href: "/transport/trip", label: "Record trip", active: false },
        { href: "/transport/month", label: "Monthly trips", active: false },
        { href: "/transport/alerts", label: "Alerts", count: open.length, active: true },
      ]} />
      <table>
        <thead><tr><th>When</th><th>BL</th><th>Alert</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {alerts.map((alert) => (
            <tr key={alert.id}>
              <td>{formatNairobiStamp(alert.createdAt)}</td>
              <td>{alert.bl?.blNumber || "—"}</td>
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
