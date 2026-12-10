import Link from "next/link";
import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { isSuperAdmin } from "@/lib/account-guards";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { listDeletedFiles } from "@/server/flow-store";

export default async function DeletedFilesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isSuperAdmin(user)) redirect("/");
  const query = await searchParams;
  const files = await listDeletedFiles();
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Admin</p>
          <h1>Deleted files</h1>
          <p>Soft-deleted BL files stay out of the working lists. History is kept.</p>
        </div>
      </div>
      <section className="section">
        <table>
          <thead>
            <tr><th>BL number</th><th>Consignee</th><th>Client</th><th>Deleted by</th><th>Deleted at (EAT)</th><th>Reason</th><th></th></tr>
          </thead>
          <tbody>
            {files.map((file) => (
              <tr key={file.id}>
                <td>{file.blNumber}</td>
                <td>{file.consignee}</td>
                <td>{file.client}</td>
                <td>{file.deletedBy}</td>
                <td>{formatNairobiDateTime(file.deletedAt)}</td>
                <td>{file.reason}</td>
                <td className="row">
                  <Link href={`/files/${file.id}/audit`}>History</Link>
                  <ConfirmForm action="/api/files/restore" subject={`BL ${file.blNumber}`}>
                    <input type="hidden" name="blId" value={file.id} />
                    <button className="btn secondary" type="submit">Restore</button>
                  </ConfirmForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {files.length === 0 ? <p className="muted">No deleted files.</p> : null}
      </section>
    </>
  );
}
