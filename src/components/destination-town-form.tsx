"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FINAL_DESTINATION_TOWNS, finalDestinationIssue, normalizeTown } from "@/lib/office";

export function DestinationTownForm({ blId, initial }: { blId: string; initial: string }) {
  const router = useRouter();
  const [town, setTown] = useState(initial);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      className="form-grid"
      onSubmit={async (event) => {
        event.preventDefault();
        const problem = finalDestinationIssue(town);
        if (problem) {
          setError(problem);
          return;
        }
        setPending(true);
        setError("");
        const response = await fetch("/api/updates/destination", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ blId, finalDestinationTown: normalizeTown(town) }),
        });
        const payload = (await response.json()) as { error?: string };
        setPending(false);
        if (!response.ok) {
          setError(payload.error || "Could not save");
          return;
        }
        router.refresh();
      }}
    >
      {error ? <p className="flash bad">{error}</p> : null}
      <label className="field">Final Destination Town
        <input name="finalDestinationTown" required list="correct-destination-towns" placeholder="e.g. ATHI RIVER, NAIROBI, MOMBASA" value={town} onChange={(event) => setTown(event.target.value.toUpperCase())} />
        <datalist id="correct-destination-towns">{FINAL_DESTINATION_TOWNS.map((item) => <option key={item} value={item} />)}</datalist>
      </label>
      <button className="btn" disabled={pending} type="submit">{pending ? "Saving" : "Save Final Destination Town"}</button>
    </form>
  );
}
