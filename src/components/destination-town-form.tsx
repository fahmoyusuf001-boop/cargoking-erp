"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DestinationCombo } from "@/components/destination-combo";
import { DESTINATION_NOT_LISTED, DESTINATION_REQUIRED, destinationChoiceIssue, listedDestination, normalizeTown } from "@/lib/office";

export function DestinationTownForm({ blId, initial, destinations }: { blId: string; initial: string; destinations: string[] }) {
  const router = useRouter();
  const [town, setTown] = useState(initial);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      className="form-grid"
      onSubmit={async (event) => {
        event.preventDefault();
        const problem = destinationChoiceIssue(town, destinations, initial);
        if (problem) {
          setError(problem);
          return;
        }
        setPending(true);
        setError("");
        const listed = listedDestination(town, destinations);
        const response = await fetch("/api/updates/destination", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ blId, finalDestinationTown: listed ? normalizeTown(listed) : town.trim() }),
        });
        const payload = (await response.json()) as { error?: string };
        setPending(false);
        if (!response.ok) {
          setError(payload.error || DESTINATION_NOT_LISTED);
          return;
        }
        router.refresh();
      }}
    >
      {error ? <p className="flash bad">{error}</p> : null}
      <label className="field">Final Destination Town *
        <DestinationCombo name="finalDestinationTown" towns={destinations} value={town} previous={initial} onChange={setTown} />
        {!town.trim() && error === DESTINATION_REQUIRED ? <span className="field-error">{DESTINATION_REQUIRED}</span> : null}
      </label>
      <button className="btn" disabled={pending} type="submit">{pending ? "Saving" : "Save Final Destination Town"}</button>
    </form>
  );
}
