"use client";

import { useState } from "react";
import { DocLink } from "@/components/file-link";
import { UploadSlot } from "@/components/upload-slot";
import { DEPOSIT_CURRENCIES, DEPOSIT_PROOF_SLOT, depositStatusIssues, type DepositAnswer } from "@/lib/deposits";

export function DepositFields({
  blId,
  answer,
  shippingLine,
  amount,
  currency,
  approvedBy,
  paidOn,
  today,
  hasProof,
  proof,
  readOnly = false,
  onProof,
  onAnswer,
  proofHint,
}: {
  blId: string;
  answer: DepositAnswer;
  shippingLine: string;
  amount: string;
  currency: string;
  approvedBy: string;
  paidOn: string;
  today: string;
  hasProof: boolean;
  proof?: { id: string; fileName: string } | null;
  readOnly?: boolean;
  onProof?: (ready: boolean) => void;
  onAnswer?: (answer: DepositAnswer) => void;
  proofHint?: string;
}) {
  const [choice, setChoice] = useState<DepositAnswer>(answer);
  const [proofReady, setProofReady] = useState(hasProof);
  if (readOnly) {
    return (
      <div>
        <p>Container deposit needed: {answer === "yes" ? "Yes" : answer === "no" ? "No" : "Not answered"}</p>
        {answer === "yes" ? <p>{shippingLine || "—"} · {currency} {amount || "—"} · approved by {approvedBy || "—"} · paid {paidOn || "—"}</p> : null}
        {proof ? <DocLink href={`/api/attachments/${proof.id}`}>{proof.fileName}</DocLink> : null}
      </div>
    );
  }
  return (
    <div className="grid">
      <fieldset className="choice">
        <legend>Container deposit needed</legend>
        <label><input type="radio" name="depositAnswer" value="yes" checked={choice === "yes"} onChange={() => { setChoice("yes"); onAnswer?.("yes"); }} /> Yes</label>
        <label><input type="radio" name="depositAnswer" value="no" checked={choice === "no"} onChange={() => { setChoice("no"); onAnswer?.("no"); }} /> No</label>
      </fieldset>
      {choice === "yes" ? (
        <>
          <label className="field">Shipping line name<input name="depositShippingLine" defaultValue={shippingLine} required /></label>
          <label className="field">Deposit amount<input name="depositAmount" inputMode="decimal" defaultValue={amount} required /></label>
          <label className="field">Currency
            <select name="depositCurrency" defaultValue={currency || "USD"} required>
              {DEPOSIT_CURRENCIES.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">Approved by<input name="depositApprovedBy" defaultValue={approvedBy} required /></label>
          <label className="field">Date paid<input type="date" name="depositPaidOn" defaultValue={paidOn || today} required /></label>
          <UploadSlot blId={blId} slot={DEPOSIT_PROOF_SLOT} label="Proof of deposit paid (required)" initial={proof} onStored={() => { setProofReady(true); onProof?.(true); }} />
          {!proofReady ? <p className="flash bad">{proofHint || "Proof of deposit paid is required"}</p> : null}
        </>
      ) : null}
    </div>
  );
}

export function depositFormIssues(data: FormData, hasProof: boolean, requireProof = true): string[] {
  const answer = String(data.get("depositAnswer") || "") as DepositAnswer;
  return depositStatusIssues({
    answer: answer === "yes" || answer === "no" ? answer : "",
    shippingLine: String(data.get("depositShippingLine") || ""),
    amount: String(data.get("depositAmount") || ""),
    currency: String(data.get("depositCurrency") || ""),
    approvedBy: String(data.get("depositApprovedBy") || ""),
    paidOn: String(data.get("depositPaidOn") || ""),
    hasProof: answer === "yes" ? hasProof || Boolean(data.get("depositProofReady")) : true,
    requireProof,
  });
}
