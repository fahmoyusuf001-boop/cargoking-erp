import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isSuperAdmin } from "@/lib/account-guards";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { getDeletedFile } from "@/server/flow-store";

export default async function DeletedFileSnapshotPage({ params }: { params: Promise<{ id: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isSuperAdmin(user)) redirect("/");
  const { id } = await params;
  const file = await getDeletedFile(id);
  if (!file) notFound();
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Deleted file</p>
          <h1>{file.blNumber}</h1>
          <p>{file.consignee} · {file.client} · deleted by {file.deletedBy} · {formatNairobiDateTime(file.deletedAt)}</p>
          <p>Reason: {file.reason}</p>
        </div>
        <Link className="btn secondary" href="/admin/deleted">Back</Link>
      </div>
      <section className="section">
        <h2>Snapshot</h2>
        <p>Containers: {file.containerNumbers || "—"}</p>
        <pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(file.snapshot, null, 2)}</pre>
      </section>
    </>
  );
}
