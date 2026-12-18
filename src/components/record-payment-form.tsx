"use client";

import { useRef, useState } from "react";
import { UploadSlot, type StoredUpload, type UploadHandle } from "@/components/upload-slot";
import { POP_SLOT } from "@/lib/office";

export function RecordPaymentForm({
  blId,
  currency,
  approved,
  hasPop,
  paidAt,
  existingPop,
  paymentId,
  slot = POP_SLOT,
  intro,
  submitLabel = "DO Paid",
}: {
  blId: string;
  currency: string;
  approved: number;
  hasPop: boolean;
  paidAt: string;
  existingPop?: StoredUpload | null;
  paymentId?: string;
  slot?: string;
  intro?: string;
  submitLabel?: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const uploadRef = useRef<UploadHandle>(null);
  const [error, setError] = useState("");
  const [proof, setProof] = useState<StoredUpload | null>(existingPop ?? null);
  const attached = Boolean(proof) || hasPop;

  return (
    <form
      ref={formRef}
      action="/api/delivery/paid"
      method="post"
      className="grid"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = formRef.current;
        if (!form) return;
        const data = new FormData(form);
        const saved = await uploadRef.current?.ready();
        if (!String(data.get("paidAmount") || "").trim() || !String(data.get("paidAt") || "")) {
          setError("Amount paid and the paid time are required");
          return;
        }
        if (!saved && !hasPop) {
          setError(uploadRef.current?.error() || "Proof of payment is required");
          return;
        }
        setError("");
        form.submit();
      }}
    >
      <input type="hidden" name="blId" value={blId} />
      {paymentId ? <input type="hidden" name="paymentId" value={paymentId} /> : null}
      <p>{intro || `Approved ${currency} ${approved.toLocaleString("en-KE")}. Choose the proof of payment. It uploads as soon as you pick it. Then press DO Paid and the file moves to D.O Status.`}</p>
      <label className="field">Amount paid ({currency})
        <input name="paidAmount" inputMode="decimal" required defaultValue={String(approved)} />
      </label>
      <label className="field">Paid at
        <input type="datetime-local" name="paidAt" required defaultValue={paidAt} />
      </label>
      <UploadSlot
        ref={uploadRef}
        blId={blId}
        slot={slot}
        label="Proof of payment (required)"
        initial={existingPop}
        onStored={setProof}
      />
      {!attached ? <p className="flash bad">Proof of payment is required</p> : null}
      {error ? <p className="flash bad" role="alert">{error}</p> : null}
      <button className="btn" type="submit">{submitLabel}</button>
    </form>
  );
}
