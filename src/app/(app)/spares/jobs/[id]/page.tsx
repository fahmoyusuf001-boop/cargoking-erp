import { redirect } from "next/navigation";
import { canSeeSpareJobCardRequests, canSeeSpares } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { SPARE_JOB_SIGNATURES, SPARE_JOB_STEPS, SPARE_SIGNED_ON_PAPER, spareJobActorLine, spareJobCardPdfFileName, spareJobNextLine, spareJobOldPartStatus, spareJobOldPartWaitingLine, spareJobPdfParts, spareJobPdfTotal } from "@/lib/spares-jobs";
import { getCurrentUser } from "@/lib/session";
import { jobCardConfirmNames, jobCardPeople, spareJobCardDetail } from "@/server/spares-jobs";
import { SpareJobFinishForm } from "@/components/spare-job-finish-form";
import { spareJobServiceRaisedLabel, spareRequireLastServiceMileage } from "@/lib/spares-jobs";
import { SpareJobPersonPick } from "@/components/spare-job-person-pick";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareSignPad } from "@/components/spare-sign-pad";
import { SparePrintButton } from "@/components/spare-print-button";
import { DocLink } from "@/components/file-link";
import { SpareJobPartRequest } from "@/components/spare-job-part-request";
import { SpareJobDraftClear } from "@/components/spare-job-draft-clear";
import { SubmitButton } from "@/components/submit-button";

