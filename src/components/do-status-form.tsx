"use client";

import { useRef, useState } from "react";
import { DocLink } from "@/components/file-link";
import { UploadSlot } from "@/components/upload-slot";
import { GUARANTEE_SLOT } from "@/lib/office";

export function DoStatusForm({
  blId,
  lodged,
  telex,
  telexBy,
  issued,
  doExpiry,
  guaranteeExpiry,
  guaranteeNumber = "",
  guaranteeDepot = "",
  hasGuarantee,
  stamps,
  files,
}: {
  blId: string;
  lodged: boolean;
  telex: boolean;
  telexBy: string;
  issued: boolean;
  doExpiry: string;
  guaranteeExpiry: string;
  guaranteeNumber?: string;
  guaranteeDepot?: string;
  hasGuarantee: boolean;
  stamps: { lodged?: string; telex?: string; issued?: string };
  files: { id: string; fileName: string; version: number; superseded: boolean; slotKey: string; missingNote?: string | null }[];
}) {
  const [open, setOpen] = useState(issued);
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
      <label><input type="checkbox" name="lodged" defaultChecked={lodged} /> DO Lodged</label>
      {stamps.lodged ? <p className="muted">{stamps.lodged}</p> : null}
      <label><input type="checkbox" name="telexConfirmed" defaultChecked={telex} /> Telex Released</label>
      <label className="field">Confirmed by<input name="telexConfirmedBy" defaultValue={telexBy} /></label>
      {stamps.telex ? <p className="muted">{stamps.telex}</p> : null}
      <label><input type="checkbox" name="issued" defaultChecked={issued} onChange={(event) => setOpen(event.target.checked)} /> DO Issued</label>
      {stamps.issued ? <p className="muted">{stamps.issued}</p> : null}
      <label className="field">Guarantee number<input name="guaranteeNumber" defaultValue={guaranteeNumber} /></label>
      <label className="field">Guarantee depot<input name="guaranteeDepot" defaultValue={guaranteeDepot} /></label>
      {open ? (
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
