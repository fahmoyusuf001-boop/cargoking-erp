import { redirect } from "next/navigation";
import { canSeeSpareJobCardRequests, canSeeSpares } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { SPARE_JOB_SIGNATURES, SPARE_JOB_STEPS, SPARE_SIGNED_ON_PAPER, spareJobActorLine, spareJobNextLine, spareJobOldPartStatus, spareJobOldPartWaitingLine } from "@/lib/spares-jobs";
import { getCurrentUser } from "@/lib/session";
import { jobCardPeople, spareJobCardDetail } from "@/server/spares-jobs";
import { SpareJobPersonPick } from "@/components/spare-job-person-pick";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareSignPad } from "@/components/spare-sign-pad";
import { SparePrintButton } from "@/components/spare-print-button";
import { DocLink } from "@/components/file-link";
import { SpareJobPartRequest } from "@/components/spare-job-part-request";
import { SpareTyreFields } from "@/components/spare-tyre-fields";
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
  const title = SPARE_JOB_STEPS.find((row) => row.step === step)?.title || "Job card";
  const pdf = `/api/spares/jobs/pdf?id=${card.id}`;
  const blank = `/api/spares/jobs/pdf?id=${card.id}&blank=1`;
  const back = `/spares/jobs/${card.id}`;
  const paperWaiting = card.signatures.some((sig) => sig.paper && !sig.paperConfirmed);
  const waitingLine = spareJobOldPartWaitingLine(card.lines);
  const pendingLines = card.lines.filter((line) => line.status === "PENDING");
  const mechanicSigned = card.signatures.some((sig) => sig.role === "MECHANIC");
  const supervisorSigned = card.signatures.some((sig) => sig.role === "SUPERVISOR");
  const managerSigned = card.signatures.some((sig) => sig.role === "SPARES_MANAGER");
  const driverCollected = card.signatures.some((sig) => sig.role === "DRIVER_COLLECTION");
  const partsWaiting = card.lines.some((line) => line.status === "PENDING" || (line.noOldPart && !line.noOldPartApproved));
  const hasAfterPhoto = card.photos.some((photo) => photo.kind === "AFTER");

  return (
    <>
      <SpareJobDraftClear />
      <SparesNav user={user} title={card.number} />
      <SparesFlash ok={query.ok} error={query.error} />
      <div className="spare-job-progress" aria-label={`Step ${Math.min(step, 7)} of 7`}><span style={{ width: `${Math.min(step, 7) / 7 * 100}%` }} /></div>
      <p className="spare-job-step">Step {Math.min(step, 7)} of 7 · {title}</p>
      <p className="spare-job-next">{spareJobNextLine(step)}</p>
      <p className="muted">Who acts now: {spareJobActorLine(step)}</p>
      <p><b>{card.plate}</b> · {card.ownerName}</p>
      {card.overdue ? <p className="flash bad">Open more than 3 days.</p> : null}
      {card.odometerWarn && step <= 3 ? <p className="spares-repeat-warn">Odometer jumped more than 5,000 km since the last job card.</p> : null}

      {step === 2 && card.status !== "CLOSED" ? (
        <form className="section spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
          <input type="hidden" name="action" value="sign" />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="jobCardId" value={card.id} />
          <input type="hidden" name="role" value="DRIVER_HANDOVER" />
          <input type="hidden" name="signerName" value={card.driverName} />
          <input type="hidden" name="signerPhone" value={card.driverPhone} />
          <p>{card.driverName} confirms: {card.complaint}</p>
          {card.canWork ? (
            <>
              <SpareSignPad />
              <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
            </>
          ) : <p className="muted">Job card clerk collects this signature.</p>}
        </form>
      ) : null}

      {step === 3 && card.status !== "CLOSED" ? (
        card.canWork ? (
          <form className="section spares-form" action="/api/spares/jobs" method="post">
            <input type="hidden" name="action" value="work" />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="jobCardId" value={card.id} />
            <SpareJobPersonPick kind="MECHANIC" people={people} nameField="mechanicName" phoneField="mechanicPhone" defaultName={card.mechanicName} defaultPhone={card.mechanicPhone} nameLabel="Mechanic name" phoneLabel="Mechanic phone" phoneRequired />
            <label className="field">Findings
              <textarea name="findings" required rows={3} defaultValue={card.findings} />
            </label>
            <label className="field">Work done
              <textarea name="workDone" required rows={3} defaultValue={card.workDone} />
            </label>
            <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
          </form>
        ) : <p className="section muted">Job card clerk saves the mechanic findings and work.</p>
      ) : null}

      {query.parts === "1" && step !== 4 ? (
        <section className="section spares-form" id="parts">
          <h2>Parts</h2>
          {card.lines.filter((line) => line.status !== "REJECTED").map((line) => (
            <p key={line.id}>{line.name} · {line.code} · {line.qty} · {spareJobOldPartStatus(line)} · {line.handedOverAt ? "Handed over" : line.status === "PENDING" ? "Waiting approval" : line.status === "APPROVED" ? "Approved, ready to hand over" : line.status}</p>
          ))}
        </section>
      ) : null}

      {step === 4 && card.status !== "CLOSED" ? (
        <section className="section spares-form" id="parts">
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
                    {waitingLine.tyre ? (
                      <label className="field">Old tyre serial removed
                        <input name="oldTyreSerial" autoCapitalize="characters" />
                      </label>
                    ) : null}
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
                <p key={line.id}>{line.name} · {line.code} · {line.qty}{line.tyres?.length ? ` · ${line.tyres.map((tyre) => `${tyre.serial} ${tyre.position} ${tyre.condition}`).join(", ")}` : ""} · {spareJobOldPartStatus(line)}{line.oldTyreSerial ? ` · old serial ${line.oldTyreSerial}` : ""}{line.status === "PENDING" ? " · waiting for approval" : ""}</p>
              ))}
              {card.canWork ? (
                <>
                  <SpareJobPartRequest jobCardId={card.id} back={back} pendingLines={pendingLines} />
                  {card.lines.length === 0 ? (
                    <form className="spares-form" action="/api/spares/jobs" method="post">
                      <input type="hidden" name="action" value="no-parts" />
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="jobCardId" value={card.id} />
                      <SpareTyreFields />
                      <SubmitButton className="btn secondary spares-big">No parts needed</SubmitButton>
                    </form>
                  ) : (
                    <form className="spares-form" action="/api/spares/jobs" method="post">
                      <input type="hidden" name="action" value="parts-done" />
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="jobCardId" value={card.id} />
                      <SpareTyreFields />
                      <SubmitButton className="btn secondary spares-big">Parts done</SubmitButton>
                    </form>
                  )}
                </>
              ) : <p className="muted">Store clerk requests the parts.</p>}
            </>
          )}
        </section>
      ) : null}

      {step === 5 && card.status !== "CLOSED" ? (
        <section className="section">
          {pendingLines.map((line) => (
            <p key={line.id}>{line.name} · {line.code} · {line.qty} · {spareJobOldPartStatus(line)} · waiting for approval</p>
          ))}
          {!mechanicSigned ? (
            card.canWork ? (
              <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
                <input type="hidden" name="action" value="sign" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <input type="hidden" name="role" value="MECHANIC" />
                <SpareJobPersonPick kind="MECHANIC" people={people} nameField="signerName" phoneField="signerPhone" defaultName={card.mechanicName} defaultPhone={card.mechanicPhone} nameLabel="Mechanic name" phoneLabel="Mechanic phone" />
                <SpareSignPad />
                <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
              </form>
            ) : <p className="muted">Mechanic signs on the job card clerk phone.</p>
          ) : !supervisorSigned ? (
            card.canWork ? (
              <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
                <input type="hidden" name="action" value="sign" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <input type="hidden" name="role" value="SUPERVISOR" />
                <p>Mechanic signed.</p>
                <SpareJobPersonPick kind="SUPERVISOR" people={people} nameField="signerName" phoneField="signerPhone" defaultName={card.supervisorName} defaultPhone={card.supervisorPhone} nameLabel="Supervisor name" phoneLabel="Supervisor phone" phoneRequired />
                <SpareSignPad />
                <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
              </form>
            ) : <p className="muted">Supervisor signs on the job card clerk phone.</p>
          ) : null}
        </section>
      ) : null}

      {step === 6 && card.status !== "CLOSED" ? (
        <section className="section spares-form">
          {card.lines.filter((line) => line.status !== "REJECTED").map((line) => (
            <p key={line.id}>{line.name} · {line.code} · {line.qty} · {line.status} · {spareJobOldPartStatus(line)}{line.noOldPart && !line.noOldPartApproved ? " · no old part waiting" : ""}</p>
          ))}
          {card.issues.some((issue) => issue.tyreSerialHold && issue.status === "PENDING") ? <p className="flash bad">A tyre serial is already fitted on another truck. Approving confirms the manager OK.</p> : null}
          {card.canApprove && partsWaiting ? (
            <form action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="approve-parts" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
            </form>
          ) : null}
          {card.canApprove && !partsWaiting && !managerSigned ? (
            <form className="spares-form" action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="sign" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <input type="hidden" name="role" value="SPARES_MANAGER" />
              <input type="hidden" name="signerName" value={user.name} />
              <p>Sign that the parts were issued.</p>
              <SpareSignPad />
              <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
            </form>
          ) : null}
          {!card.canApprove ? <p className="flash bad">Spares manager must approve and sign.</p> : null}
        </section>
      ) : null}

      {step === 7 && card.status !== "CLOSED" ? (
        <section className="section spares-form">
          {!hasAfterPhoto ? (
            card.canWork ? (
              <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
                <input type="hidden" name="action" value="after-photos" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <label className="field">After photos
                  <input className="spare-job-camera" name="photos" type="file" accept="image/*" capture="environment" multiple required />
                </label>
                <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
              </form>
            ) : <p className="muted">Job card clerk adds the after photos.</p>
          ) : !driverCollected ? (
            card.canWork ? (
              <form className="spares-form" action="/api/spares/jobs" method="post">
                <input type="hidden" name="action" value="sign" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <input type="hidden" name="role" value="DRIVER_COLLECTION" />
                <input type="hidden" name="signerName" value={card.driverName} />
                <input type="hidden" name="signerPhone" value={card.driverPhone} />
                <p>{card.driverName} confirms the work and that the truck was received.</p>
                <SpareSignPad />
                <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
              </form>
            ) : <p className="muted">Driver signs on the job card clerk phone.</p>
          ) : (card.inspectionReport || "").trim().length < 20 ? (
            card.canClose ? (
              <form className="spares-form" action="/api/spares/jobs" method="post">
                <input type="hidden" name="action" value="inspection-report" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <label className="field">Inspection report
                  <textarea name="inspectionReport" required minLength={20} rows={4} defaultValue={card.inspectionReport} />
                </label>
                <SpareTyreFields />
                <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
              </form>
            ) : <p className="muted">Spares manager writes the inspection report and closes this job card.</p>
          ) : card.canClose ? (
            <form className="spares-form" action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="close" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <p>{card.inspectionReport}</p>
              <SpareTyreFields />
              <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Next</SubmitButton></div>
            </form>
          ) : <p className="muted">Spares manager closes this job card.</p>}
        </section>
      ) : null}

      {card.status === "CLOSED" ? (
        <section className="section">
          <p className="flash good">Closed</p>
          <p>Opened by {card.openedByName} · {formatNairobiDateTime(card.openedAt)}</p>
          {card.approvedByName ? <p>Approved by {card.approvedByName} · {card.approvedAt ? formatNairobiDateTime(card.approvedAt) : ""}</p> : null}
          {card.closedByName ? <p>Closed by {card.closedByName} · {card.closedAt ? formatNairobiDateTime(card.closedAt) : ""}</p> : null}
          {card.sameOpenerCloser ? <p className="flash bad">Same person opened and closed this job card.</p> : null}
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
        <DocLink href={pdf} name={`${card.number}.pdf`}>Share PDF</DocLink>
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
