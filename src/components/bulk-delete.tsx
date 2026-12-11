"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";

export function SelectAll() {
  return (
    <input
      type="checkbox"
      aria-label="Select all"
      onChange={(event) => {
        const on = event.target.checked;
        document.querySelectorAll<HTMLInputElement>("input.bulk-file").forEach((box) => {
          box.checked = on;
        });
      }}
    />
  );
}

export function BulkDeleteForm({ mode, back, children }: { mode: "erase" | "request"; back: string; children: React.ReactNode }) {
  const formRef = useRef<HTMLFormElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  return (
    <>
      <form
        ref={formRef}
        action="/api/updates/bulk-delete"
        method="post"
        onSubmit={(event) => {
          if (formRef.current?.dataset.ok === "1") return;
          event.preventDefault();
          const selected = new FormData(formRef.current || undefined).getAll("blId").length;
          if (!selected) {
            setError("Select at least one file");
            return;
          }
          setCount(selected);
          setTyped("");
          setReason("");
          setError("");
          setOpen(true);
        }}
      >
        <input type="hidden" name="back" value={back} />
        <input ref={confirmRef} type="hidden" name="confirm" defaultValue="" />
        <input ref={reasonRef} type="hidden" name="reason" defaultValue="" />
        <div className="row bulk-bar">
          <button className={mode === "erase" ? "btn danger" : "btn"} type="submit">{mode === "erase" ? "Delete selected" : "Request delete"}</button>
          {error && !open ? <p className="flash bad">{error}</p> : null}
        </div>
        {children}
      </form>
      {open && typeof document !== "undefined" ? createPortal(
        <div className="modal-back" role="presentation">
          <div className="modal" role="dialog" aria-modal="true">
            <p>{mode === "erase" ? `Permanently delete ${count} file${count === 1 ? "" : "s"}? This cannot be undone.` : `Request deletion of ${count} file${count === 1 ? "" : "s"}? Nothing is deleted until a Super Admin approves.`}</p>
            {mode === "erase" ? (
              <label className="field">Type DELETE
                <input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
              </label>
            ) : (
              <label className="field">Reason (optional)
                <textarea value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
            )}
            {error ? <p className="flash bad">{error}</p> : null}
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
              <button
                className={mode === "erase" ? "btn danger" : "btn"}
                type="button"
                onClick={() => {
                  if (mode === "erase" && typed.trim() !== "DELETE") {
                    setError("Type DELETE to confirm");
                    return;
                  }
                  const form = formRef.current;
                  if (!form || !confirmRef.current || !reasonRef.current) return;
                  confirmRef.current.value = mode === "erase" ? "DELETE" : "";
                  reasonRef.current.value = reason.trim();
                  form.dataset.ok = "1";
                  setOpen(false);
                  form.submit();
                }}
              >
                {mode === "erase" ? "Delete selected" : "Request delete"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
