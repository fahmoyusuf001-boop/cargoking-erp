"use client";

import { useEffect, useState } from "react";
import { spareFitsLabel } from "@/lib/spares-catalog";
import { SparePartLabel } from "@/components/spare-part-label";

type Hit = {
  id: string;
  code: string;
  name: string;
  qty: number;
  unit: string;
  sellPriceKes: number;
  shelfLocation: string;
  fits: string;
  inStock: boolean;
  similar: { id: string; code: string; name: string; qty: number; unit: string; sellPriceKes: number; shelfLocation: string; fits: string }[];
};

export function SparePartSearch({
  initialQuery = "",
  pickPart = false,
  filterReceive = false,
}: {
  initialQuery?: string;
  pickPart?: boolean;
  filterReceive?: boolean;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<Hit[]>([]);
  const [truckMakeModel, setTruckMakeModel] = useState("");
  const [open, setOpen] = useState(Boolean(initialQuery));
  const [picked, setPicked] = useState<Hit | null>(null);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setTruckMakeModel("");
      setOpen(false);
      return;
    }
    const handle = window.setTimeout(() => {
      fetch(`/api/spares/search?q=${encodeURIComponent(query)}`)
        .then((response) => response.json())
        .then((body: { results?: Hit[]; truckMakeModel?: string }) => {
          setResults(body.results || []);
          setTruckMakeModel(body.truckMakeModel || "");
          setOpen(true);
        })
        .catch(() => {
          setResults([]);
          setTruckMakeModel("");
        });
    }, 160);
    return () => window.clearTimeout(handle);
  }, [query]);

  function choose(part: Hit) {
    setPicked(part);
    setQuery(`${part.name} · ${part.code}`);
    setOpen(false);
    const select = document.querySelector<HTMLSelectElement>("select[name=partId]");
    if (select) {
      select.value = part.id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const hidden = document.querySelector<HTMLInputElement>("input[name=partId]");
    if (hidden) hidden.value = part.id;
    if (filterReceive) {
      document.querySelectorAll<HTMLElement>("[data-spare-receive-line]").forEach((line) => {
        const hay = `${line.dataset.code || ""} ${line.dataset.name || ""}`.toLowerCase();
        line.hidden = !hay.includes(part.code.toLowerCase()) && !hay.includes(part.name.toLowerCase());
      });
    }
  }

  return (
    <div className="section spare-search">
      <label className="field">Search parts
        <input
          className="input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPicked(null);
            if (filterReceive && !event.target.value.trim()) {
              document.querySelectorAll<HTMLElement>("[data-spare-receive-line]").forEach((line) => {
                line.hidden = false;
              });
            }
          }}
          placeholder="Type a code, name, alias, OEM, or truck plate"
          autoComplete="off"
        />
      </label>
      {truckMakeModel ? <p className="muted">Truck make/model: {truckMakeModel}</p> : null}
      {open && query.trim() ? (
        <div className="spare-search-drop" role="listbox">
          {results.length === 0 ? <p className="muted">No matching parts.</p> : null}
          {results.slice(0, 12).map((part) => (
            <button key={part.id} className="spare-search-hit" type="button" onClick={() => choose(part)}>
              <SparePartLabel name={part.name} code={part.code} /> · {part.qty} {part.unit}
            </button>
          ))}
        </div>
      ) : null}
      {picked ? (
        <article className="field-card" style={{ marginTop: 10 }}>
          <p><SparePartLabel name={picked.name} code={picked.code} /></p>
          <p>Qty {picked.qty} {picked.unit} · Price KES {picked.sellPriceKes.toLocaleString("en-KE")} · Shelf {picked.shelfLocation || "—"} · Fits {spareFitsLabel(picked.fits)}</p>
          {!picked.inStock ? <p className="flash bad">Not in stock</p> : null}
          {!picked.inStock && picked.similar.length ? (
            <div>
              <p className="muted">Similar in-stock parts</p>
              {picked.similar.map((row) => (
                <p key={row.id}><SparePartLabel name={row.name} code={row.code} /> · {row.qty} {row.unit} · KES {row.sellPriceKes.toLocaleString("en-KE")}</p>
              ))}
            </div>
          ) : null}
          {pickPart ? <p className="muted">Selected for this form.</p> : null}
        </article>
      ) : null}
    </div>
  );
}
