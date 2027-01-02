import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FileForm } from "@/components/file-form";
import { HistoryPanel } from "@/components/history-panel";
import { ConfirmForm } from "@/components/confirm-form";
import { EntryRegistrationForm } from "@/components/entry-registration-form";
import { formatDisplayDate, isoDate, nairobiToday } from "@/lib/dates";
import { AUTO_MOVED_DISCHARGE_ALERT, blNumberFlag, containerSummary, isAutoMovedToDischarged } from "@/lib/office";
import { showsEstimatedDischargeNote } from "@/lib/vessel-arrival";
import { EstimatedDischargeNote } from "@/components/est-date";
import { isSuperAdmin } from "@/lib/account-guards";
import { DestinationTownForm } from "@/components/destination-town-form";
import { can, canConfirmVesselArrival, canCorrectFinalDestination, canEditUpdates } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { auditTrail, blDeleteRequested } from "@/server/flow-store";
import { getUpdate, listActiveDestinationCities } from "@/server/office-store";
import { UploadSlot } from "@/components/upload-slot";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { specialCargoLabel } from "@/lib/transport-rates";
import { GUARANTEE_SLOT } from "@/lib/office";
import { prisma } from "@/lib/prisma";

export default async function EditUpdatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const row = await getUpdate(user, id);
  if (!row) notFound();
  const destinations = await listActiveDestinationCities();
  const editable = canEditUpdates(user);
  const history = await auditTrail(row.id, user);
  const deleteRequested = await blDeleteRequested(row.id);
  const guarantee = await prisma.doRecord.findUnique({ where: { blId: row.id } });
  const autoMoved = isAutoMovedToDischarged({ entryNumber: row.entryNumber, eta: row.eta, dischargeDate: row.dischargeDate, today: nairobiToday() });
  return (
    <>
      {autoMoved ? <p className="flash bad" role="alert">{AUTO_MOVED_DISCHARGE_ALERT}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">{row.discharged ? "Discharged" : row.priority ? "Priority — awaiting discharge" : "Awaiting discharge"}</p>
          <h1>{row.blNumber}{row.containers?.length ? ` ${containerSummary(row.containers)}` : ""} {deleteRequested ? <span className="pill amber">Delete requested</span> : null} {editable ? null : <span className="pill ink">Read only</span>} {(() => { const flag = blNumberFlag(row.blNumber, row.consigneeName, row.clientKey, row.clientOther); return flag ? <span className={flag.tone === "red" ? "pill red" : "pill amber"} title={flag.text}>{flag.text}</span> : null; })()}</h1>
          <p>{row.consigneeName} · {row.summary}</p>
          <p>{row.containers.map((container) => <span key={container.id}>{container.number} <SpecialCargoTag label={specialCargoLabel({ transportType: container.transportType, containerType: container.kind, dg: container.dg, dangerousCargo: row.dangerousCargo })} /> </span>)}</p>
          <p>Final Destination Town: {row.finalDestinationTown || "—"}</p>
          <p>{row.vessel || "Vessel not set"}{row.voyage ? ` / ${row.voyage}` : ""}{row.shippingLine ? ` · ${row.shippingLine}` : ""}{row.vesselCheck ? ` · ${row.vesselCheck}` : ""}</p>
          {row.vesselArrival ? <p>{row.vesselArrival}</p> : <p className="muted">Vessel not confirmed arrived at Mombasa. Discharge and gate-in stay blank until it is.</p>}
          {canConfirmVesselArrival(user) ? (
            <form action="/api/updates/vessel-arrival" method="post">
              <input type="hidden" name="blId" value={row.id} />
              <input type="hidden" name="back" value={`/updates/${row.id}`} />
              <input type="hidden" name="arrived" value={row.vesselArrival && !row.vesselArrival.startsWith("Held") ? "no" : "yes"} />
              <button className="btn secondary" type="submit">{row.vesselArrival && !row.vesselArrival.startsWith("Held") ? "Clear Mombasa arrival" : "Vessel arrived (Mombasa)"}</button>
            </form>
          ) : null}
          {row.dangerousCargo === true ? <p className="pill red">DANGEROUS (Class {row.imdgClass})</p> : row.dangerousCargo == null ? <p className="pill amber">Dangerous: not confirmed</p> : null}
          {row.openTop ? <p className="pill red">OPEN TOP</p> : null}
          {row.reefer ? <p className="pill red">REEFER</p> : null}
          {row.flags.filter((flag) => flag.tone === "red").map((flag) => <p className="pill red" key={flag.id}>{flag.text}</p>)}
          {row.flags.some((flag) => flag.id === "eta-mismatch") && editable ? (
            <form action="/api/updates/accept-eta" method="post">
              <input type="hidden" name="blId" value={row.id} />
              <button className="btn secondary" type="submit">Accept port ETA</button>
            </form>
          ) : null}
          {row.dangerousConfirmedBy ? <p className="muted">Confirmed by {row.dangerousConfirmedBy}, {formatDisplayDate(isoDate(row.dangerousConfirmedAt))}</p> : null}
        </div>
        <Link className="btn secondary" href="/updates">Back to the list</Link>
      </div>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {editable ? (
        <section className="section">
          <h2>Guarantee</h2>
          <form className="form-grid" action="/api/office/guarantee" method="post">
            <input type="hidden" name="blId" value={row.id} />
            <input type="hidden" name="back" value={`/updates/${row.id}`} />
            <label className="field">Guarantee number<input name="guaranteeNumber" defaultValue={guarantee?.guaranteeNumber || ""} /></label>
            <label className="field">Depot<input name="guaranteeDepot" defaultValue={guarantee?.guaranteeDepot || ""} /></label>
            <label className="field">Expiry<input type="date" name="guaranteeExpiry" defaultValue={isoDate(guarantee?.guaranteeExpiry) || ""} /></label>
            <button className="btn" type="submit">Save guarantee</button>
          </form>
          <UploadSlot blId={row.id} slot={GUARANTEE_SLOT} label="Guarantee copy" back={`/updates/${row.id}`} />
        </section>
      ) : null}
      {editable ? (
        <>
        <EstimatedDischargeNote show={showsEstimatedDischargeNote(row)} />
        <FileForm
          mode="edit"
          destinations={destinations}
          id={row.id}
          flags={row.flags}
          stationLocked={row.entryRegistered && Boolean(row.entryStation)}
          initial={{
            blNumber: row.blNumber,
            goodsDescription: row.goodsDescription,
            dangerousCargo: row.dangerousCargo,
            imdgClass: row.imdgClass,
            unNumber: row.unNumber,
            consigneeName: row.consigneeName,
            cargoType: row.cargoType,
            dateReceived: row.dateReceived,
            eta: row.eta,
            dischargeStatus: row.discharged ? "DISCHARGED" : "NONE_DISCHARGED",
            dischargedCount: row.dischargedCount,
            vessel: row.vessel,
            voyage: row.voyage,
            shippingLine: row.shippingLine,
            containers: row.containers.map((container) => ({
              size: container.size,
              number: container.number,
              kind: container.kind,
              dischargeDate: container.dischargeDate,
              dischargeEstimated: container.dischargeEstimated,
              gatedInDate: container.gatedInDate,
              gateEstimated: container.gateEstimated,
              weightKg: container.weightKg,
            })),
            weightKg: row.weightKg,
            cbm: row.cbm,
            client: row.clientKey,
            clientOther: row.clientOther,
            clearanceStation: row.clearanceStation,
            clearanceStationOther: row.clearanceStationOther,
            finalDestinationTown: row.finalDestinationTown,
          }}
        />
        </>
      ) : (
        <section className="section">
          <p>Received {row.dateReceived || "—"} · ETA {row.eta || "—"} · Gate in {row.gateInDate || "—"}</p>
          <EstimatedDischargeNote show={showsEstimatedDischargeNote(row)} />
          <p>This login can view the file. The updates team records changes.</p>
          {canCorrectFinalDestination(user) ? <DestinationTownForm blId={row.id} initial={row.finalDestinationTown || ""} destinations={destinations} /> : <p>Final Destination Town: {row.finalDestinationTown || "—"}</p>}
        </section>
      )}
      {row.discharged ? (
        <section className="section">
          <h2>Entry registration</h2>
          {editable ? (
            <EntryRegistrationForm
              blId={row.id}
              blNumber={row.blNumber}
              registered={row.entryRegistered}
              entryNumber={row.entryNumber}
              station={row.entryStation || ""}
              gateInDate={row.gateInDate}
              containers={row.containers.map((container) => ({
                id: container.id,
                number: container.number,
                gatedInDate: container.gatedInDate || row.gateInDate,
              }))}
              serverError={query.error || ""}
            />
          ) : <p>{row.entryRegistered ? `${row.entryNumber} · ${row.entryStation}` : "Not registered"}</p>}
        </section>
      ) : null}
      {isSuperAdmin(user) ? (
        <ConfirmForm action="/api/files/erase" subject={`BL ${row.blNumber}`}>
          <input type="hidden" name="blId" value={row.id} />
          <button className="btn secondary" type="submit">Delete file</button>
        </ConfirmForm>
      ) : !editable || deleteRequested ? null : (
        <ConfirmForm action="/api/files/delete-request" subject={`BL ${row.blNumber}`}>
          <input type="hidden" name="blId" value={row.id} />
          <button className="btn secondary" type="submit">Request deletion</button>
        </ConfirmForm>
      )}
      <HistoryPanel rows={history} />
    </>
  );
}
