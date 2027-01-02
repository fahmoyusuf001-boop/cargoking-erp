import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DocLink } from "@/components/file-link";
import { GuaranteeCopyActions } from "@/components/guarantee-copy-actions";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { UploadSlot } from "@/components/upload-slot";
import { formatDisplayDate, formatNairobiStamp } from "@/lib/dates";
import { eirSlot } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { detentionBanner } from "@/lib/transport";
import { emptyFile } from "@/server/transport-store";
import { prisma } from "@/lib/prisma";

export default async function EmptyFilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "EMPTY", "view")) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const loaded = await emptyFile(user, id);
  if (!loaded) notFound();
  const { row, downloads, depots } = loaded;
  const editable = can(user, "EMPTY", "edit");
  const files = await prisma.attachment.findMany({ where: { blId: id, superseded: false } });
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Empty Return</p>
          <h1>{row.consignee} BL {row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</h1>
          <p>{row.client} · {row.shippingLine} · {row.progress}</p>
        </div>
        <Link className="btn secondary" href="/empty">Back</Link>
      </div>
      {row.containers.filter((container) => container.detention).map((container) => (
        <p className="flash bad" key={container.id}>{detentionBanner({ container: container.number, client: row.client, size: container.size, days: container.detention!.days, rate: container.detention!.rate, total: container.detention!.total })}</p>
      ))}
      <section className="section">
        <h2>Delivery order</h2>
        <p>Guarantee number {row.guaranteeNumber || "—"} · Depot {row.guaranteeDepot || "—"} · Expiry {formatDisplayDate(row.guaranteeExpiry) || "—"}</p>
        {row.hasGuarantee ? (
          <GuaranteeCopyActions blId={row.id} consignee={row.consignee} blNumber={row.blNumber} guaranteeNumber={row.guaranteeNumber} />
        ) : <p className="muted">No guarantee copy has been stored on the delivery order yet.</p>}
        <h3>Downloads</h3>
        <ul>{downloads.map((item) => <li key={item.id}>{formatNairobiStamp(item.at)} · {item.userName} · truck {item.truckPlate || "—"}{item.action === "shared" ? " · shared" : ""}</li>)}</ul>
      </section>
      {row.allDropped && !row.released && editable ? (
        <form action="/api/empty/release" method="post" className="row">
          <input type="hidden" name="blId" value={row.id} />
          <label className="field">Guarantee released on<input type="date" name="date" required /></label>
          <button className="btn" type="submit">Mark guarantee released</button>
        </form>
      ) : null}
      {row.released ? <p className="pill green">Guarantee released {formatDisplayDate(row.releasedAt)}</p> : null}
      {row.containers.map((container) => (
        <section className="section" key={container.id}>
          <h2>{container.size} {container.number} <SpecialCargoTag label={container.specialTag} /></h2>
          <p>Truck {container.truck || "—"} · Driver {container.driver || "—"} · Loaded {formatDisplayDate(container.loadingDate) || "Not loaded"}</p>
          {editable ? (
            <>
              <form className="form-grid" action="/api/empty/drop" method="post">
                <input type="hidden" name="containerId" value={container.id} />
                <input type="hidden" name="blId" value={row.id} />
                <label className="field">Offloaded date<input type="date" name="offloadedDate" defaultValue={container.offloaded || ""} /></label>
                <label className="field">Empty dropped date<input type="date" name="dateReturned" defaultValue={container.dropped || ""} /></label>
                <label className="field">Depot
                  <select name="depot" defaultValue={container.depot}>
                    <option value="">Choose</option>
                    {depots.map((depot) => <option key={depot.id}>{depot.name}</option>)}
                    {container.depot && !depots.some((depot) => depot.name === container.depot) ? <option>{container.depot}</option> : null}
                  </select>
                </label>
                <label className="field">EIR / interchange no.<input name="eirNumber" defaultValue={container.eirNumber} /></label>
                <button className="btn" type="submit">Save</button>
              </form>
              <UploadSlot blId={row.id} slot={eirSlot(container.id)} label="EIR photo" back={`/empty/${row.id}`} />
              {files.filter((file) => file.slotKey === eirSlot(container.id)).map((file) => (
                <div key={file.id}>{file.missingNote ? <span className="warn">{file.missingNote}</span> : <DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink>}</div>
              ))}
            </>
          ) : (
            <p>{container.dropped ? `Dropped ${formatDisplayDate(container.dropped)}` : "Not dropped"} · {container.depot || "No depot"} · EIR {container.eirNumber || "—"}</p>
          )}
        </section>
      ))}
    </>
  );
}
