import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { canImportPreviousValues, canSeePreviousValues } from "@/lib/permissions";
import { formatDisplayDate } from "@/lib/dates";
import { matchesPreviousQuery, parsePreviousSort, sortPrevious, summarisePrevious, type PreviousRow, type PreviousSort } from "@/lib/previous-values";
import { getCurrentUser } from "@/lib/session";
import { SearchBanner } from "@/components/search-banner";
import { loadPrevious } from "@/server/previous-values";
import { searchInModule } from "@/server/module-search";

const money = (value: number | null, digits = 2) => (value == null ? "—" : value.toLocaleString("en-KE", { minimumFractionDigits: digits, maximumFractionDigits: digits }));

export default async function PreviousValuesPage({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string; sort?: string; dir?: string; ok?: string; error?: string; find?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canSeePreviousValues(user)) redirect("/");
  const query = await searchParams;
  const notice = query.find ? await searchInModule(user, "customs", query.find) : null;
  const idf = query.tab === "idf";
  const q = (query.q || "").trim();
  const sort = parsePreviousSort(query.sort);
  const dir = query.dir === "asc" ? "asc" : "desc";
  const loaded = await loadPrevious(idf ? "IDF" : "ACD");
  const matched = sortPrevious(loaded.filter((row) => matchesPreviousQuery(row, q)), sort, dir);
  const summary = summarisePrevious(matched);
  const shown = matched.slice(0, 200);
  const canImport = canImportPreviousValues(user);
  const href = (next: Partial<{ sort: PreviousSort; dir: "asc" | "desc"; tab: string }>) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if ((next.tab ?? query.tab) === "idf") params.set("tab", "idf");
    const nextSort = next.sort || sort;
    const nextDir = next.dir || (next.sort && next.sort === sort ? (dir === "desc" ? "asc" : "desc") : dir);
    if (nextSort !== "date" || nextDir !== "desc") {
      params.set("sort", nextSort);
      params.set("dir", nextDir);
    }
    const text = params.toString();
    return text ? `/customs/previous-values?${text}` : "/customs/previous-values";
  };
  const head = (key: PreviousSort, label: string) => (
    <Link href={href({ sort: key })}>{label}{sort === key ? (dir === "asc" ? " ↑" : " ↓") : ""}</Link>
  );
  const exportHref = `/api/customs/previous-values/export?${new URLSearchParams({ q, tab: idf ? "idf" : "acd", sort, dir, format: "xlsx" })}`;
  const csvHref = `/api/customs/previous-values/export?${new URLSearchParams({ q, tab: idf ? "idf" : "acd", sort, dir, format: "csv" })}`;
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <SearchBanner notice={notice} />
      <div className="page-head">
        <div>
          <p className="label">Customs Desk</p>
          <h1>Previous Values</h1>
          <p>Past ACD duty lines and IDF items. Search a description, HS code, client or reference.</p>
        </div>
      </div>
      <div className="tabs">
        <Link className={idf ? "tab" : "tab on"} href={q ? `/customs/previous-values?q=${encodeURIComponent(q)}` : "/customs/previous-values"}>Duty templates</Link>
        <Link className={idf ? "tab on" : "tab"} href={`/customs/previous-values?tab=idf${q ? `&q=${encodeURIComponent(q)}` : ""}`}>IDF records</Link>
      </div>
      <form className="search-line" action="/customs/previous-values" method="get">
        {idf ? <input type="hidden" name="tab" value="idf" /> : null}
        <label className="field" style={{ flex: 1 }}>Search
          <input name="q" defaultValue={q} placeholder="steel roll, 7323.10, KAISH" />
        </label>
        <button className="btn" type="submit">Search</button>
        <a className="btn secondary" href={exportHref}>Excel</a>
        <a className="btn secondary" href={csvHref}>CSV</a>
      </form>
      <section className="grid stats">
        <div className="stat"><span>Records</span><b>{summary.count}</b></div>
        <div className="stat"><span>FOB/kg min</span><b>{money(summary.minPerKg, 4)}</b></div>
        <div className="stat"><span>FOB/kg average</span><b>{money(summary.avgPerKg, 4)}</b></div>
        <div className="stat"><span>FOB/kg max</span><b>{money(summary.maxPerKg, 4)}</b></div>
        <div className="stat"><span>Most common HS</span><b>{summary.commonHs} {summary.commonDuty}</b></div>
        <div className="stat"><span>Dates</span><b>{summary.from} – {summary.to}</b></div>
      </section>
      <p className="muted">{summary.priced} rows with a usable FOB per kg. Rows tagged values not reliable are left out of that range. {matched.length > shown.length ? `Showing ${shown.length} of ${matched.length}. Export includes every match.` : ""}</p>
      <div className="table-scroll">
        {idf ? <IdfTable rows={shown} head={head} /> : <AcdTable rows={shown} head={head} />}
      </div>
      {canImport ? (
        <form className="section" action="/api/customs/previous-values/import" method="post" encType="multipart/form-data">
          <h2>Import more</h2>
          <p className="muted">CSV with the same columns. Rows are updated when the row id already exists.</p>
          <label className="field">CSV file<input type="file" name="file" accept=".csv,text/csv" required /></label>
          <button className="btn" type="submit">Import</button>
        </form>
      ) : null}
    </>
  );
}

