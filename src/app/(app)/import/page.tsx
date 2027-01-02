import { redirect } from "next/navigation";
import { SheetLink } from "@/components/file-link";
import { can, canEditUpdates } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const user = (await getCurrentUser())!;
  const query = await searchParams;
  if (!can(user, "CLEARING", "edit") && !can(user, "ACCOUNTS", "edit")) redirect("/");
  return (
    <>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      <div className="page-head"><div><p className="label">Excel</p><h1>Import</h1></div></div>
      {canEditUpdates(user) ? (
        <section className="section">
          <h2>BL / container list</h2>
          <p className="muted">Columns: BL Number, Client, Consignee, Cargo Type, Container Number, Size, Container Type, ETA, Description, Entry Number.</p>
          <form action="/api/forms" method="post" encType="multipart/form-data" className="form-grid">
            <input type="hidden" name="_action" value="import-bls" />
            <input type="hidden" name="confirm" value="yes" />
            <input type="hidden" name="_back" value="/import" />
            <label className="field">Workbook<input type="file" name="file" accept=".xlsx" required /></label>
            <button className="btn" type="submit">Import BLs</button>
          </form>
          <p style={{ marginTop: 8 }}><SheetLink href="/api/export/template?kind=bl">Download a DEMO template</SheetLink></p>
        </section>
      ) : null}
      {can(user, "ACCOUNTS", "edit") ? (
        <section className="section">
          <h2>Client statement</h2>
          <p>Statement workbooks are imported from the Accounts statements screen, where the client is chosen first.</p>
        </section>
      ) : null}
    </>
  );
}
