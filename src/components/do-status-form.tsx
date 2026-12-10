"use client";

import { useRef, useState } from "react";
import { UploadSlot } from "@/components/upload-slot";
import { GUARANTEE_SLOT, POP_SLOT } from "@/lib/office";

export function DoStatusForm({
  blId,
  paid,
  lodged,
  telex,
  telexBy,
  issued,
  doExpiry,
  guaranteeExpiry,
  hasGuarantee,
  hasPop,
  paidAt,
  stamps,
  files,
}: {
  blId: string;
  paid: boolean;
  lodged: boolean;
  telex: boolean;
  telexBy: string;
  issued: boolean;
  doExpiry: string;
  guaranteeExpiry: string;
  hasGuarantee: boolean;
  hasPop: boolean;
  paidAt: string;
  stamps: { paid?: string; lodged?: string; telex?: string; issued?: string };
  files: { id: string; fileName: string; version: number; superseded: boolean; slotKey: string; missingNote?: string | null }[];
}) {
  const [open, setOpen] = useState(issued);
  const [paidOn, setPaidOn] = useState(paid);
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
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
        const paidNow = data.get("paid") === "on";
        if (paidNow && (!String(data.get("paidAt") || "") || !hasPop)) {
          setError("Proof of payment and the paid time are required");
          return;
        }
        const issuedNow = data.get("issued") === "on";
        if (issuedNow && (!String(data.get("doExpiry") || "") || !String(data.get("guaranteeExpiry") || ""))) {
          setError("DO Expiry Date and Guarantee Expiry Date are required");
          return;
        }
        setError("");
        setAsk(true);
      }}
    >
      <input type="hidden" name="blId" value={blId} />
      <label><input type="checkbox" name="paid" defaultChecked={paid} onChange={(event) => setPaidOn(event.target.checked)} /> DO Paid</label>
      {paidOn ? (
        <>
          <label className="field">Paid at<input type="datetime-local" name="paidAt" required defaultValue={paidAt} /></label>
          <UploadSlot blId={blId} slot={POP_SLOT} label="Proof of payment (required)" back={`/delivery/${blId}?tab=status`} />
          {!hasPop ? <p className="flash bad">Proof of payment is required before DO Paid can be saved</p> : null}
        </>
      ) : null}
      {stamps.paid ? <p className="muted">{stamps.paid}</p> : null}
      {files.filter((file) => file.slotKey === POP_SLOT && !file.superseded).map((file) => (
        <div key={file.id}>{file.missingNote ? <span className="warn">{file.missingNote}</span> : <a href={`/api/attachments/${file.id}`}>{file.fileName}</a>}</div>
      ))}
      <label><input type="checkbox" name="lodged" defaultChecked={lodged} /> DO Lodged</label>
      {stamps.lodged ? <p className="muted">{stamps.lodged}</p> : null}
      <label><input type="checkbox" name="telexConfirmed" defaultChecked={telex} /> Telex Released</label>
      <label className="field">Confirmed by<input name="telexConfirmedBy" defaultValue={telexBy} /></label>
      {stamps.telex ? <p className="muted">{stamps.telex}</p> : null}
      <label><input type="checkbox" name="issued" defaultChecked={issued} onChange={(event) => setOpen(event.target.checked)} /> DO Issued</label>
      {stamps.issued ? <p className="muted">{stamps.issued}</p> : null}
      {open ? (
        <>
          <label className="field">DO Expiry Date<input type="date" name="doExpiry" required defaultValue={doExpiry} /></label>
          <label className="field">Guarantee Expiry Date<input type="date" name="guaranteeExpiry" required defaultValue={guaranteeExpiry} /></label>
          <UploadSlot blId={blId} slot={GUARANTEE_SLOT} label="Guarantee document (required)" back={`/delivery/${blId}?tab=status`} />
          {!hasGuarantee ? <p className="flash bad">Guarantee document is required</p> : null}
        </>
      ) : null}
      {files.filter((file) => file.slotKey === GUARANTEE_SLOT).map((file) => (
        <div key={file.id}>{file.missingNote ? <span className="warn">{file.missingNote}</span> : <a href={`/api/attachments/${file.id}`}>{file.fileName}</a>} v{file.version}{file.superseded ? " replaced" : ""}</div>
      ))}
      {error ? <p className="flash bad" role="alert">{error}</p> : null}
      <button className="btn" type="submit">Save DO status</button>
      {ask ? (
        <div className="modal-back" role="presentation">
          <div className="modal" role="dialog" aria-modal="true">
            <p>Are you sure you want to save DO status for this file?</p>
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setAsk(false)}>Cancel</button>
              <button className="btn" type="button" onClick={() => { formRef.current!.dataset.ok = "1"; setAsk(false); formRef.current!.requestSubmit(); }}>Confirm</button>
            </div>
          </div>
        </div>
      ) : null}
    </form>
  );
}
