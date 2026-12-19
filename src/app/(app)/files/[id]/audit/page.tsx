import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatNairobiStamp } from "@/lib/dates";
import { can, isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { auditTrail } from "@/server/flow-store";
import { visibleFileId } from "@/server/client-access";
import { prisma } from "@/lib/prisma";

export default async function AuditPage({ params }: { params: Promise<{ id: string }> }) {
  const user = (await getCurrentUser())!;
  const allowed = isAdmin(user) || can(user, "CLEARING", "edit") || can(user, "DELIVERY", "view") || can(user, "EMPTY", "view") || can(user, "ACCOUNTS", "view");
  if (!allowed) redirect("/");
  const { id } = await params;
  if (!(await visibleFileId(user, id, "any"))) notFound();
  const bl = await prisma.billOfLading.findFirst({ where: { OR: [{ id }, { blNumber: id }] } });
  if (!bl) notFound();
  const rows = await auditTrail(bl.id, user);
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Audit trail</p>
          <h1>{bl.blNumber}</h1>
          <p>Creates, edits, approvals, rejections and uploads, with who and when.</p>
        </div>
        <Link className="btn secondary" href="/">Back</Link>
      </div>
      <section className="section">
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>What happened</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{formatNairobiStamp(row.at)}</td>
                <td>{row.who}</td>
                <td>{row.action}</td>
                <td>{row.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="muted">No events on this file yet.</p> : null}
      </section>
    </>
  );
}
