import Link from "next/link";
import { redirect } from "next/navigation";
import { Tabs } from "@/components/tabs";
import { formatDisplayDate } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listEmpty } from "@/server/flow-store";

export default async function EmptyPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "EMPTY", "view")) redirect("/");
  const query = await searchParams;
  const tab = query.tab === "confirmed" ? "confirmed" : "open";
  const [open, confirmed] = await Promise.all([listEmpty(user, "open"), listEmpty(user, "confirmed")]);
  const { rows } = tab === "confirmed" ? confirmed : open;
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Empty Return</p>
          <h1>{tab === "confirmed" ? "Confirmed returns" : "Open returns"}</h1>
          <p>Containerised files arrive after the DO payment is approved. Loose cargo does not come here. A file moves to Confirmed only when every container is returned.</p>
        </div>
      </div>
      <Tabs tabs={[
        { href: "/empty", label: "Open", count: open.rows.length, active: tab === "open" },
        { href: "/empty?tab=confirmed", label: "Confirmed returns", count: confirmed.rows.length, active: tab === "confirmed" },
      ]} />
      <section className="section">
        {rows.map((row) => (
          <article key={row.id} className="section">
            <div className="page-head">
              <h2><Link href={`/empty/${row.id}`}>{row.consigneeName} BL {row.blNumber}</Link></h2>
              <span className={`pill ${row.clock.overdue ? "red" : row.clock.due ? "amber" : "ink"}`}>
                {row.clock.overdue ? `${row.clock.detentionDays} detention days` : `${row.clock.daysLeft} days left`}
              </span>
            </div>
            <p>Gate in {formatDisplayDate(row.gateInDate)} · DO expiry {formatDisplayDate(row.doExpiry) || "—"} ({row.doState}) · Guarantee {formatDisplayDate(row.guaranteeExpiry) || "—"} ({row.guaranteeState})</p>
            <table>
              <thead><tr><th>Container</th><th>Size</th><th>Return</th></tr></thead>
              <tbody>
                {row.containers.map((container) => (
                  <tr key={container.id} className={container.returned ? undefined : "priority"}>
                    <td>{container.number}</td>
                    <td>{container.size}</td>
                    <td>{container.returned ? "Confirmed" : container.missing.join(", ") || "Open"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        ))}
        {rows.length === 0 ? <p className="muted">Nothing in this list.</p> : null}
      </section>
    </>
  );
}
