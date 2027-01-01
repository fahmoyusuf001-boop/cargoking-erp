import { redirect } from "next/navigation";
import { canReceiveSpares, canSeeSpares, canSeeSparesSummary } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { sparesHome } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";

export default async function SparesHomePage({ searchParams }: { searchParams: Promise<{ q?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user)) redirect("/");
  const query = await searchParams;
  const home = await sparesHome(user, query.q || "");
  return (
    <>
      <SparesNav user={user} title="Clerk home" />
      <SparesFlash ok={query.ok} error={query.error} />
      {canSeeSparesSummary(user) ? (
        <div className="spares-actions">
          <a className="btn spares-big" href="/spares/summary">Summary</a>
        </div>
      ) : null}
      {canReceiveSpares(user) ? (
        <div className="spares-actions">
          <a className="btn spares-big" href="/spares/receive">Receive</a>
          <a className="btn spares-big" href="/spares/issue">Issue / Sale</a>
          <a className="btn spares-big" href="/spares/count">Stock count</a>
          <a className="btn spares-big" href="/spares/sales">Sale invoices</a>
        </div>
      ) : null}
      <form className="row" action="/spares" method="get">
        <input className="input" name="q" defaultValue={query.q || ""} placeholder="Search code or name" />
        <button className="btn" type="submit">Search</button>
      </form>
      <p className="muted">{home.lowStock} low-stock part{home.lowStock === 1 ? "" : "s"} · {home.pendingIssues} waiting approval</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Code</th><th>Name</th><th>Qty</th><th>Price</th>
              {home.seeCost ? <th>Cost</th> : null}
              {home.seeProfit ? <th>Margin</th> : null}
            </tr>
          </thead>
          <tbody>
            {home.parts.map((part) => (
              <tr key={part.id}>
                <td>{part.code}</td>
                <td>{part.name}</td>
                <td>{part.qty} {part.unit}</td>
                <td>{part.sellPriceKes.toLocaleString("en-KE")}</td>
                {home.seeCost ? <td>{"costKes" in part ? part.costKes : ""}</td> : null}
                {home.seeProfit ? <td>{"marginKes" in part ? part.marginKes : ""}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
