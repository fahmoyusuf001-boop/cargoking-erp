"use client";

import { useMemo, useState } from "react";
import { SPARE_OUTSIDE_TRUCK, spareCustomerMatchesOwner, spareIsOutsideTruck } from "@/lib/spares";
import { spareNeedsTyreSerial } from "@/lib/tyres";
import { SpareRepeatWatch } from "@/components/spare-repeat-watch";
import { SparePartSearch } from "@/components/spare-part-search";
import { SpareTruckSearch, type SpareTruckChoice } from "@/components/spare-truck-search";
import { SpareBillToSearch, type SpareBillToChoice } from "@/components/spare-bill-to-search";
import { SpareTyreFields } from "@/components/spare-tyre-fields";

type PartOption = { id: string; name: string; code: string; category?: string; partType?: string; qty: number; unit: string; hasApprovedPrice: boolean };
type JobCardOption = { id: string; number: string; truckId: string; plate: string };

export function SpareIssueForm({
  customers,
  trucks,
  parts,
  jobCards = [],
}: {
  customers: SpareBillToChoice[];
  trucks: SpareTruckChoice[];
  parts: PartOption[];
  jobCards?: JobCardOption[];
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
  const defaultPay = outside ? "CASH" : "CREDIT";
  const payKey = useMemo(() => `${truck?.id || outsidePlate}-${outside ? "out" : "in"}`, [truck, outsidePlate, outside]);
  const selectedPart = parts.find((part) => part.id === partId) || null;
  const tyre = Boolean(selectedPart && kind !== "RETURN" && spareNeedsTyreSerial(selectedPart));

  function fillBillTo(owner: string, phone = "", name = "") {
    const match = customers.find((customer) => spareCustomerMatchesOwner(customer.name, owner) || customer.name.trim().toLowerCase() === owner.trim().toLowerCase())
      || customers.find((customer) => phone && (customer.phone || "").trim() === phone.trim())
      || customers.find((customer) => [owner, name].some((value) => value && customer.name.trim().toLowerCase() === value.trim().toLowerCase()));
    setBillTo(match || null);
  }

  return (
    <form className="section spares-form" action="/api/spares" method="post" data-spare-issue="">
      <SpareRepeatWatch />
      <input type="hidden" name="action" value="issue" />
      <input type="hidden" name="back" value="/spares/issue" />
      <SpareTruckSearch
        trucks={trucks}
        allowOutside
        onPick={(next, plate) => {
          setTruck(next);
          setOutsidePlate(plate);
          if (next) fillBillTo(next.ownerName || "");
          else setBillTo(null);
        }}
      />
      {truck ? <p>Owner / company: {truck.ownerName || "—"}</p> : null}
      {outside ? <p className="flash bad">{SPARE_OUTSIDE_TRUCK}</p> : null}
      {truck ? <input type="hidden" name="plate" value={truck.registration} /> : null}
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
      <SpareBillToSearch customers={customers} value={billTo} onChange={setBillTo} />
      {!outside && truck ? (
        <label className="field">Open job card
          <select name="jobCardId" required>
            <option value="">Choose open job card</option>
            {jobCards.filter((card) => card.truckId === truck.id).map((card) => (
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
      {tyre ? <SpareTyreFields qty={Number(qty) || 1} syncQty /> : null}
      <button className="btn spares-big" type="submit">Send for approval</button>
    </form>
  );
}
