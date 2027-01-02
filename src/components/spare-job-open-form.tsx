"use client";

import { useEffect, useMemo, useState } from "react";
import { SpareDriverSearch } from "@/components/spare-driver-search";
import { SpareTruckSearch } from "@/components/spare-truck-search";
import { SubmitButton } from "@/components/submit-button";

const DRAFT_KEY = "spare-job-open";

type TruckOption = { id: string; registration: string; ownerName: string; trailerNo: string; lastDriverName?: string; lastDriverPhone?: string; servicePending?: boolean };
type DriverOption = { id: string; name: string; phone: string | null };
type PersonOption = { kind: string; name: string; phone: string };
type OpenCard = { id: string; number: string; truckId: string; plate: string };

export function SpareJobOpenForm({
  trucks,
  drivers,
  people,
  openCards,
  initialTruckId = "",
}: {
  trucks: TruckOption[];
  drivers: DriverOption[];
  people: PersonOption[];
  openCards: OpenCard[];
  initialTruckId?: string;
}) {
  const [truckId, setTruckId] = useState(initialTruckId);
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [complaint, setComplaint] = useState("");
  const [draftReady, setDraftReady] = useState(false);
  const selected = trucks.find((truck) => truck.id === truckId) || null;
  const existing = openCards.find((card) => card.truckId === truckId) || null;
  const remembered = useMemo(() => people.filter((row) => row.kind === "DRIVER"), [people]);
  const driverChoices = useMemo(() => [...drivers, ...remembered], [drivers, remembered]);
  const initialTruck = trucks.find((truck) => truck.id === initialTruckId) || null;

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null") as null | {
        truckId?: string; driverName?: string; driverPhone?: string; complaint?: string;
      };
      if (!saved) {
        setDraftReady(true);
        return;
      }
      if (saved.truckId && !initialTruckId) setTruckId(saved.truckId);
      if (saved.driverName) setDriverName(saved.driverName);
      if (saved.driverPhone) setDriverPhone(saved.driverPhone);
      if (saved.complaint) setComplaint(saved.complaint);
    } catch {
      sessionStorage.removeItem(DRAFT_KEY);
    }
    setDraftReady(true);
  }, []);

  useEffect(() => {
    if (!draftReady) return;
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ truckId, driverName, driverPhone, complaint }));
  }, [draftReady, truckId, driverName, driverPhone, complaint]);

  const prefillName = driverName || selected?.lastDriverName || "";
  const prefillPhone = driverPhone || selected?.lastDriverPhone || "";

  return (
    <form className="section spares-form" action="/api/spares/jobs" method="post">
      <input type="hidden" name="action" value="open" />
      <input type="hidden" name="back" value="/spares/jobs/new" />
      <SpareTruckSearch
        trucks={trucks}
        initial={initialTruck}
        onPick={(truck) => {
          setTruckId(truck?.id || "");
          if (truck) {
            const full = trucks.find((row) => row.id === truck.id);
            if (full?.lastDriverName) {
              setDriverName(full.lastDriverName);
              setDriverPhone(full.lastDriverPhone || "");
            }
          }
        }}
      />
      {selected ? <p>Bill to: {selected.ownerName || "—"}</p> : null}
      {existing ? (
        <p className="flash bad">
          {existing.plate} already has an open job card.{" "}
          <a href={`/spares/jobs/${existing.id}`}>Open {existing.number}</a>
        </p>
      ) : null}
      <SpareDriverSearch
        key={`${truckId}-${prefillName}`}
        drivers={driverChoices}
        initialName={prefillName}
        initialPhone={prefillPhone}
      />
      <label className="field">Work description
        <textarea name="complaint" required rows={3} value={complaint} onChange={(event) => setComplaint(event.target.value)} />
      </label>
      <div className="spare-job-sticky">
        <SubmitButton className="btn spares-big" disabled={Boolean(existing)}>Next</SubmitButton>
      </div>
    </form>
  );
}
