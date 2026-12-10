import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { UploadSlot } from "@/components/upload-slot";
import { formatDisplayDate } from "@/lib/dates";
import { eirSlot } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listEmpty } from "@/server/flow-store";
import { prisma } from "@/lib/prisma";
import { isoDate } from "@/lib/dates";

export default async function EmptyFilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "EMPTY", "view")) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const open = await listEmpty(user, "open");
  const confirmed = await listEmpty(user, "confirmed");
  const row = [...open.rows, ...confirmed.rows].find((item) => item.id === id);
  if (!row) notFound();
  const bl = await prisma.billOfLading.findUnique({
    where: { id: row.id },
    include: { containers: { include: { emptyReturn: true } }, attachments: true },
  });
  if (!bl) notFound();
  const editable = can(user, "EMPTY", "edit");
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Empty Return</p>
          <h1>{row.consigneeName} BL {row.blNumber}</h1>
          <p>7-day clock from gate in {formatDisplayDate(row.gateInDate)}. {row.clock.overdue ? `${row.clock.detentionDays} detention days.` : `${row.clock.daysLeft} days left.`}</p>
        </div>
        <div className="row">
          <Link className="btn secondary" href={`/files/${row.id}/audit`}>Audit</Link>
          <Link className="btn secondary" href="/empty">Back</Link>
        </div>
      </div>
      <p>DO expiry {formatDisplayDate(row.doExpiry) || "—"} ({row.doState}) · Guarantee expiry {formatDisplayDate(row.guaranteeExpiry) || "—"} ({row.guaranteeState})</p>
      {bl.containers.map((container) => {
        const returned = isoDate(container.emptyReturn?.dateReturned);
        return (
          <section className="section" key={container.id}>
            <h2>{container.size} {container.number}</h2>
            {editable ? (
              <>
              <ConfirmForm action="/api/empty/return" className="grid" subject={`${row.consigneeName} BL ${row.blNumber} container ${container.number}`}>
                <input type="hidden" name="containerId" value={container.id} />
                <input type="hidden" name="blId" value={row.id} />
                <label className="field">Date returned<input type="date" name="dateReturned" required defaultValue={returned ?? ""} /></label>
                <label className="field">Confirmed by<input name="confirmedBy" required defaultValue={container.emptyReturn?.confirmedBy ?? ""} /></label>
                <label><input type="checkbox" name="dropConfirmed" defaultChecked={Boolean(container.emptyReturn?.dropConfirmed)} /> Drop confirmed</label>
                <p>Drop-off deadline <Link href={`/delivery/${row.id}?tab=status`}>{formatDisplayDate(row.guaranteeExpiry) || "Set the guarantee expiry on the DO"}</Link></p>
                <label className="field">Depot to drop empty at<input name="depot" required defaultValue={container.emptyReturn?.depot ?? ""} /></label>
                <button className="btn" type="submit">Save return</button>
              </ConfirmForm>
              <UploadSlot blId={row.id} slot={eirSlot(container.id)} label="Interchange (EIR)" back={`/empty/${row.id}`} />
              {bl.attachments.filter((file) => file.slotKey === eirSlot(container.id)).map((file) => (
                <div key={file.id}>{file.missingNote ? <span className="warn">{file.missingNote}</span> : <a href={`/api/attachments/${file.id}`}>{file.fileName}</a>} v{file.version}{file.superseded ? " replaced" : ""}</div>
              ))}
              </>
            ) : (
              <p>{returned || "Not returned"} · {container.emptyReturn?.depot || "No depot"}</p>
            )}
          </section>
        );
      })}
    </>
  );
}
