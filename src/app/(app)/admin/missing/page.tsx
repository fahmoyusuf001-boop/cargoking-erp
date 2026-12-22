import Link from "next/link";
import { redirect } from "next/navigation";
import { SheetLink } from "@/components/file-link";
import { isSuperAdmin } from "@/lib/account-guards";
import { containerSummary } from "@/lib/office";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { LOST_UPLOAD_MESSAGE } from "@/server/stored-files";
import { prisma } from "@/lib/prisma";

export default async function MissingAttachmentsPage() {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const rows = await prisma.attachment.findMany({
    where: { missingNote: { not: null } },
    include: { bl: { select: { blNumber: true, containers: { select: { size: true, containerType: true } } } } },
    orderBy: { uploadedAt: "desc" },
  });
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Admin</p>
          <h1>Missing attachments</h1>
          <p>{LOST_UPLOAD_MESSAGE}</p>
        </div>
        {isSuperAdmin(user) ? <SheetLink className="btn" href="/api/admin/backup">Download full backup</SheetLink> : null}
      </div>
      <section className="section">
        <table>
          <thead><tr><th>BL</th><th>File</th><th>Slot</th><th>Version</th><th>Note</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td><Link href={`/files/${row.blId}/audit`}>{row.bl.blNumber}{containerSummary(row.bl.containers) ? ` ${containerSummary(row.bl.containers)}` : ""}</Link></td>
                <td>{row.fileName}</td>
                <td>{row.slotKey}</td>
                <td>v{row.version}</td>
                <td className="warn">{row.missingNote}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="muted">No attachments are missing.</p> : null}
      </section>
    </>
  );
}
