import Link from "next/link";
import { DocLink } from "@/components/file-link";
import { formatNairobiStamp } from "@/lib/dates";
import { containerSummary } from "@/lib/office";
import { can } from "@/lib/permissions";
import { slotMeta } from "@/lib/slots";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = (await getCurrentUser())!;
  const q = ((await searchParams).q || "").trim();
  const rows = await prisma.attachment.findMany({
    where: q ? { OR: [{ fileName: { contains: q, mode: "insensitive" } }, { slotKey: { contains: q, mode: "insensitive" } }, { bl: { blNumber: { contains: q, mode: "insensitive" } } }] } : {},
    include: { bl: { include: { containers: { select: { size: true, containerType: true } } } } },
    orderBy: { uploadedAt: "desc" },
    take: 80,
  });
  const visible = rows.filter((row) => {
    const meta = slotMeta(row.slotKey);
    if (row.financial || meta.financial) return can(user, "ACCOUNTS", "view");
    return can(user, row.module, "view") || (can(user, "DOCUMENTS", "view") && row.module === "DOCUMENTS");
  });
  return (
    <>
      <div className="page-head">
        <div><p className="label">Vault</p><h1>Documents</h1></div>
        <form action="/documents"><input name="q" placeholder="BL, file or slot" defaultValue={q} /></form>
      </div>
      <section className="section">
        <table>
          <thead><tr><th>File</th><th>BL</th><th>Slot</th><th>Version</th><th>When</th></tr></thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td>{row.missingNote ? <span className="warn">{row.missingNote}</span> : <DocLink href={`/api/attachments/${row.id}`}>{row.fileName}</DocLink>}{row.superseded ? " (older)" : ""}</td>
                <td><Link href={`/bls/${row.blId}`}>{row.bl.blNumber}{containerSummary(row.bl.containers) ? ` ${containerSummary(row.bl.containers)}` : ""}</Link></td>
                <td>{row.slotKey}</td>
                <td>v{row.version}</td>
                <td>{formatNairobiStamp(row.uploadedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