export default async function SpareJobCardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string; parts?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user) && !canSeeSpareJobCardRequests(user)) redirect("/spares");
  const { id } = await params;
  const query = await searchParams;
  const card = await spareJobCardDetail(user, id);
  const people = await jobCardPeople();
  const step = card.step;
  const confirmNames = step === 4 || card.status === "CLOSED" ? await jobCardConfirmNames() : [];
  const title = SPARE_JOB_STEPS.find((row) => row.step === step)?.title || "Job card";
  const pdf = `/api/spares/jobs/pdf?id=${card.id}`;
  const blank = `/api/spares/jobs/pdf?id=${card.id}&blank=1`;
  const pdfName = spareJobCardPdfFileName({ plate: card.plate, openedAt: card.openedAt, number: card.number });
  const pdfParts = spareJobPdfParts(card.lines);
  const back = `/spares/jobs/${card.id}`;
  const paperWaiting = card.signatures.some((sig) => sig.paper && !sig.paperConfirmed);
  const waitingLine = spareJobOldPartWaitingLine(card.lines);
  const pendingLines = card.lines.filter((line) => line.status === "PENDING");
  const driverSigned = card.signatures.some((sig) => sig.role === "DRIVER_HANDOVER");
  const mechanicSigned = card.signatures.some((sig) => sig.role === "MECHANIC");
  const supervisorSigned = card.signatures.some((sig) => sig.role === "SUPERVISOR");
  const managerSigned = card.signatures.some((sig) => sig.role === "SPARES_MANAGER");

  return (
    <>
      <SpareJobDraftClear />
      <SparesNav user={user} title={card.number} />
      <SparesFlash ok={query.ok} error={query.error} />
      <div className="spare-job-progress" aria-label={`Step ${Math.min(step, 4)} of 4`}><span style={{ width: `${Math.min(step, 4) / 4 * 100}%` }} /></div>
      <p className="spare-job-step">Step {Math.min(step, 4)} of 4 · {title}</p>
      <p className="spare-job-next">{spareJobNextLine(step)}</p>
      {card.status !== "CLOSED" ? <p className="muted">Who acts now: {spareJobActorLine(step)}</p> : null}
      <p><b>{card.plate}</b> · Bill to {card.ownerName}{card.jobType === "SERVICE" && card.status === "OPEN" ? <> · <span className="spare-service-pending">Service pending</span></> : null}</p>
      {card.overdue ? <p className="flash bad">Open more than 3 days.</p> : null}

      {query.parts === "1" && step !== 4 ? (
        <section className="section spares-form" id="parts">
          <h2>Parts</h2>
          {card.lines.filter((line) => line.status !== "REJECTED").map((line) => (
            <p key={line.id}>{line.name} · {line.code} · {line.qty} · {spareJobOldPartStatus(line)} · {line.handedOverAt ? "Handed over" : line.status === "PENDING" ? "Waiting approval" : line.status === "APPROVED" ? "Approved, ready to hand over" : line.status}</p>
          ))}
        </section>
      ) : null}

      {step === 2 && card.status !== "CLOSED" ? (
        <section className="section spares-form" id="parts">
          {card.canWork ? (
            <form className="spares-form" action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="work" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <label className="field">Work description
                <textarea name="workDone" required rows={3} defaultValue={card.workDone || card.complaint} />
              </label>
              <SubmitButton className="btn secondary">Save work description</SubmitButton>
            </form>
          ) : <p>{card.workDone || card.complaint}</p>}
          {waitingLine ? (
            <>
              <p><b>{waitingLine.name}</b> · {waitingLine.code} · qty {waitingLine.qty}</p>
              {card.canWork ? (
                <>
                  <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
                    <input type="hidden" name="action" value="old-part" />
                    <input type="hidden" name="back" value={back} />
                    <input type="hidden" name="jobCardId" value={card.id} />
                    <input type="hidden" name="lineId" value={waitingLine.id} />
                    <label className="field">Old part qty
                      <input name="qty" inputMode="numeric" defaultValue={String(waitingLine.qty)} />
                    </label>
                    <label className="field">Old part photo
                      <input className="spare-job-camera" name="photo" type="file" accept="image/*" capture="environment" required />
                    </label>
                    <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
                  </form>
                  <details className="spare-more">
                    <summary>No old part</summary>
                    <form className="spares-form" action="/api/spares/jobs" method="post">
                      <input type="hidden" name="action" value="old-part" />
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="jobCardId" value={card.id} />
                      <input type="hidden" name="lineId" value={waitingLine.id} />
                      <input type="hidden" name="noOldPart" value="1" />
                      <label className="field">Reason
                        <input name="reason" required defaultValue={waitingLine.consumable ? "Consumable" : ""} />
                      </label>
                      <SubmitButton className="btn secondary spares-big">Save no old part</SubmitButton>
                    </form>
                  </details>
                </>
              ) : <p className="muted">Store clerk records the old part.</p>}
            </>
          ) : (
            <>
              {card.lines.filter((line) => line.status !== "REJECTED").map((line) => (
                <p key={line.id}>{line.name} · {line.code} · {line.qty} · {spareJobOldPartStatus(line)}{line.status === "PENDING" ? " · waiting for approval" : ""}</p>
              ))}
              {card.canWork ? (
                <>
                  <SpareJobPartRequest jobCardId={card.id} back={back} pendingLines={pendingLines} hasLines={card.lines.some((line) => line.status !== "REJECTED")} />
                  {card.lines.filter((line) => line.status !== "REJECTED").length === 0 ? (
                    <form className="spares-form" action="/api/spares/jobs" method="post">
                      <input type="hidden" name="action" value="no-parts" />
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="jobCardId" value={card.id} />
                      <SubmitButton className="btn secondary spares-big">No parts needed</SubmitButton>
                    </form>
                  ) : null}
                </>
              ) : <p className="muted">Store clerk requests the parts.</p>}
            </>
          )}
        </section>
      ) : null}

      {step === 3 && card.status !== "CLOSED" ? (
        <section className="section spares-form">
          <p>Driver {driverSigned ? "signed" : "signs"} · Mechanic {mechanicSigned ? "signed" : "signs"} · Supervisor or assistant {supervisorSigned ? "signed" : "signs"} · Ali {managerSigned ? "signed" : "signs"}</p>
          {!driverSigned ? (
            card.canWork ? (
              <form className="spares-form" action="/api/spares/jobs" method="post">
                <input type="hidden" name="action" value="sign" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <input type="hidden" name="role" value="DRIVER_HANDOVER" />
                <input type="hidden" name="signerName" value={card.driverName} />
                <input type="hidden" name="signerPhone" value={card.driverPhone} />
                <p>{card.driverName || "Driver"} signs</p>
                <SpareSignPad />
                <SubmitButton className="btn spares-big">Save driver signature</SubmitButton>
              </form>
            ) : <p className="muted">Driver signs on the job card clerk phone.</p>
          ) : !mechanicSigned ? (
            card.canWork ? (
              <form className="spares-form" action="/api/spares/jobs" method="post">
                <input type="hidden" name="action" value="sign" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <input type="hidden" name="role" value="MECHANIC" />
                <SpareJobPersonPick kind="MECHANIC" people={people} nameField="signerName" phoneField="signerPhone" defaultName={card.mechanicName} defaultPhone={card.mechanicPhone} nameLabel="Mechanic name" phoneLabel="Mechanic phone" />
                <SpareSignPad />
                <SubmitButton className="btn spares-big">Save mechanic signature</SubmitButton>
              </form>
            ) : <p className="muted">Mechanic signs on the job card clerk phone.</p>
          ) : !supervisorSigned ? (
            card.canWork ? (
              <form className="spares-form" action="/api/spares/jobs" method="post">
                <input type="hidden" name="action" value="sign" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <input type="hidden" name="role" value="SUPERVISOR" />
                <SpareJobPersonPick kind="SUPERVISOR" people={people} nameField="signerName" phoneField="signerPhone" defaultName={card.supervisorName} defaultPhone={card.supervisorPhone} nameLabel="Supervisor or assistant" phoneLabel="Phone" />
                <SpareSignPad />
                <SubmitButton className="btn spares-big">Save supervisor signature</SubmitButton>
              </form>
            ) : <p className="muted">Supervisor or assistant signs on the job card clerk phone.</p>
          ) : card.canApprove && !managerSigned ? (
            <form className="spares-form" action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="sign" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <input type="hidden" name="role" value="SPARES_MANAGER" />
              <input type="hidden" name="signerName" value={user.name} />
              <p>Ali approves the parts and signs.</p>
              <SpareSignPad />
              <SubmitButton className="btn spares-big">Ali signs</SubmitButton>
            </form>
          ) : !managerSigned ? <p className="flash bad">Ali must approve and sign.</p> : null}
        </section>
      ) : null}

      {card.parentJobNumber ? <p>Raised from {card.parentJobNumber}</p> : null}
      {card.serviceJobNumber ? <p className="flash good"><a href={`/spares/jobs/${card.serviceJobCardId}`}>{spareJobServiceRaisedLabel(card.serviceJobNumber)}</a></p> : null}

      {step === 4 && card.status !== "CLOSED" ? (
        <section className="section spares-form">
          {card.canClose ? (
            <SpareJobFinishForm
              jobCardId={card.id}
              back={back}
              report={card.inspectionReport}
              serviceDue={card.serviceDue}
              odometerKm={card.jobType === "SERVICE" ? (card.serviceOdometerKm || card.odometerKm) : card.serviceOdometerKm}
              jobType={card.jobType}
              hasDashboardPhoto={card.hasDashboardPhoto}
              engineHours={card.serviceEngineHours}
              confirmedBy={card.serviceConfirmedBy}
              defaultConfirmedBy={user.name}
              names={confirmNames}
              lastKm={card.lastRecordedKm}
              lastEngineHours={card.lastEngineHours}
              serviceJobCardId={card.serviceJobCardId}
              serviceJobNumber={card.serviceJobNumber}
              lastServiceDate={card.lastServiceDateInput}
              lastServiceOdometerKm={card.lastServiceOdometerKm}
              serviceNote={card.serviceNote}
              prefillServiceDate={card.lastFinishedService.date}
              prefillServiceKm={card.lastFinishedService.odometerKm}
              today={card.today}
              requireLastServiceKm={spareRequireLastServiceMileage()}
            />
          ) : <p className="muted">Job card clerk or supervisor writes the inspection report and finishes this job card.</p>}
        </section>
      ) : null}

      {card.status !== "CLOSED" && step !== 2 ? (
        <section className="section">
          <h2>Parts and old part returned</h2>
          {pdfParts.billed.map((line) => (
            <p key={line.id}>{line.name} · {line.code} · {line.qty} · KES {line.unitPriceKes.toLocaleString("en-KE")} · {spareJobOldPartStatus(line)}{line.handedOverAt ? " · Handed over" : " · Approved"}</p>
          ))}
          {pdfParts.billed.length ? <p><b>Total KES {spareJobPdfTotal(card.lines).toLocaleString("en-KE")}</b></p> : <p className="muted">No approved parts yet.</p>}
          {pendingLines.map((line) => (
            <p key={line.id}>{line.name} · {line.code} · {line.qty} · waiting for approval</p>
          ))}
          {pdfParts.rejected.length ? (
            <>
              <p className="muted">Rejected requests</p>
              {pdfParts.rejected.map((line) => (
                <p key={line.id} className="muted">{line.name} · {line.code} · {line.qty} · rejected</p>
              ))}
            </>
          ) : null}
        </section>
      ) : null}

      {card.status !== "CLOSED" && step === 2 && pdfParts.rejected.length ? (
        <section className="section">
          <p className="muted">Rejected requests</p>
          {pdfParts.rejected.map((line) => (
            <p key={line.id} className="muted">{line.name} · {line.code} · {line.qty} · rejected</p>
          ))}
        </section>
      ) : null}

      {card.status === "CLOSED" ? (
        <section className="section">
          <p className="flash good">Closed</p>
          <p>Opened by {card.openedByName} · {formatNairobiDateTime(card.openedAt)}</p>
          {card.approvedByName ? <p>Approved by {card.approvedByName} · {card.approvedAt ? formatNairobiDateTime(card.approvedAt) : ""}</p> : null}
          {card.closedByName ? <p>Closed by {card.closedByName} · {card.closedAt ? formatNairobiDateTime(card.closedAt) : ""}</p> : null}
          {card.sameOpenerCloser ? <p className="flash bad">Same person opened and closed this job card.</p> : null}
          <h2>Parts and old part returned</h2>
          {pdfParts.billed.map((line) => (
            <p key={line.id}>{line.name} · {line.code} · {line.qty} · KES {line.unitPriceKes.toLocaleString("en-KE")} · {spareJobOldPartStatus(line)}{line.handedOverAt ? " · Handed over" : ""}</p>
          ))}
          {pdfParts.billed.length ? <p><b>Total KES {spareJobPdfTotal(card.lines).toLocaleString("en-KE")}</b></p> : <p className="muted">No approved parts.</p>}
          {pdfParts.rejected.length ? (
            <>
              <p className="muted">Rejected requests</p>
              {pdfParts.rejected.map((line) => (
                <p key={line.id} className="muted">{line.name} · {line.code} · {line.qty} · rejected</p>
              ))}
            </>
          ) : null}
          {card.pendingChange ? <p className="flash bad">Change requested, waiting for Super Admin</p> : (
            <details className="spare-more">
              <summary>Request a change</summary>
              <form className="spares-form" action="/api/spares/jobs" method="post">
                <input type="hidden" name="action" value="change-request" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <label className="field">Change reason
                  <input name="reason" required />
                </label>
                <SubmitButton className="btn secondary">Request change</SubmitButton>
              </form>
            </details>
          )}
        </section>
      ) : (
        <details className="spare-more">
          <summary>Card details</summary>
          <p>Driver {card.driverName} · {card.driverPhone}</p>
          <p>Odometer {card.odometerKm.toLocaleString("en-KE")} km · Trailer {card.trailerNo || "—"}</p>
          <p>{card.complaint}</p>
          <p>Opened by {card.openedByName} · {formatNairobiDateTime(card.openedAt)}</p>
          {card.approvedByName ? <p>Approved by {card.approvedByName} · {card.approvedAt ? formatNairobiDateTime(card.approvedAt) : ""}</p> : null}
          {card.stepEvents.map((event) => (
            <p key={event.id}>{event.action} · {event.userName} · {formatNairobiDateTime(event.at)}</p>
          ))}
        </details>
      )}

      <p className="spare-job-links">
        <SparePrintButton href={blank} />
        <DocLink href={pdf} name={pdfName}>Share PDF</DocLink>
        <a href="/spares/jobs/theft">Anti-theft report</a>
      </p>
      {card.status !== "CLOSED" ? (
        <details className="spare-more">
          <summary>Paper signatures</summary>
          <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
            <input type="hidden" name="action" value="paper-all" />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="jobCardId" value={card.id} />
            <label className="field">Photo of signed paper
              <input className="spare-job-camera" name="paper" type="file" accept="image/*" capture="environment" required />
            </label>
            <SubmitButton className="btn secondary">Upload paper for missing signatures</SubmitButton>
          </form>
          {paperWaiting && card.canApprove ? (
            <form action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="confirm-paper" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <SubmitButton className="btn">Confirm paper upload matches</SubmitButton>
            </form>
          ) : null}
          {card.signatures.filter((sig) => sig.paper).map((sig) => (
            <p key={sig.id}>{SPARE_JOB_SIGNATURES.find((row) => row.role === sig.role)?.label}: {SPARE_SIGNED_ON_PAPER}{sig.paperConfirmed ? " · confirmed" : " · waiting Spares manager"}</p>
          ))}
        </details>
      ) : null}
    </>
  );
}
