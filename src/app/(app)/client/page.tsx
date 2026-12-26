import Link from "next/link";
import { redirect } from "next/navigation";
import { isClientUser } from "@/lib/client-portal";
import { getCurrentUser } from "@/lib/session";
import { listClientRelease } from "@/server/client-portal";

const FILTERS = [
  ["all", "All"],
  ["not-discharged", "Not discharged yet"],
  ["entry-open", "Entry not registered"],
  ["do-progress", "D.O. in progress"],
  ["ready", "Ready for loading"],
  ["delivered", "Loaded / Delivered"],
] as const;

export default async function ClientReleasePage({ searchParams }: { searchParams: Promise<{ q?: string; filter?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isClientUser(user)) redirect("/");
  const query = await searchParams;
  const filter = FILTERS.some((item) => item[0] === query.filter) ? query.filter || "all" : "all";
  const rows = await listClientRelease(user, { q: query.q || "", filter });
  const all = filter === "all" && !(query.q || "").trim() ? rows : await listClientRelease(user, {});
  const cards = [
    ["Total containers", all.length],
    ["Not discharged yet", all.filter((row) => row.filter === "not-discharged").length],
    ["Entry not registered", all.filter((row) => row.entryLabel === "Entry not registered").length],
    ["D.O. in progress", all.filter((row) => row.filter === "do-progress").length],
    ["Ready / Delivered", all.filter((row) => row.filter === "ready" || row.filter === "delivered").length],
  ] as const;
  const href = (next: string) => {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (next !== "all") params.set("filter", next);
    const text = params.toString();
    return text ? `/client?${text}` : "/client";
  };
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Client portal</p>
          <h1>Release Status</h1>
          <p>Discharge, customs entry, and delivery-order progress for the shipments assigned to you.</p>
        </div>
      </div>
      <div className="grid stats portal-stats">
        {cards.map(([label, value]) => (
          <div className="stat" key={label}><span>{label}</span><b>{value}</b></div>
        ))}
      </div>
      <form className="search-line" action="/client" method="get">
        {filter !== "all" ? <input type="hidden" name="filter" value={filter} /> : null}
        <label className="field">Search<input name="q" defaultValue={query.q || ""} placeholder="BL, container, or consignee" /></label>
        <button className="btn" type="submit">Search</button>
      </form>
      <div className="tabs">
        {FILTERS.map(([key, label]) => (
          <Link key={key} className={filter === key ? "tab on" : "tab"} href={href(key)}>{label}</Link>
        ))}
      </div>
      <div className="portal-cards">
        {rows.map((row) => (
          <article key={row.id} className="section portal-card">
            <div className="portal-card-head">
              <div>
                <p className="label">{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</p>
                <h2>{row.container}</h2>
                <p className="muted">{row.consignee} · {row.client}</p>
              </div>
              <span className="pill amber">{row.badge}</span>
            </div>
            <p><b>{row.dischargeLabel}</b></p>
            <p><b>{row.entryLabel}</b></p>
            <ol className="portal-steps">
              {row.steps.map((step) => (
                <li key={step.label} className={step.state}>{step.label}</li>
              ))}
            </ol>
          </article>
        ))}
      </div>
      {rows.length === 0 ? <p className="muted">No shipments match this search.</p> : null}
    </>
  );
}
