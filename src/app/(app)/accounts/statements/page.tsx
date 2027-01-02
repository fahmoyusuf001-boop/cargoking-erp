import Link from "next/link";
import { SheetLink } from "@/components/file-link";
import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { referenceData } from "@/server/queries";

export default async function StatementsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const query = await searchParams;
  const [statements, refs] = await Promise.all([
    prisma.statement.findMany({ include: { client: true }, orderBy: { createdAt: "desc" } }),
    referenceData(),
  ]);
  return (
    <>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Client schedules</p><h1>Statements</h1></div></div>
      <section className="section">
        <table>
          <thead><tr><th>Client</th><th>Number</th><th>Version</th><th>Status</th></tr></thead>
          <tbody>
            {statements.map((statement) => (
              <tr key={statement.id}>
                <td>{statement.client.name}</td>
                <td><Link href={`/accounts/statements/${statement.id}`}>{statement.number}</Link></td>
                <td>v{statement.version}</td>
                <td>{statement.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {can(user, "ACCOUNTS", "edit") ? (
        <section className="section">
          <h2>Import a statement workbook</h2>
          <form action="/api/forms" method="post" encType="multipart/form-data" className="form-grid">
            <input type="hidden" name="_action" value="import-statement" />
            <input type="hidden" name="_back" value="/accounts/statements" />
            <input type="hidden" name="confirm" value="yes" />
            <label className="field">Client
              <select name="clientId">{refs.clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select>
            </label>
            <label className="field">Workbook<input type="file" name="file" accept=".xlsx" required /></label>
            <button className="btn" type="submit">Import</button>
          </form>
          <p className="muted" style={{ marginTop: 8 }}><SheetLink href="/api/export/template?kind=statement">Download a blank template</SheetLink></p>
        </section>
      ) : null}
    </>
  );
}
