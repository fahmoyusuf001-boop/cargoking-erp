"use client";

import { useMemo, useState } from "react";
import { SPARE_OUTSIDE_TRUCK, spareCustomerMatchesOwner, spareIsOutsideTruck } from "@/lib/spares";
import { SPARE_CK_NEXUS_USE_JOB_CARD, spareAlreadyRequestedOnJobCard } from "@/lib/spares-jobs";
import { spareNeedsTyreSerial } from "@/lib/tyres";
import { SpareRepeatWatch } from "@/components/spare-repeat-watch";
import { SparePartSearch } from "@/components/spare-part-search";
import { SpareTruckSearch, type SpareTruckChoice } from "@/components/spare-truck-search";
import { SpareBillToSearch, type SpareBillToChoice } from "@/components/spare-bill-to-search";
import { SpareTyreFields } from "@/components/spare-tyre-fields";
import { SubmitButton } from "@/components/submit-button";

type PartOption = { id: string; name: string; code: string; category?: string; partType?: string; qty: number; unit: string; hasApprovedPrice: boolean };
type JobCardOption = { id: string; number: string; truckId: string; plate: string };
type JobCardRequestHint = { truckId: string; plate: string; partId: string; jobCardId: string; jobCardNo: string; href: string };

export function SpareIssueForm({
  customers,
  trucks,
  parts,
  jobCards = [],
  jobCardRequests = [],
  canOpenJobCard = false,
}: {
  customers: SpareBillToChoice[];
  trucks: SpareTruckChoice[];
  parts: PartOption[];
  jobCards?: JobCardOption[];
  jobCardRequests?: JobCardRequestHint[];
  canOpenJobCard?: boolean;
}) {
  const [truck, setTruck] = useState<SpareTruckChoice | null>(null);
  const [outsidePlate, setOutsidePlate] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [billTo, setBillTo] = useState<SpareBillToChoice | null>(null);
  const [kind, setKind] = useState("ISSUE");
  const [partId, setPartId] = useState("");
  const [qty, setQty] = useState("");
  const typedPlate = !truck;
  const shownOwner = typedPlate ? ownerName : (truck?.ownerName || "");
  const outside = Boolean(truck || outsidePlate) && spareIsOutsideTruck({ typedPlate: Boolean(outsidePlate), ownerName: shownOwner });
  const insideFleet = Boolean(truck) && !outside;
  const openCard = truck ? jobCards.find((card) => card.truckId === truck.id) || null : null;
  const defaultPay = outside ? "CASH" : "CREDIT";
  const payKey = useMemo(() => `${truck?.id || outsidePlate}-${outside ? "out" : "in"}`, [truck, outsidePlate, outside]);
  const selectedPart = parts.find((part) => part.id === partId) || null;
  const tyre = Boolean(selectedPart && kind !== "RETURN" && spareNeedsTyreSerial(selectedPart));
  const alreadyRequested = kind !== "RETURN" && truck && partId
    ? jobCardRequests.find((row) => row.partId === partId && (row.truckId === truck.id || row.plate === truck.registration)) || null
    : null;

  function fillBillTo(owner: string, phone = "", name = "") {
    const match = customers.find((customer) => spareCustomerMatchesOwner(customer.name, owner) || customer.name.trim().toLowerCase() === owner.trim().toLowerCase())
      || customers.find((customer) => phone && (customer.phone || "").trim() === phone.trim())
      || customers.find((customer) => [owner, name].some((value) => value && customer.name.trim().toLowerCase() === value.trim().toLowerCase()));
    setBillTo(match || null);
  }

  return (
    <div className="section spares-form" data-spare-issue="">
      <SpareTruckSearch
        trucks={trucks}
        allowOutside
        onPick={(next, plate) => {
          setTruck(next);
          setOutsidePlate(plate);
          setPartId("");
          if (next) fillBillTo(next.ownerName || "");
          else setBillTo(null);
        }}
      />
      {truck ? <p>Owner / company: {truck.ownerName || "—"}</p> : null}
      {insideFleet ? (
        <div className="spare-job-card-gate">
          <p className="flash bad">{SPARE_CK_NEXUS_USE_JOB_CARD}</p>
          {openCard ? (
            <a className="btn spares-big" href={`/spares/jobs/${openCard.id}`}>Open {openCard.number}</a>
          ) : (
            <a className="btn spares-big" href={canOpenJobCard && truck ? `/spares/jobs/new?truck=${encodeURIComponent(truck.id)}` : "/spares/jobs"}>Open a job card</a>
          )}
        </div>
      ) : (
        <form className="spares-form" action="/api/spares" method="post">
          <SpareRepeatWatch />
          <input type="hidden" name="action" value="issue" />
          <input type="hidden" name="back" value="/spares/issue" />
          <input type="hidden" name="truckId" value={truck?.id || ""} />
          {truck ? <input type="hidden" name="plate" value={truck.registration} /> : null}
          {outsidePlate ? <input type="hidden" name="plate" value={outsidePlate} /> : null}
          {outsidePlate ? (
            <>
              <label className="field">Owner / company
                <input name="ownerName" value={ownerName} onChange={(event) => { setOwnerName(event.target.value); fillBillTo(event.target.value, contactPhone, contactName); }} required />
              </label>
              <label className="field">Driver / owner name
                <input name="contactName" value={contactName} onChange={(event) => { setContactName(event.target.value); fillBillTo(ownerName, contactPhone, event.target.value); }} required />
              </label>
              <label className="field">Phone
                <input name="contactPhone" value={contactPhone} onChange={(event) => { setContactPhone(event.target.value); fillBillTo(ownerName, event.target.value, contactName); }} required />
              </label>
            </>
          ) : (
            <input type="hidden" name="ownerName" value={truck?.ownerName || ""} />
          )}
          {outside ? <p className="flash bad">{SPARE_OUTSIDE_TRUCK}</p> : null}
          <SpareBillToSearch customers={customers} value={billTo} onChange={setBillTo} />
          <label className="field">Type
            <select name="kind" value={kind} onChange={(event) => setKind(event.target.value)}>
              <option value="ISSUE">Issue</option>
              <option value="SALE">Sale</option>
              <option value="RETURN">Return</option>
            </select>
          </label>
          <p className="muted">A sale is approved first. The clerk then chooses CASH, MPESA, or CREDIT on the invoice. The same part to the same truck inside the repeat window is held for a Spares manager or admin.</p>
          {kind !== "SALE" ? (
            <label className="field">Payment for an issue or return
              <select key={payKey} name="payMode" defaultValue={defaultPay}>
                <option value="CASH">Cash</option>
                <option value="MPESA">M-PESA</option>
                <option value="CREDIT">Credit — stays on the customer balance</option>
              </select>
            </label>
          ) : null}
          {kind !== "SALE" && outside && truck ? (
            <>
              <label className="field">Contact name for credit
                <input name="contactName" />
              </label>
              <label className="field">Contact phone for credit
                <input name="contactPhone" />
              </label>
            </>
          ) : null}
          {kind !== "SALE" && outside ? (
            <label className="field">Credit due date
              <input type="date" name="dueDate" />
            </label>
          ) : null}
          <SparePartSearch pickPart requirePrice onPick={(part) => setPartId(part?.id || "")} />
          <label className="field">Part
            <select name="partId" required value={partId} onChange={(event) => setPartId(event.target.value)}>
              <option value="">Choose part</option>
              {parts.map((part) => (
                <option key={part.id} value={part.id} disabled={!part.hasApprovedPrice}>
                  {part.name} · {part.code} · {part.qty} {part.unit}{part.hasApprovedPrice ? "" : " · No price yet"}
                </option>
              ))}
            </select>
          </label>
          <label className="field">Quantity
            <input name="qty" inputMode="numeric" required value={qty} onChange={(event) => setQty(event.target.value)} />
          </label>
          {alreadyRequested ? (
            <p className="flash bad" role="status">
              {spareAlreadyRequestedOnJobCard(alreadyRequested.jobCardNo)}{" "}
              <a href={alreadyRequested.href}>Open {alreadyRequested.jobCardNo}</a>
            </p>
          ) : null}
          {tyre && !alreadyRequested ? <SpareTyreFields qty={Number(qty) || 1} syncQty /> : null}
          {alreadyRequested ? null : <SubmitButton className="btn spares-big">Send for approval</SubmitButton>}
        </form>
      )}
    </div>
  );
}
