"use client";

import { useRef, useState } from "react";
import { DepositFields, depositFormIssues } from "@/components/deposit-fields";
import { DocLink } from "@/components/file-link";
import { UploadSlot } from "@/components/upload-slot";
import { GUARANTEE_SLOT, doIssuedBlockers, doStatusIssues, type TelexAnswer } from "@/lib/office";
import type { DepositAnswer } from "@/lib/deposits";

export function DoStatusForm({
  blId,
  lodged,
  telex,
  telexBy,
  askedWho = "",
  followUpId = "",
  currentUserId,
  people,
  issued,
  doExpiry,
  guaranteeExpiry,
  guaranteeNumber = "",
  guaranteeDepot = "",
  hasGuarantee,
  stamps,
  files,
  readOnly = false,
  depositAnswer = "",
  depositShippingLine = "",
  depositAmount = "",
  depositCurrency = "USD",
  depositApprovedBy = "",
  depositPaidOn = "",
  today = "",
  hasDepositProof = false,
}: {
  blId: string;
  lodged: boolean;
  telex: TelexAnswer;
  telexBy: string;
  askedWho?: string;
  followUpId?: string;
  currentUserId: string;
  people: { id: string; name: string }[];
  issued: boolean;
  doExpiry: string;
  guaranteeExpiry: string;
  guaranteeNumber?: string;
  guaranteeDepot?: string;
  hasGuarantee: boolean;
  stamps: { lodged?: string; telex?: string; issued?: string };
  files: { id: string; fileName: string; version: number; superseded: boolean; slotKey: string; missingNote?: string | null }[];
  readOnly?: boolean;
  depositAnswer?: DepositAnswer;
  depositShippingLine?: string;
  depositAmount?: string;
  depositCurrency?: string;
  depositApprovedBy?: string;
  depositPaidOn?: string;
  today?: string;
  hasDepositProof?: boolean;
}) {
  const [answer, setAnswer] = useState<TelexAnswer>(telex);
  const [lodgedOn, setLodgedOn] = useState(lodged);
  const [depositChoice, setDepositChoice] = useState(depositAnswer);
  const [open, setOpen] = useState(issued && telex === "yes" && !(depositAnswer === "yes" && !hasDepositProof));
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState("");
  const [depositProof, setDepositProof] = useState(hasDepositProof);
  const formRef = useRef<HTMLFormElement>(null);
  const followDefault = followUpId || currentUserId;
  const lodgedLocked = answer !== "yes" && !lodgedOn;
  const issuedBlockers = doIssuedBlockers({ telex: answer, depositNeeded: depositChoice === "yes", hasDepositProof: depositProof });
  const issuedLocked = issuedBlockers.length > 0;
  if (readOnly) {
    return (
      <div className="grid">
        <p>Telex released: {telex === "yes" ? "Yes" : telex === "no" ? "No" : "Not answered"}</p>
        {telex === "yes" ? <p>Confirmed by {telexBy || "—"}</p> : null}
        {telex === "no" ? <p>Asked who? {askedWho || "—"}</p> : null}
        {stamps.telex ? <p className="muted">{stamps.telex}</p> : null}
        <p>Container deposit needed: {depositAnswer === "yes" ? "Yes" : depositAnswer === "no" ? "No" : "Not answered"}</p>
        <p>DO Lodged: {lodged ? "Yes" : "No"}</p>
        {stamps.lodged ? <p className="muted">{stamps.lodged}</p> : null}
        <p>DO Issued: {issued ? "Yes" : "No"}</p>
        <p>Guarantee number {guaranteeNumber || "—"} · Depot {guaranteeDepot || "—"}</p>
      </div>
    );
  }
  return (
    <form
      ref={formRef}
      action="/api/delivery/status"
      method="post"
      className="grid"
      noValidate
      onSubmit={(event) => {
        if (formRef.current?.dataset.ok === "1") return;
        event.preventDefault();
        const data = new FormData(formRef.current || undefined);
        const telexNow = String(data.get("telexAnswer") || "") as TelexAnswer;
        const issuedNow = data.get("issued") === "on";
        const issues = doStatusIssues({
          telex: telexNow === "yes" || telexNow === "no" ? telexNow : "",
          telexConfirmedBy: String(data.get("telexConfirmedBy") || ""),
          telexAskedWho: String(data.get("telexAskedWho") || ""),
          telexFollowUpId: String(data.get("telexFollowUpId") || ""),
          lodged: data.get("lodged") === "on",
          previouslyLodged: lodged,
          issued: issuedNow,
          doExpiry: String(data.get("doExpiry") || ""),
          guaranteeExpiry: String(data.get("guaranteeExpiry") || ""),
          hasGuarantee,
          depositNeeded: data.get("depositAnswer") === "yes",
          hasDepositProof: depositProof,
        });
        const depositIssues = depositFormIssues(data, depositProof, false);
        if (issues.length || depositIssues.length) {
          setError(issues[0] || depositIssues[0]);
          return;
        }
        setError("");
        setAsk(true);
      }}
    >
      <input type="hidden" name="blId" value={blId} />
      <fieldset className="choice">
        <legend>Telex released</legend>
        <label><input type="radio" name="telexAnswer" value="yes" checked={answer === "yes"} onChange={() => setAnswer("yes")} /> Yes</label>
        <label><input type="radio" name="telexAnswer" value="no" checked={answer === "no"} onChange={() => { setAnswer("no"); setOpen(false); if (!lodged) setLodgedOn(false); }} /> No</label>
      </fieldset>
      {answer === "yes" ? <label className="field">Confirmed by<input name="telexConfirmedBy" defaultValue={telexBy} required /></label> : null}
      {answer === "no" ? (
        <>
          <label className="field">Asked who?<input name="telexAskedWho" defaultValue={askedWho} required /></label>
          <label className="field">Who is following up
            <select name="telexFollowUpId" defaultValue={followDefault} required>
              <option value="">Choose a person</option>
              {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
        </>
      ) : null}
      {stamps.telex ? <p className="muted">{stamps.telex}</p> : null}
      <DepositFields
        blId={blId}
        answer={depositAnswer}
        shippingLine={depositShippingLine}
        amount={depositAmount}
        currency={depositCurrency}
        approvedBy={depositApprovedBy}
        paidOn={depositPaidOn}
        today={today}
        hasProof={hasDepositProof}
        proof={files.find((file) => file.slotKey === "depositproof" && !file.superseded && !file.missingNote) || null}
        proofHint="Upload the container deposit attachment before DO Issued."
        onAnswer={(next) => { setDepositChoice(next); if (next === "yes" && !depositProof) setOpen(false); }}
        onProof={setDepositProof}
      />
      <label><input type="checkbox" name="lodged" checked={lodgedOn} disabled={lodgedLocked} onChange={(event) => setLodgedOn(event.target.checked)} /> DO Lodged</label>
      {lodgedLocked ? <p className="muted">DO Lodged stays off until telex is Yes.</p> : null}
      {stamps.lodged ? <p className="muted">{stamps.lodged}</p> : null}
      <label><input type="checkbox" name="issued" checked={open && !issuedLocked} disabled={issuedLocked} onChange={(event) => setOpen(event.target.checked)} /> DO Issued</label>
      {issuedBlockers.map((line) => <p key={line} className="muted">{line}</p>)}
      {stamps.issued ? <p className="muted">{stamps.issued}</p> : null}
      <label className="field">Guarantee number<input name="guaranteeNumber" defaultValue={guaranteeNumber} /></label>
      <label className="field">Guarantee depot<input name="guaranteeDepot" defaultValue={guaranteeDepot} /></label>
      {open && !issuedLocked ? (
        <>
          <label className="field">DO Expiry Date<input type="date" name="doExpiry" required defaultValue={doExpiry} /></label>
          <label className="field">Guarantee Expiry Date<input type="date" name="guaranteeExpiry" required defaultValue={guaranteeExpiry} /></label>
          <UploadSlot blId={blId} slot={GUARANTEE_SLOT} label="Guarantee document (required)" back={`/delivery/${blId}?tab=status`} />
          {!hasGuarantee ? <p className="flash bad">Guarantee document is required</p> : null}
        </>
      ) : null}
      {files.filter((file) => file.slotKey === GUARANTEE_SLOT).map((file) => (
        <div key={file.id}>{file.missingNote ? <span className="warn">{file.missingNote}</span> : <DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink>} v{file.version}{file.superseded ? " replaced" : ""}</div>
      ))}
      {error ? <p className="flash bad" role="alert">{error}</p> : null}
      <button className="btn" type="submit">Save DO status</button>
      {ask ? (
        <div className="modal-back" role="presentation">
          <div className="modal" role="dialog" aria-modal="true">
            <p>Are you sure you want to save DO status for this file?</p>
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setAsk(false)}>Cancel</button>
              <button className="btn" type="button" onClick={() => { const form = formRef.current; if (!form) return; form.dataset.ok = "1"; setAsk(false); form.submit(); }}>Confirm</button>
            </div>
          </div>
        </div>
      ) : null}
    </form>
  );
}
