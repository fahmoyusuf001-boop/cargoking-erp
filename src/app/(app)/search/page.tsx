import Link from "next/link";
import { redirect } from "next/navigation";
import { DocLink } from "@/components/file-link";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { parseMonthQuery } from "@/lib/dates";
import { containerSummary } from "@/lib/office";
import { can, isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { globalFind } from "@/server/transport-store";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; find?: string }> }) {
  const params = await searchParams;
  const query = params.find || params.q || "";
  const month = parseMonthQuery(query);
  if (month) redirect(`/month?m=${month}`);
  const user = (await getCurrentUser())!;
  const admin = isAdmin(user) || isSuperAdmin(user);
  const rows = query.trim() && admin ? await globalFind(query) : [];
  const transport = can(user, "TRANSPORT", "view");
  const empty = can(user, "EMPTY", "view");
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Search</p>
          <h1>{query || "Find a container or BL"}</h1>
          <p>{admin ? "Trip records and empty returns for admins. Other modules search inside their own lists." : "This page is the admin trip and empty-return search. Use the search bar inside your module."}</p>
        </div>
      </div>
      {rows.map((row) => (
        <section className="section" key={row.id}>
          <h2>{row.blNumber}{row.containers.length ? ` ${containerSummary(row.containers)}` : ""} · {row.consignee} · {row.client}</h2>
          <p>
            {transport ? <Link href={`/transport/month?bl=${encodeURIComponent(row.blNumber)}`}>Trip record</Link> : null}
            {empty ? <> {transport ? "· " : null}<Link href={`/empty/${row.id}`}>Empty return</Link></> : null}
            {row.guarantee ? <> · {empty ? <Link href={`/empty/${row.id}`}>Guarantee copy</Link> : <DocLink href={`/api/search/file?id=${row.guarantee}`}>Guarantee copy</DocLink>}</> : null}
          </p>
          <table>
            <thead><tr><th>Container</th><th>Size</th><th>Truck</th><th>Loaded</th><th>EIR</th></tr></thead>
            <tbody>
              {row.containers.map((container) => (
                <tr key={container.id}>
                  <td>{container.number}<SpecialCargoTag label={container.specialTag} /></td>
                  <td>{container.size}</td>
                  <td>{container.truck || "—"}</td>
                  <td>{container.loading || "—"}</td>
                  <td>{container.eir ? <DocLink href={`/api/search/file?id=${container.eir}`}>EIR photo</DocLink> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {transport && row.trips.length ? (
            <ul>{row.trips.map((trip) => <li key={trip.id}>{trip.date || "—"} · {trip.container || "—"} · {trip.truck || "—"} · {trip.destination}</li>)}</ul>
          ) : null}
        </section>
      ))}
      {query && rows.length === 0 ? <p>No BL or container matched.</p> : null}
    </>
  );
}