function AcdTable({ rows, head }: { rows: PreviousRow[]; head: (key: PreviousSort, label: string) => ReactNode }) {
  return (
    <table>
      <thead>
        <tr>
          <th>{head("date", "Date")}</th>
          <th>{head("client", "Client")}</th>
          <th>{head("description", "Description")}</th>
          <th>{head("hs", "HS code")}</th>
          <th>{head("duty", "Import duty %")}</th>
          <th>{head("excise", "Excise %")}</th>
          <th>{head("vat", "VAT %")}</th>
          <th>{head("qty", "Qty")}</th>
          <th>{head("kg", "Gross kg")}</th>
          <th>{head("fob", "FOB USD")}</th>
          <th>{head("perKg", "FOB/kg USD")}</th>
          <th>{head("customs", "Customs value USD")}</th>
          <th>{head("taxes", "Line taxes KES")}</th>
          <th>{head("payable", "Template total KES")}</th>
          <th>{head("containers", "Containers")}</th>
          <th>Source</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.rowId}>
            <td>{row.recordDate ? formatDisplayDate(row.recordDate) : "—"}</td>
            <td>{row.clientGroup || "—"}</td>
            <td>
              {row.description || "—"}
              {row.correctedHs ? <div><span className="pill green" title={row.note || "Customs Desk correction"}>Corrected: {row.correctedHs} {row.correctedDutyPct ?? "—"}%</span>{row.note ? <details><summary className="muted">Note</summary><p>{row.note}</p></details> : null}</div> : null}
              {row.valuesFlag === "not_reliable" ? <div><span className="pill grey" title={row.note || "Customs Desk says these weights and values should not be trusted"}>values not reliable</span></div> : null}
            </td>
            <td>{row.hsCode || "—"}</td>
            <td className="num">{money(row.importDutyPct, 3)}</td>
            <td className="num">{money(row.excisePct, 3)}</td>
            <td className="num">{money(row.vatPct, 3)}</td>
            <td className="num">{money(row.qty, 3)}</td>
            <td className="num">{money(row.grossKg, 3)}</td>
            <td className="num">{money(row.fobUsd)}</td>
            <td className="num">{money(row.fobPerKgUsd, 4)}</td>
            <td className="num">{money(row.customsValueUsd)}</td>
            <td className="num">{money(row.lineTaxesKes)}</td>
            <td className="num">{money(row.templatePayableKes)}</td>
            <td>{row.containers || "—"}</td>
            <td>{row.sourceLabel || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function IdfTable({ rows, head }: { rows: PreviousRow[]; head: (key: PreviousSort, label: string) => ReactNode }) {
  return (
    <table>
      <thead>
        <tr>
          <th>{head("date", "Date")}</th>
          <th>Consignee</th>
          <th>Supplier</th>
          <th>{head("description", "Description")}</th>
          <th>{head("hs", "HS")}</th>
          <th>{head("kg", "Net kg")}</th>
          <th>{head("fob", "FOB")}</th>
          <th>{head("perKg", "FOB/kg")}</th>
          <th>IDF no</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.rowId}>
            <td>{row.recordDate ? formatDisplayDate(row.recordDate) : "—"}</td>
            <td>{row.consignee || "—"}</td>
            <td>{row.supplier || "—"}</td>
            <td>{row.description || "—"}</td>
            <td>{row.hsCode || "—"}</td>
            <td className="num">{money(row.netKg, 3)}</td>
            <td className="num">{money(row.fobUsd)}</td>
            <td className="num">{money(row.fobPerKgUsd, 4)}</td>
            <td>{row.idfNo || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
