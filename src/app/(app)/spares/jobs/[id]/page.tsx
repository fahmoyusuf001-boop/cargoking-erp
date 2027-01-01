import { redirect } from "next/navigation";
import { canSeeSpares } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { SPARE_JOB_SIGNATURES, SPARE_JOB_STEPS, SPARE_SIGNED_ON_PAPER, spareJobActorLine, spareJobNextLine } from "@/lib/spares-jobs";
import { getCurrentUser } from "@/lib/session";
import { spareJobCardDetail } from "@/server/spares-jobs";
import { spareLookups } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareSignPad } from "@/components/spare-sign-pad";
import { SparePrintButton } from "@/components/spare-print-button";
import { DocLink } from "@/components/file-link";
import { SparePartSearch } from "@/components/spare-part-search";

export default async function SpareJobCardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user)) redirect("/spares");
  const { id } = await params;
  const query = await searchParams;
  const card = await spareJobCardDetail(user, id);
  const lookups = await spareLookups();
  const step = card.step;
  const title = SPARE_JOB_STEPS.find((row) => row.step === step)?.title || "Job card";
  const pdf = `/api/spares/jobs/pdf?id=${card.id}`;
  const blank = `/api/spares/jobs/pdf?id=${card.id}&blank=1`;
  const back = `/spares/jobs/${card.id}`;
  const paperWaiting = card.signatures.some((sig) => sig.paper && !sig.paperConfirmed);

  return (
    <>
      <SparesNav user={user} title={card.number} />
      <SparesFlash ok={query.ok} error={query.error} />
      <div className="spare-job-progress" aria-label={`Step ${Math.min(step, 7)} of 7`}><span style={{ width: `${Math.min(step, 7) / 7 * 100}%` }} /></div>
      <p className="spare-job-step">Step {Math.min(step, 7)} of 7 · {title}</p>
      <p className="spare-job-next">{spareJobNextLine(step)}</p>
      <p className="muted">Who acts now: {spareJobActorLine(step)}</p>
      {card.overdue ? <p className="flash bad">Open more than 3 days.</p> : null}
      {card.odometerWarn ? <p className="spares-repeat-warn">Odometer jumped more than 5,000 km since the last job card.</p> : null}
      <section className="section">
        <p><b>{card.plate}</b> · {card.ownerName}</p>
        <p>Driver {card.driverName} · {card.driverPhone}</p>
        <p>Odometer {card.odometerKm.toLocaleString("en-KE")} km · Trailer {card.trailerNo || "—"}</p>
        <p>{card.complaint}</p>
        <p>Opened by {card.openedByName} · {formatNairobiDateTime(card.openedAt)}</p>
        {card.approvedByName ? <p>Approved by {card.approvedByName} · {card.approvedAt ? formatNairobiDateTime(card.approvedAt) : ""}</p> : null}
        {card.closedByName ? <p>Closed by {card.closedByName} · {card.closedAt ? formatNairobiDateTime(card.closedAt) : ""}</p> : null}
        {card.sameOpenerCloser ? <p className="flash bad">Same person opened and closed this job card.</p> : null}
      </section>

      {step === 2 && card.status !== "CLOSED" ? (
        <form className="section spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
          <input type="hidden" name="action" value="sign" />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="jobCardId" value={card.id} />
          <input type="hidden" name="role" value="DRIVER_HANDOVER" />
          <input type="hidden" name="signerName" value={card.driverName} />
          <input type="hidden" name="signerPhone" value={card.driverPhone} />
          <p>Driver confirms the complaint.</p>
          <SpareSignPad />
          <button className="btn spares-big" type="submit">Save driver signature</button>
        </form>
      ) : null}

      {step === 3 && card.status !== "CLOSED" ? (
        <form className="section spares-form" action="/api/spares/jobs" method="post">
          <input type="hidden" name="action" value="work" />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="jobCardId" value={card.id} />
          <label className="field">Mechanic name
            <input name="mechanicName" required defaultValue={card.mechanicName} />
          </label>
          <label className="field">Mechanic phone
            <input name="mechanicPhone" required defaultValue={card.mechanicPhone} />
          </label>
          <label className="field">Findings
            <textarea name="findings" required rows={3} defaultValue={card.findings} />
          </label>
          <label className="field">Work done
            <textarea name="workDone" required rows={3} defaultValue={card.workDone} />
          </label>
          <button className="btn spares-big" type="submit">Save and continue</button>
        </form>
      ) : null}

      {step === 4 && card.status !== "CLOSED" ? (
        <section className="section spares-form">
          <h2>Parts</h2>
          {card.lines.map((line) => (
            <article key={line.id} className="spare-mobile-card">
              <p><b>{line.name}</b> · {line.code} · {line.qty} · KES {line.unitPriceKes.toLocaleString("en-KE")}</p>
              <p>{line.status}{line.oldPartReturned ? ` · Old part back ${line.oldPartQty}` : ""}{line.noOldPart ? ` · No old part: ${line.noOldPartReason}${line.noOldPartApproved ? " · approved" : " · waiting manager"}` : ""}</p>
              {line.hasOldPartPhoto ? <img className="spare-job-thumb" src={`/api/spares/jobs/file?old=${line.id}`} alt="Old part" /> : null}
              {!line.oldPartReturned && !(line.noOldPart && line.noOldPartReason) ? (
                <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
                  <input type="hidden" name="action" value="old-part" />
                  <input type="hidden" name="back" value={back} />
                  <input type="hidden" name="jobCardId" value={card.id} />
                  <input type="hidden" name="lineId" value={line.id} />
                  <label className="field">Old part qty
                    <input name="qty" inputMode="numeric" defaultValue={String(line.qty)} />
                  </label>
                  <label className="field">Old part photo
                    <input name="photo" type="file" accept="image/*" capture="environment" />
                  </label>
                  <button className="btn spares-big" type="submit">Old part returned</button>
                  <label className="spare-pending-check"><input type="checkbox" name="noOldPart" value="1" defaultChecked={line.consumable} /> No old part</label>
                  <label className="field">Reason if no old part
                    <input name="reason" defaultValue={line.consumable ? "Consumable" : ""} />
                  </label>
                  <button className="btn secondary" type="submit">Save no old part</button>
                </form>
              ) : null}
              {line.noOldPart && !line.noOldPartApproved && card.canApprove ? (
                <form action="/api/spares/jobs" method="post">
                  <input type="hidden" name="action" value="approve-no-old" />
                  <input type="hidden" name="back" value={back} />
                  <input type="hidden" name="jobCardId" value={card.id} />
                  <input type="hidden" name="lineId" value={line.id} />
                  <button className="btn" type="submit">Approve no old part</button>
                </form>
              ) : null}
            </article>
          ))}
          {card.canWork ? (
            <form className="spares-form" action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="request-part" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <SparePartSearch pickPart requirePrice />
              <label className="field">Part
                <select name="partId" required>
                  <option value="">Choose part</option>
                  {lookups.parts.map((part) => <option key={part.id} value={part.id} disabled={!part.hasApprovedPrice}>{part.name} · {part.code} · {part.qty} {part.unit}</option>)}
                </select>
              </label>
              <label className="field">Quantity
                <input name="qty" inputMode="numeric" required />
              </label>
              <button className="btn spares-big" type="submit">Request part</button>
            </form>
          ) : null}
          {card.lines.length === 0 ? (
            <form action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="no-parts" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <button className="btn secondary spares-big" type="submit">No parts needed</button>
            </form>
          ) : null}
        </section>
      ) : null}

      {step === 5 && card.status !== "CLOSED" ? (
        <section className="section">
          {(["MECHANIC", "SUPERVISOR"] as const).map((role) => {
            const done = card.signatures.find((sig) => sig.role === role);
            const label = SPARE_JOB_SIGNATURES.find((row) => row.role === role)?.label;
            if (done) return <p key={role}>{label}: {done.paper ? SPARE_SIGNED_ON_PAPER : done.signerName}</p>;
            return (
              <form key={role} className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
                <input type="hidden" name="action" value="sign" />
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="jobCardId" value={card.id} />
                <input type="hidden" name="role" value={role} />
                <h2>{label} signs</h2>
                <label className="field">Name
                  <input name="signerName" required defaultValue={role === "MECHANIC" ? card.mechanicName : card.supervisorName} />
                </label>
                <label className="field">Phone
                  <input name="signerPhone" required={role === "SUPERVISOR"} defaultValue={role === "MECHANIC" ? card.mechanicPhone : card.supervisorPhone} />
                </label>
                <SpareSignPad />
                <button className="btn spares-big" type="submit">Save {label} signature</button>
              </form>
            );
          })}
        </section>
      ) : null}

      {step === 6 && card.status !== "CLOSED" ? (
        <section className="section spares-form">
          {card.lines.map((line) => (
            <p key={line.id}>{line.name} · {line.code} · {line.qty} · {line.status}{line.noOldPart && !line.noOldPartApproved ? " · No old part waiting" : ""}</p>
          ))}
          {card.canApprove && card.lines.some((line) => line.status === "PENDING") ? (
            <form action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="approve-parts" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <button className="btn spares-big" type="submit">Approve parts</button>
            </form>
          ) : null}
          {card.canApprove && !card.signatures.some((sig) => sig.role === "SPARES_MANAGER") ? (
            <form className="spares-form" action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="sign" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <input type="hidden" name="role" value="SPARES_MANAGER" />
              <input type="hidden" name="signerName" value={user.name} />
              <p>AYG Spares Manager signs that parts were issued.</p>
              <SpareSignPad />
              <button className="btn spares-big" type="submit">Save manager signature</button>
            </form>
          ) : null}
          {!card.canApprove ? <p className="flash bad">Spares manager must approve parts and sign.</p> : null}
        </section>
      ) : null}

      {step === 7 && card.status !== "CLOSED" ? (
        <section className="section spares-form">
          <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
            <input type="hidden" name="action" value="after-photos" />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="jobCardId" value={card.id} />
            <label className="field">After photos
              <input name="photos" type="file" accept="image/*" capture="environment" multiple required />
            </label>
            <button className="btn secondary spares-big" type="submit">Save after photos</button>
          </form>
          {!card.signatures.some((sig) => sig.role === "DRIVER_COLLECTION") ? (
            <form className="spares-form" action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="sign" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <input type="hidden" name="role" value="DRIVER_COLLECTION" />
              <input type="hidden" name="signerName" value={card.driverName} />
              <input type="hidden" name="signerPhone" value={card.driverPhone} />
              <p>Driver confirms work done and truck received.</p>
              <SpareSignPad />
              <button className="btn spares-big" type="submit">Save driver collection</button>
            </form>
          ) : <p>Driver collection signed.</p>}
          {card.canClose ? (
            <form action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="close" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <button className="btn spares-big" type="submit">Close job card</button>
            </form>
          ) : <p className="muted">Only the Spares manager or admin can close this job card.</p>}
        </section>
      ) : null}

      {card.status === "CLOSED" ? (
        <section className="section">
          <p className="flash good">Closed</p>
          {card.pendingChange ? <p className="flash bad">Change requested, waiting for Super Admin</p> : (
            <form className="spares-form" action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="change-request" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <label className="field">Change reason
                <input name="reason" required />
              </label>
              <button className="btn secondary" type="submit">Request change</button>
            </form>
          )}
        </section>
      ) : null}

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
              <input name="paper" type="file" accept="image/*" capture="environment" required />
            </label>
            <button className="btn secondary" type="submit">Upload paper for missing signatures</button>
          </form>
          {paperWaiting && card.canApprove ? (
            <form action="/api/spares/jobs" method="post">
              <input type="hidden" name="action" value="confirm-paper" />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="jobCardId" value={card.id} />
              <button className="btn" type="submit">Confirm paper upload matches</button>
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
