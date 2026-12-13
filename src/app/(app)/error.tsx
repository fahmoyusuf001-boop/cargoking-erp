"use client";

import { useEffect } from "react";
import Link from "next/link";

/** Keeps the office shell. A broken page shows this instead of blanking the app. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error.digest ? `digest: ${error.digest}` : "page error", error);
  }, [error]);
  return (
    <section className="section">
      <h1>This page hit a problem</h1>
      <p>The rest of the office is still open. Try the page again, or go back to the dashboard.</p>
      {error.digest ? <p className="muted">Reference {error.digest}</p> : null}
      <div className="row">
        <button className="btn" type="button" onClick={() => reset()}>Try again</button>
        <Link className="btn secondary" href="/">Dashboard</Link>
      </div>
    </section>
  );
}
