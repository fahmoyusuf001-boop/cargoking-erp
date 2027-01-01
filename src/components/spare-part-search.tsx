"use client";

import { useEffect, useState } from "react";
import { spareFitsLabel } from "@/lib/spares-catalog";
import { SPARE_NO_PRICE_YET, spareHasApprovedPrice } from "@/lib/spares";
import { spareJobPartRequestNote } from "@/lib/spares-jobs";
import { SparePartLabel } from "@/components/spare-part-label";

type Hit = {
  id: string;
  code: string;
  name: string;
  category?: string;
  partType?: string;
  qty: number;
  unit: string;
  sellPriceKes: number;
  hasApprovedPrice?: boolean;
  shelfLocation: string;
  fits: string;
  inStock: boolean;
  similar: { id: string; code: string; name: string; qty: number; unit: string; sellPriceKes: number; hasApprovedPrice?: boolean; shelfLocation: string; fits: string }[];
};

function priceLabel(part: { sellPriceKes: number; hasApprovedPrice?: boolean }) {
  return spareHasApprovedPrice(part.sellPriceKes) ? `KES ${part.sellPriceKes.toLocaleString("en-KE")}` : SPARE_NO_PRICE_YET;
}

export function SparePartSearch({
  initialQuery = "",
  pickPart = false,
  filterReceive = false,
  requirePrice = false,
  jobCardHints = false,
  onPick,
}: {
  initialQuery?: string;
  pickPart?: boolean;
  filterReceive?: boolean;
  requirePrice?: boolean;
  jobCardHints?: boolean;
  onPick?: (part: { id: string; code: string; name: string; category?: string; partType?: string } | null) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<Hit[]>([]);
  const [truckMakeModel, setTruckMakeModel] = useState("");
  const [open, setOpen] = useState(Boolean(initialQuery));
  const [picked, setPicked] = useState<Hit | null>(null);
  const [priceBlock, setPriceBlock] = useState("");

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
    const jobNote = jobCardHints ? spareJobPartRequestNote({ qty: part.qty, sellPriceKes: part.sellPriceKes }) : null;
    const blocked = Boolean(jobNote) || (requirePrice && !spareHasApprovedPrice(part.sellPriceKes));
    setPriceBlock(jobNote || (blocked ? `${part.name} ${part.code} has ${SPARE_NO_PRICE_YET}. It cannot be added to an Issue or Sale.` : ""));
    const select = document.querySelector<HTMLSelectElement>("select[name=partId]");
    if (select) {
      select.value = blocked ? "" : part.id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const hidden = document.querySelector<HTMLInputElement>("input[name=partId]");
    if (hidden) hidden.value = blocked ? "" : part.id;
    onPick?.(blocked ? null : { id: part.id, code: part.code, name: part.name, category: part.category, partType: part.partType });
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
            setPriceBlock("");
            onPick?.(null);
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
              {!spareHasApprovedPrice(part.sellPriceKes) ? ` · ${SPARE_NO_PRICE_YET}` : ""}
              {jobCardHints && spareJobPartRequestNote({ qty: part.qty, sellPriceKes: part.sellPriceKes }) ? ` · ${spareJobPartRequestNote({ qty: part.qty, sellPriceKes: part.sellPriceKes })}` : ""}
            </button>
          ))}
        </div>
      ) : null}
      {picked ? (
        <article className="field-card" style={{ marginTop: 10 }}>
          <p><SparePartLabel name={picked.name} code={picked.code} /></p>
          <p>Qty {picked.qty} {picked.unit} · Price {priceLabel(picked)} · Shelf {picked.shelfLocation || "—"} · Fits {spareFitsLabel(picked.fits)}</p>
          {!spareHasApprovedPrice(picked.sellPriceKes) ? <p className="flash bad">{jobCardHints ? "No selling price yet, the manager must set a price" : SPARE_NO_PRICE_YET}</p> : null}
          {priceBlock && priceBlock !== "No selling price yet, the manager must set a price" ? <p className="flash bad">{priceBlock}</p> : null}
          {!picked.inStock ? <p className="flash bad">{jobCardHints ? "Out of stock, receive it first" : "Not in stock"}</p> : null}
          {!picked.inStock && picked.similar.length ? (
            <div>
              <p className="muted">Similar in-stock parts</p>
              {picked.similar.map((row) => (
                <p key={row.id}><SparePartLabel name={row.name} code={row.code} /> · {row.qty} {row.unit} · {priceLabel(row)}</p>
              ))}
            </div>
          ) : null}
          {pickPart && !priceBlock ? <p className="muted">Selected for this form.</p> : null}
        </article>
      ) : null}
    </div>
  );
}
