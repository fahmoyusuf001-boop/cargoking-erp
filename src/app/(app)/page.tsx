import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/permissions";
import { canPrintShippingDue } from "@/server/shipping-due";
import { getCurrentUser } from "@/lib/session";
import { dashboardFor } from "@/server/flow-store";
import { AiChat } from "@/components/ai-chat";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.roleKeys.includes("CLIENT")) redirect("/client");
  const { isFuelOnlyUser } = await import("@/lib/permissions");
  if (isFuelOnlyUser(user)) redirect("/transport/fuel");
  const alerts = await dashboardFor(user);
  const groups = new Map<string, typeof alerts>();
  for (const alert of alerts) {
    const key = alert.title.split("·")[0].trim();
    const list = groups.get(key) ?? [];
    list.push(alert);
    groups.set(key, list);
  }
  const cards = [...groups.entries()];
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Dashboard</p>
          <h1>{user.name.split(" ")[0]}'s desk</h1>
          <p>Your role only shows the work that belongs to it. Admins see every alert.</p>
        </div>
        <div className="row">
          {canPrintShippingDue(user) ? <Link className="btn secondary" href="/accounting/shipping-due">Shipping charges due</Link> : null}
          {isAdmin(user) ? (
            <form action="/api/admin/reminders" method="post">
              <button className="btn secondary" type="submit">Run reminders now</button>
            </form>
          ) : null}
        </div>
      </div>
      <div className="grid stats">
        <div className="stat"><span>Open items</span><b>{alerts.length}</b></div>
        <div className="stat"><span>Urgent or overdue</span><b>{alerts.filter((alert) => alert.tone === "red").length}</b></div>
        <div className="stat"><span>To check</span><b>{alerts.filter((alert) => alert.tone === "amber").length}</b></div>
        <div className="stat"><span>Groups</span><b>{cards.length}</b></div>
      </div>
      {alerts.length === 0 ? <section className="section"><p className="muted">Nothing is waiting on you.</p></section> : null}
      <div className="card-grid">
        {cards.map(([label, items]) => (
          <section className="section" key={label}>
            <div className="page-head">
              <h2>{label}</h2>
              <span className={`pill ${items.some((item) => item.tone === "red") ? "red" : "amber"}`}>{items.length}</span>
            </div>
            <div className="board">
              {items.map((alert) => (
                <Link key={`${alert.href}-${alert.title}`} href={alert.href} className={`file ${alert.tone}`}>
                  <span className="stripe" />
                  <span>
                    <b>{alert.title}</b>
                    <small style={{ display: "block" }}>{alert.detail}</small>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
      <AiChat userName={user.name} />
    </>
  );
}
