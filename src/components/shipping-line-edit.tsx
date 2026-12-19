"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ShippingLineEdit({
  blId,
  blNumber,
  name,
  derived,
  editable,
  amount,
}: {
  blId: string;
  blNumber: string;
  name: string;
  derived: string | null;
  editable: boolean;
  amount: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(name || derived || "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const shown = name || derived || "";
  return (
    <>
      <div className="row">
        <div>
          {shown || "—"}
          {derived && !name ? <small style={{ display: "block" }}>from BL</small> : null}
          {amount ? <small style={{ display: "block" }}>{amount}</small> : null}
        </div>
        {editable ? (
        <button className="icon-btn" type="button" aria-label={`Edit shipping line for ${blNumber}`} title="Edit shipping line" onClick={() => { setValue(name || derived || ""); setError(""); setOpen(true); }}>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        </button>
        ) : null}
      </div>
      {open ? (
        <div className="modal-back" role="presentation">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="line-title">
            <h2 id="line-title">Shipping line</h2>
            <p>{blNumber}</p>
            <label className="field">Line
              <input value={value} onChange={(event) => setValue(event.target.value)} placeholder="OOCL, MSC, Maersk" />
            </label>
            {derived && !name ? <p className="muted">Suggested from the BL prefix. Save it to keep that line.</p> : null}
            {error ? <p className="flash bad">{error}</p> : null}
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
              <button
                className="btn"
                type="button"
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  setError("");
                  const response = await fetch("/api/delivery/shipping-line", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ blId, name: value }),
                  });
                  const payload = (await response.json()) as { error?: string };
                  setPending(false);
                  if (!response.ok) {
                    setError(payload.error || "Could not save the shipping line");
                    return;
                  }
                  setOpen(false);
                  router.refresh();
                }}
              >{pending ? "Saving" : "Save line"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
