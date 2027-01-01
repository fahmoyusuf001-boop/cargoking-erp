"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { OTHER_TRUCK_PLATE_MESSAGE, otherTruckPlateIssue, plateKey } from "@/lib/field-loading";
import { reservedTruckIssue, trucksForReservedContainer } from "@/lib/own-fleet-loads";
import { TWO_NAMES_MESSAGE, twoNameIssue } from "@/lib/truck-registry";
import { SimilarNameNotice, similarNameBlocksSave } from "@/components/similar-name-notice";

export function TruckPick({ index, trucks, initial, hideOwner, existingNames, canConfirmSimilar, reservedBy, allowedOwners, containerNumber }: { index: number; trucks: { id: string; plate: string; label: string; owner?: string; company?: string; ownerName?: string }[]; initial?: { mode: "registered" | "other"; plate: string; truckId: string; ownerName?: string }; hideOwner?: boolean; existingNames?: string[]; canConfirmSimilar?: boolean; reservedBy?: string; allowedOwners?: string[]; containerNumber?: string }) {
  const [loadedNames, setLoadedNames] = useState<string[]>(existingNames || []);
  const [loadedConfirm, setLoadedConfirm] = useState(Boolean(canConfirmSimilar));
  useEffect(() => {
    if (existingNames) return;
    let active = true;
    fetch("/api/transport/owner-names").then((response) => response.json()).then((body: { names?: string[]; canConfirmSimilar?: boolean }) => {
      if (!active) return;
      setLoadedNames(body.names || []);
      setLoadedConfirm(Boolean(body.canConfirmSimilar));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [existingNames]);
  const rootRef = useRef<HTMLDivElement>(null);
  const reserved = Boolean((reservedBy || "").trim());
  const visibleTrucks = trucksForReservedContainer(trucks, reserved, allowedOwners || []);
  const [mode, setMode] = useState<"registered" | "other">(reserved ? "registered" : (initial?.mode || "registered"));
  const [query, setQuery] = useState("");
  const [reserveError, setReserveError] = useState("");
  const initialTruck = initial?.mode === "registered" ? visibleTrucks.find((truck) => truck.id === initial.truckId || plateKey(truck.plate) === plateKey(initial.plate)) : null;
  const [picked, setPicked] = useState<{ id: string; plate: string; owner?: string; company?: string; ownerName?: string } | null>(initialTruck ? { id: initialTruck.id, plate: initialTruck.plate, owner: initialTruck.owner, company: initialTruck.company, ownerName: initialTruck.ownerName } : initial?.mode === "registered" && initial.plate && !reserved ? { id: initial.truckId, plate: initial.plate } : null);
  const matches = useMemo(() => {
    const key = plateKey(query);
    if (!key) return [];
    return visibleTrucks.filter((truck) => plateKey(truck.plate).includes(key) || truck.label.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8);
  }, [query, visibleTrucks]);
  useEffect(() => {
    if (!reserved) return;
    const form = rootRef.current?.closest("form");
    if (!form) return;
    const block = (event: Event) => {
      const issue = reservedTruckIssue({
        containerNumber,
        reservedByName: reservedBy,
        ownerName: picked?.ownerName,
        otherTruck: mode === "other" || !picked,
        allowedOwners,
      });
      if (!issue) {
        setReserveError("");
        return;
      }
      event.preventDefault();
      setReserveError(issue);
    };
    form.addEventListener("submit", block);
    return () => form.removeEventListener("submit", block);
  }, [reserved, reservedBy, allowedOwners, containerNumber, picked, mode, index]);

  return (
    <div ref={rootRef}>
      <input type="hidden" name={`truckMode_${index}`} value={mode} />
      {reserved ? <p className="muted">Reserved for CK trucks by {reservedBy}</p> : null}
      {reserveError ? <p className="flash bad" role="alert">{reserveError}</p> : null}
      {reserved ? null : (
      <div className="row" role="group" aria-label="Truck source">
        <button className={mode === "registered" ? "btn tiny" : "btn secondary tiny"} type="button" onClick={() => setMode("registered")}>Registered truck</button>
        <button className={mode === "other" ? "btn tiny" : "btn secondary tiny"} type="button" onClick={() => setMode("other")}>Other truck</button>
      </div>
      )}
      {mode === "registered" ? (
        <>
          <input type="hidden" name={`truck_${index}`} value={picked?.plate || ""} />
          <input type="hidden" name={`truckId_${index}`} value={picked?.id || ""} />
          {picked ? (
            <>
              <p>Selected <b>{picked.plate}</b> <button className="btn secondary tiny" type="button" onClick={() => { setPicked(null); setQuery(""); }}>Change</button></p>
              <p className="muted">Owner {picked.owner || "from the registered truck"}{picked.company ? ` · Company ${picked.company}` : ""}. This stays fixed unless Admin changes the truck.</p>
            </>
          ) : (
            <>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by plate" autoCapitalize="characters" aria-label="Search registered trucks by plate" />
              {query.trim() ? (
                matches.length ? (
                  <div className="row">
                    {matches.map((truck) => (
                      <button key={truck.id} className="btn secondary tiny" type="button" onClick={() => { setPicked({ id: truck.id, plate: truck.plate, owner: truck.owner, company: truck.company, ownerName: truck.ownerName }); setQuery(truck.plate); setReserveError(""); }}>
                        {truck.plate}{truck.label ? ` · ${truck.label}` : ""}
                      </button>
                    ))}
                  </div>
                ) : <p className="muted">{reserved ? "No allowed CK truck matches that plate." : "No registered truck matches. Use Other truck for a plate that is not on the fleet."}</p>
              ) : <p className="muted">Pick a truck from the fleet. A typed plate that is not registered will not be saved.</p>}
            </>
          )}
        </>
      ) : (
        <OtherTruckFields index={index} initialPlate={initial?.mode === "other" ? initial.plate : ""} initialOwner={initial?.ownerName || ""} hideOwner={hideOwner} registeredPlates={trucks.map((truck) => truck.plate)} existingNames={existingNames || loadedNames} canConfirmSimilar={canConfirmSimilar ?? loadedConfirm} />
      )}
    </div>
  );
}

function plateMessage(value: string): string {
  if (!value.trim()) return "Truck plate is required";
  return otherTruckPlateIssue(value) || "";
}

function OtherTruckFields({ index, initialPlate = "", initialOwner = "", hideOwner, registeredPlates = [], existingNames = [], canConfirmSimilar = false }: { index: number; initialPlate?: string; initialOwner?: string; hideOwner?: boolean; registeredPlates?: string[]; existingNames?: string[]; canConfirmSimilar?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const ownerRef = useRef<HTMLInputElement>(null);
  const [plate, setPlate] = useState(initialPlate);
  const [owner, setOwner] = useState(initialOwner.toUpperCase());
  const [tried, setTried] = useState(false);
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const registeredHit = registeredPlates.some((item) => plateKey(item) === plateKey(plate) && plateKey(plate));
  const issue = registeredHit ? "This plate is already a registered truck. Choose Registered truck." : plateMessage(plate);
  const ownerIssue = hideOwner ? "" : (owner.trim() ? twoNameIssue(owner, { required: true }) || "" : "");
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.setCustomValidity(issue);
    const form = input.form;
    if (!form) return;
    const block = (event: Event) => {
      const typed = input.value;
      const message = registeredPlates.some((item) => plateKey(item) === plateKey(typed) && plateKey(typed))
        ? "This plate is already a registered truck. Choose Registered truck."
        : plateMessage(typed);
      const ownerMessage = hideOwner ? "" : (twoNameIssue(ownerRef.current?.value || owner, { required: true }) || "");
      if (!hideOwner && similarNameBlocksSave(ownerRef.current?.value || owner, existingNames, canConfirmSimilar, confirmSimilar)) {
        event.preventDefault();
        setTried(true);
        return;
      }
      if (!message && !ownerMessage) return;
      event.preventDefault();
      setTried(true);
      if (message) {
        input.setCustomValidity(message);
        input.reportValidity();
        return;
      }
      if (ownerRef.current) {
        ownerRef.current.setCustomValidity(ownerMessage);
        ownerRef.current.reportValidity();
      }
    };
    form.addEventListener("submit", block);
    return () => form.removeEventListener("submit", block);
  }, [issue, hideOwner, owner, registeredPlates]);
  const shown = issue && (tried || plate.trim()) ? issue : "";
  const shownOwner = ownerIssue && (tried || owner.trim()) ? ownerIssue : "";
  return (
    <>
      <label className="field">Truck plate / reg
        <input
          ref={inputRef}
          name={`truck_${index}`}
          value={plate}
          placeholder="KDT 071R"
          autoCapitalize="characters"
          aria-invalid={shown ? true : undefined}
          aria-describedby={shown ? `truck-plate-${index}` : undefined}
          onChange={(event) => {
            setPlate(event.target.value);
            const typed = event.target.value;
            const registered = registeredPlates.some((item) => plateKey(item) === plateKey(typed) && plateKey(typed));
            event.target.setCustomValidity(registered ? "This plate is already a registered truck. Choose Registered truck." : plateMessage(typed));
          }}
          onInvalid={() => setTried(true)}
        />
      </label>
      {shown ? <p className="flash bad" id={`truck-plate-${index}`} role="alert">{shown === "Truck plate is required" ? `${shown}. ${OTHER_TRUCK_PLATE_MESSAGE}` : shown}</p> : null}
      {hideOwner ? null : (
        <label className="field">Truck owner
          <input
            ref={ownerRef}
            name={`owner_${index}`}
            value={owner}
            placeholder="Owner name / company"
            autoCapitalize="characters"
            aria-invalid={shownOwner ? true : undefined}
            onChange={(event) => {
              const next = event.target.value.toUpperCase();
              setOwner(next);
              event.target.setCustomValidity(twoNameIssue(next, { required: true }) || "");
            }}
            onInvalid={() => setTried(true)}
          />
        </label>
      )}
      {shownOwner ? <p className="flash bad" role="alert">{shownOwner || TWO_NAMES_MESSAGE}</p> : null}
      {hideOwner ? null : <SimilarNameNotice value={owner} existingNames={existingNames} canConfirm={canConfirmSimilar} confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={setOwner} />}
    </>
  );
}
