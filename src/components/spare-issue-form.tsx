"use client";

import { useMemo, useState } from "react";
import { SPARE_OUTSIDE_TRUCK, spareIsOutsideTruck } from "@/lib/spares";
import { SpareRepeatWatch } from "@/components/spare-repeat-watch";
import { SparePartSearch } from "@/components/spare-part-search";

type TruckOption = { id: string; registration: string; ownerName?: string | null };
type PartOption = { id: string; name: string; code: string; qty: number; unit: string; hasApprovedPrice: boolean };
type CustomerOption = { id: string; name: string };
type JobCardOption = { id: string; number: string; truckId: string; plate: string };

export function SpareIssueForm({
  customers,
  trucks,
  parts,
  jobCards = [],
}: {
  customers: CustomerOption[];
  trucks: TruckOption[];
  parts: PartOption[];
  jobCards?: JobCardOption[];
}) {
  const [truckId, setTruckId] = useState("");
  const [plate, setPlate] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [kind, setKind] = useState("ISSUE");
  const selected = trucks.find((truck) => truck.id === truckId) || null;
  const typedPlate = !truckId;
  const shownOwner = typedPlate ? ownerName : (selected?.ownerName || "");
  const outside = spareIsOutsideTruck({ typedPlate, ownerName: shownOwner });
  const defaultPay = outside ? "CASH" : "CREDIT";
  const payKey = useMemo(() => `${truckId}-${outside ? "out" : "in"}`, [truckId, outside]);

  return (
    <form className="section spares-form" action="/api/spares" method="post" data-spare-issue="">
      <SpareRepeatWatch />
      <input type="hidden" name="action" value="issue" />
      <input type="hidden" name="back" value="/spares/issue" />
      <label className="field">Customer
        <select name="customerId" required>
          <option value="">Choose customer</option>
          {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
        </select>
      </label>
      <label className="field">Registered truck
        <select name="truckId" value={truckId} onChange={(event) => setTruckId(event.target.value)}>
          <option value="">Outside truck — type the plate</option>
          {trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration}</option>)}
        </select>
      </label>
      {selected ? <p>Owner / company: {selected.ownerName || "—"}</p> : null}
      {outside ? <p className="flash bad">{SPARE_OUTSIDE_TRUCK}</p> : null}
      <label className="field">Truck plate
        <input name="plate" value={plate} onChange={(event) => setPlate(event.target.value)} placeholder="Required for an outside truck" required={typedPlate} />
      </label>
      {typedPlate ? (
        <>
          <label className="field">Owner / company
            <input name="ownerName" value={ownerName} onChange={(event) => setOwnerName(event.target.value)} required />
          </label>
          <label className="field">Driver / owner name
            <input name="contactName" required />
          </label>
          <label className="field">Phone
            <input name="contactPhone" required />
          </label>
        </>
      ) : (
        <input type="hidden" name="ownerName" value={selected?.ownerName || ""} />
      )}
      {!outside ? (
        <label className="field">Open job card
          <select name="jobCardId" required>
            <option value="">Choose open job card</option>
            {jobCards.filter((card) => !truckId || card.truckId === truckId).map((card) => (
              <option key={card.id} value={card.id}>{card.number} · {card.plate}</option>
            ))}
          </select>
        </label>
      ) : null}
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
      {kind !== "SALE" && outside && !typedPlate ? (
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
      <SparePartSearch pickPart requirePrice />
      <label className="field">Part
        <select name="partId" required>
          <option value="">Choose part</option>
          {parts.map((part) => (
            <option key={part.id} value={part.id} disabled={!part.hasApprovedPrice}>
              {part.name} · {part.code} · {part.qty} {part.unit}{part.hasApprovedPrice ? "" : " · No price yet"}
            </option>
          ))}
        </select>
      </label>
      <label className="field">Quantity
        <input name="qty" inputMode="numeric" required />
      </label>
      <button className="btn spares-big" type="submit">Send for approval</button>
    </form>
  );
}
