import Link from "next/link";
import { getCurrentUser } from "@/lib/session";
import { dashboardFor } from "@/server/flow-store";

export default async function DashboardPage() {
  const user = (await getCurrentUser())!;
  const alerts = await dashboardFor(user);
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Dashboard</p>
          <h1>{user.name.split(" ")[0]}'s desk</h1>
          <p>Your role only shows the work that belongs to it. Admins see every alert.</p>
        </div>
      </div>
      <section className="section">
        {alerts.length === 0 ? <p className="muted">Nothing is waiting on you.</p> : null}
        <div className="board">
          {alerts.map((alert) => (
            <Link key={`${alert.href}-${alert.title}`} href={alert.href} className={`file ${alert.tone}`}>
              <span className="stripe" />
              <span>
                <b>{alert.title}</b>
                <small style={{ display: "block" }}>{alert.detail}</small>
              </span>
              <span className={`pill ${alert.tone}`}>{alert.tone === "red" ? "Now" : "Check"}</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
