import Link from "next/link";
import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { isSuperAdmin } from "@/lib/account-guards";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { listBulkDeleteRequests, listDeleteRequests, listDeletedFiles } from "@/server/flow-store";
import { listRecordDeleteRequests } from "@/server/record-delete";

export default async function DeletedFilesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isSuperAdmin(user)) redirect("/");
  const query = await searchParams;
  const [requests, bulks, records, files] = await Promise.all([listDeleteRequests(), listBulkDeleteRequests(), listRecordDeleteRequests(), listDeletedFiles()]);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Admin</p>
          <h1>Deleted files</h1>
          <p>Pending requests stay on the live file until you approve them. Approved deletes are permanent and the BL number can be used again.</p>
        </div>
      </div>
      <section className="section">
        <h2>Delete requests</h2>
        <table>
          <thead><tr><th>BL number</th><th>Consignee</th><th>Client</th><th>Requested by</th><th>When (EAT)</th><th>Reason</th><th></th></tr></thead>
          <tbody>
            {requests.map((request) => (
              <tr key={request.id}>
                <td><Link href={`/updates/${request.blId}`}>{request.blNumber}</Link></td>
                <td>{request.consignee}</td>
                <td>{request.client}</td>
                <td>{request.requestedBy}</td>
                <td>{formatNairobiDateTime(request.requestedAt)}</td>
                <td>{request.reason}</td>
                <td>
                  <ConfirmForm action="/api/files/delete-request/decide" className="row" subject={`BL ${request.blNumber}`}>
                    <input type="hidden" name="requestId" value={request.id} />
                    <button className="btn" name="decision" value="approve" type="submit">Permanently delete</button>
                    <button className="btn secondary" name="decision" value="refuse" type="submit">Refuse</button>
                  </ConfirmForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {requests.length === 0 ? <p className="muted">No delete requests are waiting.</p> : null}
        <h2>Bulk delete requests</h2>
        <table>
          <thead><tr><th>Files</th><th>Count</th><th>Requested by</th><th>When (EAT)</th><th>Reason</th><th></th></tr></thead>
          <tbody>
            {bulks.map((request) => (
              <tr key={request.id}>
                <td>{request.blNumbers}</td>
                <td>{request.count}</td>
                <td>{request.requestedBy}</td>
                <td>{formatNairobiDateTime(request.requestedAt)}</td>
                <td>{request.reason || "—"}</td>
                <td>
                  <div className="grid">
                    <ConfirmForm action="/api/files/bulk-delete/decide" subject={`${request.count} files`}>
                      <input type="hidden" name="requestId" value={request.id} />
                      <input type="hidden" name="decision" value="approve" />
                      <button className="btn" type="submit">Approve</button>
                    </ConfirmForm>
                    <form action="/api/files/bulk-delete/decide" method="post" className="row">
                      <input type="hidden" name="requestId" value={request.id} />
                      <input type="hidden" name="decision" value="reject" />
                      <input name="reason" placeholder="Reason to reject" required />
                      <button className="btn secondary" type="submit">Reject</button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {bulks.length === 0 ? <p className="muted">No bulk delete requests are waiting.</p> : null}
        <h2>Other delete requests</h2>
        <table>
          <thead><tr><th>Record</th><th>Requested by</th><th>When (EAT)</th><th>Reason</th><th></th></tr></thead>
          <tbody>
            {records.map((request) => (
              <tr key={request.id}>
                <td>{request.entity} · {request.label}</td>
                <td>{request.requestedBy}</td>
                <td>{formatNairobiDateTime(request.requestedAt)}</td>
                <td>{request.reason}</td>
                <td>
                  <form action="/api/admin/record-delete" method="post" className="row">
                    <input type="hidden" name="requestId" value={request.id} />
                    <button className="btn" name="decision" value="approve" type="submit">Approve</button>
                    <input name="reason" placeholder="Reason to reject" />
                    <button className="btn secondary" name="decision" value="reject" type="submit">Reject</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {records.length === 0 ? <p className="muted">No other delete requests are waiting.</p> : null}
      </section>
      <section className="section">
        <h2>Permanently deleted</h2>
        <table>
          <thead><tr><th>BL number</th><th>Consignee</th><th>Client</th><th>Containers</th><th>Deleted by</th><th>Deleted at (EAT)</th><th>Reason</th><th></th></tr></thead>
          <tbody>
            {files.map((file) => (
              <tr key={file.id}>
                <td>{file.blNumber}</td>
                <td>{file.consignee}</td>
                <td>{file.client}</td>
                <td>{file.containerNumbers || "—"}</td>
                <td>{file.deletedBy}</td>
                <td>{formatNairobiDateTime(file.deletedAt)}</td>
                <td>{file.reason}</td>
                <td><Link href={`/admin/deleted/${file.id}`}>Snapshot</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
        {files.length === 0 ? <p className="muted">No files have been permanently deleted.</p> : null}
      </section>
    </>
  );
}
