"use client";

import { useRef, useState } from "react";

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
  const [needsReason, setNeedsReason] = useState(false);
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
          const decision = `${submitter?.value || ""} ${submitter?.textContent || ""}`.toLowerCase();
          const rejecting = /reject|delete|erase/.test(decision);
          setNeedsReason(rejecting);
          setPrompt(
            rejecting
              ? `Are you sure you want to reject ${subject}?`
              : `Are you sure you want to continue for ${subject}?`,
          );
          setError("");
          setOpen(true);
        }}
      >
        {children}
        <input ref={reasonRef} type="hidden" name="reason" value={reason} />
      </form>
      {open ? (
        <div className="modal-back" role="presentation">
          <div className="modal" role="dialog" aria-modal="true">
            <p>{prompt}</p>
            {needsReason ? (
              <label className="field">Reason
                <textarea value={reason} onChange={(event) => setReason(event.target.value)} required />
              </label>
            ) : null}
            {error ? <p className="field-error">{error}</p> : null}
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
              <button
                className="btn"
                type="button"
                onClick={() => {
                  if (needsReason && !reason.trim()) {
                    setError("A reason is required");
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
                Confirm
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
