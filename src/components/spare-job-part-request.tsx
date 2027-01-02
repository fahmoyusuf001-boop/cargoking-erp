"use client";

import { useState } from "react";
import { SparePartSearch } from "@/components/spare-part-search";
import { SubmitButton } from "@/components/submit-button";
import { SPARE_JOB_PART_ALREADY_PENDING, spareJobOldPartStatus, spareJobPendingPartLine } from "@/lib/spares-jobs";

export type SpareJobPendingPart = {
  id: string;
  partId: string;
  name: string;
  code: string;
  qty: number;
  status: string;
  oldPartReturned: boolean;
  oldPartQty?: number;
  noOldPart: boolean;
  noOldPartReason: string | null;
  noOldPartApproved?: boolean;
};

export function SpareJobPartRequest({
  jobCardId,
  back,
  pendingLines = [],
  hasLines = false,
}: {
  jobCardId: string;
  back: string;
  pendingLines?: SpareJobPendingPart[];
  hasLines?: boolean;
}) {
  const [part, setPart] = useState<{ id: string; code: string; name: string; category?: string; partType?: string } | null>(null);
  const [qty, setQty] = useState("1");
  const [adding, setAdding] = useState(!hasLines);
  const pending = part ? spareJobPendingPartLine(pendingLines, part.id) : null;

  if (hasLines && !adding) {
    return (
      <div className="spares-form">
        <p className="spare-tyre-question">Add another part?</p>
        <div className="spare-tyre-yesno">
          <button className="btn spares-big" type="button" onClick={() => setAdding(true)}>YES</button>
          <form action="/api/spares/jobs" method="post">
            <input type="hidden" name="action" value="parts-done" />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="jobCardId" value={jobCardId} />
            <SubmitButton className="btn secondary spares-big">NO</SubmitButton>
          </form>
        </div>
      </div>
    );
  }

  return (
    <form className="spares-form" action="/api/spares/jobs" method="post">
      <input type="hidden" name="action" value="request-part" />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="jobCardId" value={jobCardId} />
      <input type="hidden" name="partId" value={part?.id || ""} />
      <SparePartSearch pickPart requirePrice jobCardHints onPick={setPart} />
      {pending ? (
        <div className="flash bad" role="status">
          <p>{SPARE_JOB_PART_ALREADY_PENDING}</p>
          <p>{pending.name} · {pending.code} · qty {pending.qty} · {pending.status}</p>
          <p>{spareJobOldPartStatus(pending)}</p>
        </div>
      ) : (
        <>
          <label className="field">Quantity
            <input name="qty" inputMode="numeric" required value={qty} onChange={(event) => setQty(event.target.value)} />
          </label>
          <div className="spare-job-sticky"><SubmitButton className="btn spares-big">{hasLines ? "Add part" : "Next"}</SubmitButton></div>
        </>
      )}
    </form>
  );
}
