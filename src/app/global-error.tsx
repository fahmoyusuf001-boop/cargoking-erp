"use client";

import { useEffect } from "react";

/** Last resort when the root layout itself fails. The digest is logged for Render. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error.digest ? `digest: ${error.digest}` : "app error", error);
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "Segoe UI, sans-serif", padding: 24 }}>
        <h1>CargoKing hit a problem</h1>
        <p>Try again. If it keeps happening, the reference below is in the server log.</p>
        {error.digest ? <p>Reference {error.digest}</p> : null}
        <button type="button" onClick={() => reset()}>Try again</button>
      </body>
    </html>
  );
}
