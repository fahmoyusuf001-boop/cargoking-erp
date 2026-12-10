"use client";

import { useRef, useState } from "react";
import { confirmCopy, type ConfirmKind } from "@/lib/confirm-copy";

export function ConfirmForm({
  action,
  className,
  subject,
  children,
}: {
  action: string;
  className?: string;
  subject: string;
  children: React.ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const submitterRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [prompt, setPrompt] = useState("");
  const [reasonLabel, setReasonLabel] = useState<string | null>(null);
  const [confirmLabel, setConfirmLabel] = useState("Confirm");
  const [danger, setDanger] = useState(false);
  const [kind, setKind] = useState<ConfirmKind>("other");
  const [error, setError] = useState("");

  return (
    <>
      <form
        ref={formRef}
        action={action}
        method="post"
        className={className}
        onSubmit={(event) => {
          if (formRef.current?.dataset.ok === "1") return;
          event.preventDefault();
          const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          submitterRef.current = submitter;
          const copy = confirmCopy(`${submitter?.value || ""} ${submitter?.textContent || ""}`, subject);
          setKind(copy.kind);
          setPrompt(copy.prompt);
          setReasonLabel(copy.reasonLabel);
          setConfirmLabel(copy.confirmLabel);
          setDanger(copy.danger);
          setReason("");
          setError("");
          setOpen(true);
        }}
      >
        {children}
        <input ref={reasonRef} type="hidden" name="reason" value={reason} />
      </form>
      {open ? (
        <div className="modal-back" role="presentation">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
            <p id="confirm-title">{prompt}</p>
            {reasonLabel ? (
              <label className="field">{reasonLabel}
                <textarea value={reason} onChange={(event) => setReason(event.target.value)} required />
              </label>
            ) : null}
            {error ? <p className="field-error">{error}</p> : null}
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
              <button
                className={danger ? "btn danger" : "btn"}
                type="button"
                onClick={() => {
                  if (reasonLabel && !reason.trim()) {
                    setError(kind === "delete" ? "A reason for deleting is required" : "A reason is required");
                    return;
                  }
                  if (reasonRef.current) reasonRef.current.value = reason.trim();
                  const form = formRef.current;
                  if (!form) return;
                  form.dataset.ok = "1";
                  setOpen(false);
                  form.requestSubmit(submitterRef.current || undefined);
                }}
              >
                {confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
