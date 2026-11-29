import { redirect } from "next/navigation";
import { FileRow } from "@/components/file-row";
import { parseMonthQuery } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { searchFiles } from "@/server/queries";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const query = (await searchParams).q || "";
  const month = parseMonthQuery(query);
  if (month) redirect(`/month?m=${month}`);
  const user = (await getCurrentUser())!;
  const rows = query.trim() ? await searchFiles(user, query) : [];
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Search</p>
          <h1>{query || "Find a file"}</h1>
        </div>
      </div>
      <section className="board">
        {rows.map((row) => <FileRow key={row.summary.id} item={row} />)}
        {query && rows.length === 0 ? <p>No BL, container, consignee or entry matched.</p> : null}
      </section>
    </>
  );
}
