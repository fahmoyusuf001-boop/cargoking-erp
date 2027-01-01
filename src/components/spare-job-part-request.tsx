"use client";

import { useState } from "react";
import { SparePartSearch } from "@/components/spare-part-search";
import { SpareTyreFields } from "@/components/spare-tyre-fields";
import { spareNeedsTyreSerial } from "@/lib/tyres";

export function SpareJobPartRequest({ jobCardId, back }: { jobCardId: string; back: string }) {
  const [part, setPart] = useState<{ id: string; code: string; name: string; category?: string; partType?: string } | null>(null);
  const [qty, setQty] = useState("1");
  const tyre = part ? spareNeedsTyreSerial(part) : false;
  return (
    <form className="spares-form" action="/api/spares/jobs" method="post">
      <input type="hidden" name="action" value="request-part" />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="jobCardId" value={jobCardId} />
      <input type="hidden" name="partId" value={part?.id || ""} />
      <SparePartSearch pickPart requirePrice jobCardHints onPick={setPart} />
      <label className="field">Quantity
        <input name="qty" inputMode="numeric" required value={qty} onChange={(event) => setQty(event.target.value)} />
      </label>
      <SpareTyreFields qty={tyre ? Number(qty) || 1 : 1} syncQty={tyre} />
      <div className="spare-job-sticky"><button className="btn spares-big" type="submit">Next</button></div>
    </form>
  );
}
