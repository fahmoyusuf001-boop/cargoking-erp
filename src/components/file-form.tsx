"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { EstimatedDischargeNote } from "@/components/est-date";
import { DestinationCombo } from "@/components/destination-combo";
import { CLEARANCE_STATIONS, CLIENTS, CONTAINER_KINDS, CONTAINER_SIZES, CONTAINER_WEIGHT_REQUIRED, DESTINATION_NOT_LISTED, DESTINATION_REQUIRED, IMDG_CLASSES, NO_FREE_STORAGE_WARNING, blankContainerTypeBlocks, blNumberFlag, blNumberIssue, buildContainerLines, containerSummary, containerWeightIssue, destinationChoiceIssue, dischargeCountIssue, isStorageRiskKind, isoContainerWarning, listedDestination, normalizeTown, type CargoChoice, type ContainerKind, type ContainerSize } from "@/lib/office";
import { ESTIMATED_DISCHARGE_NOTE, showsEstimatedDischargeNote } from "@/lib/vessel-arrival";
import type { FileFlag } from "@/lib/file-flags";

type Line = { size: string; number: string; kind: ContainerKind | ""; dischargeDate: string; gatedInDate: string; weightKg: string; dischargeEstimated?: boolean; gateEstimated?: boolean };

export function FileForm({
  mode,
  id,
  initial,
  flags = [],
  destinations = [],
  stationLocked = false,
}: {
  mode: "create" | "edit";
  id?: string;
  flags?: FileFlag[];
  destinations?: string[];
  stationLocked?: boolean;
  initial?: {
    blNumber: string;
    goodsDescription?: string | null;
    consigneeName: string;
    cargoType: CargoChoice;
    dateReceived: string | null;
    eta: string | null;
    containers: { size: string; number: string; kind?: string; dischargeDate?: string | null; dischargeEstimated?: boolean; gatedInDate?: string | null; gateEstimated?: boolean; weightKg?: number | null }[];
    vessel?: string | null;
    voyage?: string | null;
    shippingLine?: string | null;
    dischargeStatus?: string | null;
    dischargedCount?: number | null;
    dangerousCargo?: boolean | null;
    imdgClass?: string | null;
    unNumber?: string | null;
    weightKg: number | null;
    cbm: number | null;
    client?: string;
    clientOther?: string;
    clearanceStation?: string;
    clearanceStationOther?: string;
    finalDestinationTown?: string | null;
  };
}) {
  const router = useRouter();
  const [cargo, setCargo] = useState<CargoChoice>(initial?.cargoType ?? "CONTAINERIZED");
  const [count, setCount] = useState(initial?.containers.length || 1);
  const [size, setSize] = useState<ContainerSize>((initial?.containers[0]?.size as ContainerSize) || "40FT");
  const [kind, setKind] = useState<ContainerKind | "">("");
  const [dangerous, setDangerous] = useState(initial?.dangerousCargo === true ? "yes" : initial?.dangerousCargo === false ? "no" : "");
  const [lines, setLines] = useState<Line[]>(initial?.containers.length ? initial.containers.map((line) => ({ size: line.size, number: line.number, kind: (line.kind as ContainerKind) || "", dischargeDate: line.dischargeDate || "", gatedInDate: line.gatedInDate || "", weightKg: line.weightKg == null ? "" : String(line.weightKg), dischargeEstimated: line.dischargeEstimated, gateEstimated: line.gateEstimated })) : buildContainerLines(1, "40FT").map((line) => ({ ...line, kind: "" as const, dischargeDate: "", gatedInDate: "", weightKg: "" })));
  const [typeErrors, setTypeErrors] = useState(false);
  const datedOnOpen = (initial?.containers || []).filter((line) => (line.dischargeDate || "").trim()).length;
  const [dischargeStatus, setDischargeStatus] = useState(initial?.dischargeStatus === "DISCHARGED" || datedOnOpen > 0 ? "DISCHARGED" : "NONE_DISCHARGED");
  const [howMany, setHowMany] = useState(initial?.dischargedCount ? String(initial.dischargedCount) : datedOnOpen ? String(datedOnOpen) : "");
  const [client, setClient] = useState(initial?.client || "");
  const [blNumber, setBlNumber] = useState(initial?.blNumber ?? "");
  const [consigneeName, setConsigneeName] = useState(initial?.consigneeName ?? "");
  const [town, setTown] = useState(initial?.finalDestinationTown || "");
  const [station, setStation] = useState(initial?.clearanceStation || "CNT/PORT CLEARANCE");
  const [error, setError] = useState("");
  const [weightErrors, setWeightErrors] = useState(false);
  const [destinationError, setDestinationError] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const summary = useMemo(() => containerSummary(lines), [lines]);

  function applyBatch(nextCount: number, nextSize: ContainerSize, nextKind?: ContainerKind | "") {
    setCount(nextCount);
    setSize(nextSize);
    if (nextKind !== undefined) setKind(nextKind);
    setLines((current) =>
      Array.from({ length: Math.max(1, nextCount) }, (_, index) => ({
        number: current[index]?.number ?? "",
        size: nextSize,
        kind: nextKind !== undefined ? nextKind : (current[index]?.kind ?? ""),
        dischargeDate: current[index]?.dischargeDate ?? "",
        gatedInDate: current[index]?.gatedInDate ?? "",
        weightKg: current[index]?.weightKg ?? "",
      })),
    );
  }

  return (
    <form
      className="grid"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        setError("");
        setWarnings([]);
        const form = new FormData(event.currentTarget);
        const body = {
          id,
          blNumber: String(form.get("blNumber") || ""),
          goodsDescription: String(form.get("goodsDescription") || ""),
          consigneeName: String(form.get("consigneeName") || ""),
          cargoType: cargo,
          dateReceived: String(form.get("dateReceived") || ""),
          eta: String(form.get("eta") || ""),
          dischargeStatus: cargo === "CONTAINERIZED" ? dischargeStatus : "NONE_DISCHARGED",
          dischargedCount: cargo === "CONTAINERIZED" && dischargeStatus === "DISCHARGED" ? Number(howMany) : null,
          vessel: String(form.get("vessel") || ""),
          voyage: String(form.get("voyage") || ""),
          shippingLine: String(form.get("shippingLine") || ""),
          containers: cargo === "CONTAINERIZED" ? lines : [],
          weightKg: cargo === "LOOSE" ? form.get("weightKg") : null,
          cbm: cargo === "LOOSE" ? form.get("cbm") : null,
          client,
          clientOther: String(form.get("clientOther") || ""),
          clearanceStation: station,
          clearanceStationOther: String(form.get("clearanceStationOther") || ""),
          finalDestinationTown: listedDestination(town, destinations) ? normalizeTown(listedDestination(town, destinations)) : town.trim(),
          dangerousCargo: dangerous,
          imdgClass: String(form.get("imdgClass") || ""),
          unNumber: String(form.get("unNumber") || ""),
        };
        if (dangerous !== "yes" && dangerous !== "no") {
          setError("Dangerous cargo must be Yes or No");
          return;
        }
        const townProblem = destinationChoiceIssue(town, destinations, initial?.finalDestinationTown);
        if (townProblem) {
          setDestinationError(true);
          setError(townProblem === DESTINATION_NOT_LISTED ? DESTINATION_NOT_LISTED : townProblem || DESTINATION_REQUIRED);
          return;
        }
        const blProblem = blNumberIssue(String(form.get("blNumber") || ""), String(form.get("consigneeName") || ""), client, String(form.get("clientOther") || ""));
        if (blProblem) {
          setError(blProblem);
          return;
        }
        const openedBlank = new Set(
          (initial?.containers || []).filter((saved) => !saved.kind).map((saved) => saved.number.trim().toUpperCase()),
        );
        if (cargo === "CONTAINERIZED" && lines.some((line) => blankContainerTypeBlocks(line.kind, mode === "edit" && openedBlank.has(line.number.trim().toUpperCase()) ? "" : "new"))) {
          setTypeErrors(true);
          setError("Select a container type for every container.");
          return;
        }
        if (cargo === "CONTAINERIZED") {
          const weightProblem = lines.map((line) => containerWeightIssue(line.weightKg, true)).find(Boolean);
          if (weightProblem) {
            setWeightErrors(true);
            setError(weightProblem === CONTAINER_WEIGHT_REQUIRED ? CONTAINER_WEIGHT_REQUIRED : weightProblem);
            return;
          }
          const countIssue = dischargeCountIssue(dischargeStatus, dischargeStatus === "DISCHARGED" ? Number(howMany) : null, lines.map((line) => line.dischargeDate));
          if (countIssue) {
            setError(countIssue);
            return;
          }
        }
        setPending(true);
        const response = await fetch("/api/updates", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = (await response.json()) as { error?: string; id?: string; warnings?: string[]; tab?: string };
        setPending(false);
        if (!response.ok) {
          setError(payload.error || "Could not save");
          return;
        }
        if (payload.warnings?.length) setWarnings(payload.warnings);
        const next = payload.tab ? `/updates?tab=${payload.tab}&ok=Saved` : "/updates?ok=Saved";
        router.push(next);
        router.refresh();
      }}
    >
      {error ? <p className="flash bad">{error}</p> : null}
      {warnings.map((warning) => (
        <p key={warning} className="warn">{warning}</p>
      ))}
      <div className="form-grid">
        <label className="field">Date received<input type="date" name="dateReceived" required defaultValue={initial?.dateReceived ?? ""} /></label>
        <label className="field">Consignee name<input name="consigneeName" required value={consigneeName} onChange={(event) => setConsigneeName(event.target.value)} /></label>
        <label className="field">Final Destination Town *
          <DestinationCombo name="finalDestinationTown" towns={destinations} value={town} previous={initial?.finalDestinationTown || ""} onChange={(value) => { setTown(value); setDestinationError(false); }} />
          {destinationError && !town.trim() ? <span className="field-error">{DESTINATION_REQUIRED}</span> : null}
        </label>
        <label className="field">BL number
          <input name="blNumber" required value={blNumber} onChange={(event) => setBlNumber(event.target.value)} />
          {(() => {
            const flag = blNumberFlag(blNumber, consigneeName, client, initial?.clientOther);
            return flag ? <span className={flag.tone === "red" ? "pill red" : "pill amber"}>{flag.label}</span> : null;
          })()}
          {blNumberFlag(blNumber, consigneeName, client, initial?.clientOther) ? <span className="field-error">{blNumberIssue(blNumber, consigneeName, client, initial?.clientOther)}</span> : null}
        </label>
        <label className="field" style={{ gridColumn: "1 / -1" }}>Description of Goods
          <input name="goodsDescription" required maxLength={300} defaultValue={initial?.goodsDescription ?? ""} />
          {mode === "edit" && !(initial?.goodsDescription || "").trim() ? <span className="muted">Not set — add it before you save.</span> : null}
        </label>
        <fieldset className="field" style={{ gridColumn: "1 / -1" }}>
          <legend>Dangerous cargo</legend>
          <label><input type="radio" name="dangerousCargo" checked={dangerous === "yes"} onChange={() => setDangerous("yes")} /> Yes</label>
          <label><input type="radio" name="dangerousCargo" checked={dangerous === "no"} onChange={() => setDangerous("no")} /> No</label>
          {dangerous === "yes" ? (
            <div className="form-grid">
              <label className="field">IMDG class
                <select name="imdgClass" required defaultValue={initial?.imdgClass || ""}>
                  <option value="">Choose</option>
                  {IMDG_CLASSES.map((item) => <option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}
                </select>
              </label>
              <label className="field">UN number (optional)<input name="unNumber" defaultValue={initial?.unNumber || ""} /></label>
            </div>
          ) : null}
        </fieldset>
        <label className="field">ETA date
          <input type="date" name="eta" required defaultValue={initial?.eta ?? ""} />
          {flags.filter((flag) => flag.field === "eta").map((flag) => <span className="warn" key={flag.id}>{flag.text}</span>)}
        </label>
        <label className="field">Vessel name
          <input name="vessel" defaultValue={initial?.vessel ?? ""} placeholder="Needed for KPA tracking" />
        </label>
        <label className="field">Voyage number
          <input name="voyage" defaultValue={initial?.voyage ?? ""} placeholder="Needed for KPA tracking" />
        </label>
        <label className="field">Shipping line
          <input name="shippingLine" defaultValue={initial?.shippingLine ?? ""} placeholder="Strongly recommended" />
        </label>
        <label className="field">Station of Clearance
          <select value={station} disabled={stationLocked} onChange={(event) => setStation(event.target.value)}>
            {CLEARANCE_STATIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            <option value="OTHER">Other</option>
          </select>
          {stationLocked ? <small className="muted">Entry station is final.</small> : null}
        </label>
        {station === "OTHER" ? (
          <label className="field">Station name
            <input name="clearanceStationOther" required defaultValue={initial?.clearanceStationOther ?? ""} />
          </label>
        ) : null}
        <label className="field">Cargo type
          <select
            value={cargo}
            onChange={(event) => {
              const next = event.target.value as CargoChoice;
              setCargo(next);
              if (next === "CONTAINERIZED" && lines.length === 0) setLines(buildContainerLines(count, size, kind).map((line) => ({ ...line, kind: line.kind || kind, dischargeDate: "", gatedInDate: "", weightKg: "" })));
            }}
          >
            <option value="CONTAINERIZED">CONTAINERIZED</option>
            <option value="LOOSE">LOOSE CARGO</option>
          </select>
        </label>
      </div>

      {cargo === "CONTAINERIZED" ? (
        <section className="section">
          <h2>Containers</h2>
          <p className="muted">Enter the count and one size. The form makes one line per container, already marked with that size. You can change a single line if a box is a different size.</p>
          <EstimatedDischargeNote show={lines.some((line) => showsEstimatedDischargeNote(line) && Boolean(line.dischargeDate || line.gatedInDate))} />
          <fieldset className="field">
            <legend>Discharge status</legend>
            <label><input type="radio" name="dischargeStatus" checked={dischargeStatus === "NONE_DISCHARGED"} onChange={() => { setDischargeStatus("NONE_DISCHARGED"); setLines((current) => current.map((item) => ({ ...item, dischargeDate: "" }))); }} /> NONE DISCHARGED</label>
            <label><input type="radio" name="dischargeStatus" checked={dischargeStatus === "DISCHARGED"} onChange={() => setDischargeStatus("DISCHARGED")} /> DISCHARGED</label>
            {dischargeStatus === "DISCHARGED" ? (
              <label className="field">How many discharged
                <input type="number" min={1} max={Math.max(1, lines.length)} required value={howMany} onChange={(event) => setHowMany(event.target.value)} />
                <span className="muted">From 1 to {lines.length}, the number of containers on this BL. That many container discharge dates are required, and the rest stay blank.</span>
              </label>
            ) : <p className="muted">Nothing more is required. Container discharge dates stay blank.</p>}
          </fieldset>
          <div className="form-grid">
            <label className="field">Container count
              <input
                type="number"
                min={1}
                max={40}
                value={count}
                onChange={(event) => applyBatch(Number(event.target.value || 1), size)}
              />
            </label>
            <label className="field">Container size
              <select value={size} onChange={(event) => applyBatch(count, event.target.value as ContainerSize)}>
                {CONTAINER_SIZES.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </label>
            <label className="field">Container type
              <select value={kind} onChange={(event) => { const value = event.target.value as ContainerKind | ""; setKind(value); if (value) applyBatch(count, size, value); }}>
                <option value="">Select container type</option>
                {CONTAINER_KINDS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
              </select>
              {isStorageRiskKind(kind) ? <span className="field-error">{NO_FREE_STORAGE_WARNING}</span> : null}
            </label>
            <p className="stamp">{summary || "—"}</p>
          </div>
          <table>
            <thead><tr><th>#</th><th>Size</th><th>Type</th><th>Container number</th><th>Weight (KG) *</th><th>Discharge date</th><th>Gate in</th></tr></thead>
            <tbody>
              {lines.map((line, index) => {
                const warning = isoContainerWarning(line.number);
                return (
                  <tr key={index}>
                    <td>{index + 1}</td>
                    <td>
                      <select
                        value={line.size}
                        onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, size: event.target.value } : item)))}
                      >
                        {CONTAINER_SIZES.map((option) => <option key={option}>{option}</option>)}
                      </select>
                    </td>
                    <td>
                      <select value={line.kind} aria-invalid={typeErrors && !line.kind ? true : undefined} onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, kind: event.target.value as ContainerKind | "" } : item)))}>
                        <option value="">Select container type</option>
                        {CONTAINER_KINDS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                      </select>
                      {typeErrors && !line.kind ? <div className="field-error">Select a container type.</div> : null}
                      {isStorageRiskKind(line.kind) ? <div className="field-error">{NO_FREE_STORAGE_WARNING}</div> : null}
                      {line.kind === "OPEN_TOP" ? <div className="pill red">OPEN TOP</div> : null}
                      {line.kind === "REEFER" ? <div className="pill red">REEFER</div> : null}
                    </td>
                    <td>
                      <input
                        value={line.number}
                        placeholder="ABCD1234567"
                        onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, number: event.target.value } : item)))}
                      />
                      {warning ? <div className="warn">{warning}</div> : null}
                    </td>
                    <td>
                      <input
                        value={line.weightKg}
                        inputMode="decimal"
                        placeholder="26800"
                        aria-label={`Weight in kg for container ${index + 1}`}
                        required
                        aria-invalid={weightErrors && containerWeightIssue(line.weightKg, true) ? true : undefined}
                        onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, weightKg: event.target.value } : item)))}
                      />
                      {weightErrors && containerWeightIssue(line.weightKg, true) ? <div className="field-error">{containerWeightIssue(line.weightKg, true)}</div> : null}
                    </td>
                    <td>
                      <input type="date" value={line.dischargeDate} disabled={dischargeStatus !== "DISCHARGED"} onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, dischargeDate: event.target.value, dischargeEstimated: false } : item)))} />
                      {line.dischargeEstimated && line.dischargeDate ? <><span className="pill amber">Est.</span> <span className="muted">{ESTIMATED_DISCHARGE_NOTE}</span></> : null}
                    </td>
                    <td>
                      <input type="date" value={line.gatedInDate} onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, gatedInDate: event.target.value, gateEstimated: false } : item)))} />
                      {line.gateEstimated && line.gatedInDate ? <span className="pill amber">Est.</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="section">
          <h2>Loose cargo</h2>
          <div className="form-grid">
            <label className="field">Weight (KGS)<input name="weightKg" type="number" min="0" step="0.01" required defaultValue={initial?.weightKg ?? ""} /></label>
            <label className="field">Total CBM<input name="cbm" type="number" min="0" step="0.001" required defaultValue={initial?.cbm ?? ""} /></label>
          </div>
        </section>
      )}
      <section className="section">
        <h2>Client</h2>
        <p className="muted">Required before the file can be saved. Gate in sends the BL to Delivery Order.</p>
        <div className="form-grid">
          <label className="field">CLIENT
            <select value={client} onChange={(event) => setClient(event.target.value)} required>
              <option value="">Choose</option>
              {CLIENTS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          {client === "OTHER" ? (
            <label className="field">Specify
              <input name="clientOther" required defaultValue={initial?.clientOther ?? ""} />
            </label>
          ) : null}
        </div>
      </section>
      <button className="btn" type="submit" disabled={pending}>{pending ? "Saving" : mode === "edit" ? "Save file" : "Record file"}</button>
    </form>
  );
}
