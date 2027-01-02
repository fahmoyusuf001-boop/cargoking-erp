"use client";

import { useState } from "react";

export function PriceCheckButton({ comparisonId }: { comparisonId: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn secondary"
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await fetch("/api/customs/previous-values/price-check", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ comparisonId }),
          });
          window.location.reload();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Checking prices…" : "Check online prices"}
    </button>
  );
}
