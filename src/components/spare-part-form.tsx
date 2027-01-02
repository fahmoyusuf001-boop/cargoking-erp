"use client";

import { useEffect, useMemo, useState } from "react";
import { SPARE_FITS, SPARE_POSITIONS, spareDisplayName, spareFitsOptionLabel } from "@/lib/spares-catalog";

type Category = {
  id: string;
  name: string;
  prefix: string;
  defaultFits: string;
  partTypes: { id: string; name: string; aliases: string[] }[];
};

type Duplicate = { id: string; code: string; name: string; exact?: boolean; reason: string };

export function SparePartForm({ categories }: { categories: Category[] }) {
  const [categoryId, setCategoryId] = useState(categories[0]?.id || "");
  const category = categories.find((item) => item.id === categoryId) || categories[0];
  const [fits, setFits] = useState("BOTH");
  const [partType, setPartType] = useState(category?.partTypes[0]?.name || "");
  const [position, setPosition] = useState("");
  const [makeModel, setMakeModel] = useState("");
  const [sizeSpec, setSizeSpec] = useState("");
  const [oemNumbers, setOemNumbers] = useState("");
  const [newType, setNewType] = useState("");
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const displayName = useMemo(() => spareDisplayName({ partType, position, makeModel, sizeSpec }), [partType, position, makeModel, sizeSpec]);
  const exact = duplicates.find((row) => row.exact);
  const similar = duplicates.filter((row) => !row.exact);

  useEffect(() => {
    if (!category) return;
    setPartType(category.partTypes[0]?.name || "");
  }, [categoryId]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const query = new URLSearchParams({ partType, position, makeModel, sizeSpec, oemNumbers });
      fetch(`/api/spares/duplicate-check?${query.toString()}`)
        .then((response) => response.json())
        .then((body: { duplicates?: Duplicate[] }) => setDuplicates(body.duplicates || []))
        .catch(() => setDuplicates([]));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [partType, position, makeModel, sizeSpec, oemNumbers]);

  return (
    <form className="section spares-form" action="/api/spares" method="post">
      <input type="hidden" name="action" value="part" />
      <input type="hidden" name="back" value="/spares/parts/new" />
      <input type="hidden" name="category" value={category?.name || ""} />
      <label className="field">Category
        <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
          {categories.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.prefix}</option>)}
        </select>
      </label>
      <label className="field">Fits
        <select name="fits" value={fits} onChange={(event) => setFits(event.target.value)} required>
          {SPARE_FITS.map((item) => <option key={item} value={item}>{spareFitsOptionLabel(item)}</option>)}
        </select>
      </label>
      <label className="field">Part type
        <select name="partType" value={partType} onChange={(event) => setPartType(event.target.value)} required>
          <option value="">Choose part type</option>
          {(category?.partTypes || []).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
        </select>
      </label>
      <label className="field">Add a new part type
        <input value={newType} onChange={(event) => setNewType(event.target.value)} placeholder="Manager can add a missing type" />
      </label>
      {newType.trim() ? (
        <button
          className="btn secondary"
          type="submit"
          formAction="/api/spares"
          name="action"
          value="part-type"
          onClick={(event) => {
            const form = event.currentTarget.form;
            if (!form) return;
            const hidden = document.createElement("input");
            hidden.type = "hidden";
            hidden.name = "categoryId";
            hidden.value = categoryId;
            form.appendChild(hidden);
            const name = document.createElement("input");
            name.type = "hidden";
            name.name = "partTypeName";
            name.value = newType.trim();
            form.appendChild(name);
          }}
        >
          Save new part type
        </button>
      ) : null}
      <label className="field">Position
        <select name="position" value={position} onChange={(event) => setPosition(event.target.value)}>
          <option value="">None</option>
          {SPARE_POSITIONS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <label className="field">Make / model
        <input name="makeModel" value={makeModel} onChange={(event) => setMakeModel(event.target.value)} placeholder="Mercedes Actros, BPW axle" />
      </label>
      <label className="field">Size / spec
        <input name="sizeSpec" value={sizeSpec} onChange={(event) => setSizeSpec(event.target.value)} placeholder="220 mm" />
      </label>
      <p>Display name: <b>{displayName || "—"}</b></p>
      <p className="muted">Code is assigned automatically as {category?.prefix || "GEN"}-{fits === "PRIME_MOVER" ? "P" : fits === "TRAILER" ? "T" : "B"}-NNNN and cannot change after stock moves.</p>
      <label className="field">Shelf / bin
        <input name="shelfLocation" />
      </label>
      <label className="field">Unit
        <input name="unit" defaultValue="pcs" />
      </label>
      <label className="field">Reorder level
        <input name="reorderLevel" defaultValue="2" />
      </label>
      <label className="field">Proposed selling price (KES)
        <input name="sellPriceKes" inputMode="numeric" placeholder="Optional. Stays pending until the manager approves." />
      </label>
      <details className="spare-more">
        <summary>More details</summary>
        <label className="field">OEM number
          <input name="oemNumbers" value={oemNumbers} onChange={(event) => setOemNumbers(event.target.value)} placeholder="Optional, separate with commas" />
        </label>
        <label className="field">Brand
          <input name="brand" placeholder="Optional" />
        </label>
        <label className="field">Compatible models
          <input name="compatibleModels" placeholder="Optional, separate with commas" />
        </label>
        <label className="field">Aliases
          <input name="aliases" placeholder="Optional, e.g. kichujio, diff, mguu" />
        </label>
      </details>
      {exact ? (
        <p className="flash bad">This part is already saved: <a href={`/spares?q=${encodeURIComponent(exact.code)}`}>{exact.code} {exact.name}</a></p>
      ) : null}
      {similar.map((row) => (
        <p key={row.id} className="spares-repeat-warn">This part is already saved: <a href={`/spares?q=${encodeURIComponent(row.code)}`}>{row.code} {row.name}</a></p>
      ))}
      <button className="btn spares-big" type="submit" disabled={Boolean(exact)}>Add part</button>
    </form>
  );
}
