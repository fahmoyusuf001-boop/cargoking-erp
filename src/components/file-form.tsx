"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CLIENTS, CONTAINER_SIZES, buildContainerLines, containerSummary, isoContainerWarning, type CargoChoice, type ContainerSize } from "@/lib/office";

type Line = { size: string; number: string };

export function FileForm({
  mode,
  id,
  initial,
}: {
  mode: "create" | "edit";
  id?: string;
  initial?: {
    blNumber: string;
    consigneeName: string;
    cargoType: CargoChoice;
    dateReceived: string | null;
    eta: string | null;
    gateInDate: string | null;
    containers: Line[];
    weightKg: number | null;
    cbm: number | null;
    client?: string;
    clientOther?: string;
  };
}) {
  const router = useRouter();
  const [cargo, setCargo] = useState<CargoChoice>(initial?.cargoType ?? "CONTAINERIZED");
  const [count, setCount] = useState(initial?.containers.length || 1);
  const [size, setSize] = useState<ContainerSize>((initial?.containers[0]?.size as ContainerSize) || "40FT");
  const [lines, setLines] = useState<Line[]>(initial?.containers.length ? initial.containers : buildContainerLines(1, "40FT"));
  const [client, setClient] = useState(initial?.client || "");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const summary = useMemo(() => containerSummary(lines), [lines]);

  function applyBatch(nextCount: number, nextSize: ContainerSize) {
    setCount(nextCount);
    setSize(nextSize);
    setLines((current) =>
      Array.from({ length: Math.max(1, nextCount) }, (_, index) => ({
        number: current[index]?.number ?? "",
        size: nextSize,
      })),
    );
  }

  return (
    <form
      className="grid"
      onSubmit={async (event) => {
        event.preventDefault();
        setError("");
        setWarnings([]);
        const form = new FormData(event.currentTarget);
        const body = {
          id,
          blNumber: String(form.get("blNumber") || ""),
          consigneeName: String(form.get("consigneeName") || ""),
          cargoType: cargo,
          dateReceived: String(form.get("dateReceived") || ""),
          eta: String(form.get("eta") || ""),
          gateInDate: String(form.get("gateInDate") || ""),
          containers: cargo === "CONTAINERIZED" ? lines : [],
          weightKg: cargo === "LOOSE" ? form.get("weightKg") : null,
          cbm: cargo === "LOOSE" ? form.get("cbm") : null,
          client,
          clientOther: String(form.get("clientOther") || ""),
        };
        setPending(true);
        const response = await fetch("/api/updates", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = (await response.json()) as { error?: string; id?: string; warnings?: string[] };
        setPending(false);
        if (!response.ok) {
          setError(payload.error || "Could not save");
          return;
        }
        if (payload.warnings?.length) setWarnings(payload.warnings);
        router.push(body.gateInDate ? "/updates?tab=discharged&ok=Discharged" : "/updates?tab=awaiting&ok=Saved");
        router.refresh();
      }}
    >
      {error ? <p className="flash bad">{error}</p> : null}
      {warnings.map((warning) => (
        <p key={warning} className="warn">{warning}</p>
      ))}
      <div className="form-grid">
        <label className="field">Date received<input type="date" name="dateReceived" required defaultValue={initial?.dateReceived ?? ""} /></label>
        <label className="field">Consignee name<input name="consigneeName" required defaultValue={initial?.consigneeName ?? ""} /></label>
        <label className="field">BL number
          <input name="blNumber" required defaultValue={initial?.blNumber ?? ""} readOnly={mode === "edit"} />
        </label>
        <label className="field">ETA date<input type="date" name="eta" required defaultValue={initial?.eta ?? ""} /></label>
        <label className="field">Gate In date
          <input type="date" name="gateInDate" defaultValue={initial?.gateInDate ?? ""} />
        </label>
        <label className="field">Cargo type
          <select
            value={cargo}
            onChange={(event) => {
              const next = event.target.value as CargoChoice;
              setCargo(next);
              if (next === "CONTAINERIZED" && lines.length === 0) setLines(buildContainerLines(count, size));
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
            <p className="stamp">{summary || "—"}</p>
          </div>
          <table>
            <thead><tr><th>#</th><th>Size</th><th>Container number</th><th></th></tr></thead>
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
                      <input
                        value={line.number}
                        placeholder="ABCD1234567"
                        onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, number: event.target.value } : item)))}
                      />
                      {warning ? <div className="warn">{warning}</div> : null}
                    </td>
                    <td></td>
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
