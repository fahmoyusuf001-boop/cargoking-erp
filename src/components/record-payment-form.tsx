"use client";

import { useRef, useState } from "react";
import { UploadSlot } from "@/components/upload-slot";
import { POP_SLOT } from "@/lib/office";

export function RecordPaymentForm({
  blId,
  currency,
  approved,
  hasPop,
  paidAt,
}: {
  blId: string;
  currency: string;
  approved: number;
  hasPop: boolean;
  paidAt: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
  return (
    <form
      ref={formRef}
      action="/api/delivery/paid"
      method="post"
      className="grid"
      onSubmit={(event) => {
        if (formRef.current?.dataset.ok === "1") return;
        event.preventDefault();
        const data = new FormData(formRef.current || undefined);
        if (!String(data.get("paidAmount") || "").trim() || !String(data.get("paidAt") || "") || !hasPop) {
          setError("Amount paid, the paid time, and proof of payment are required");
          return;
        }
        const form = formRef.current;
        if (!form) return;
        form.dataset.ok = "1";
        form.submit();
      }}
    >
      <input type="hidden" name="blId" value={blId} />
      <p>Approved {currency} {approved.toLocaleString("en-KE")}. Record what was actually paid. The file then moves to D.O Status.</p>
      <label className="field">Amount paid ({currency})
        <input name="paidAmount" inputMode="decimal" required defaultValue={String(approved)} />
      </label>
      <label className="field">Paid at
        <input type="datetime-local" name="paidAt" required defaultValue={paidAt} />
      </label>
      <UploadSlot blId={blId} slot={POP_SLOT} label="Proof of payment (required)" back={`/delivery/${blId}`} />
      {!hasPop ? <p className="flash bad">Proof of payment is required</p> : null}
      {error ? <p className="flash bad">{error}</p> : null}
      <button className="btn" type="submit">DO Paid</button>
    </form>
  );
}
