import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { canImportPreviousValues, canSeePreviousValues } from "@/lib/permissions";
import { formatDisplayDate } from "@/lib/dates";
import { displayConsignee, parsePreviousSort, sortPrevious, summarisePrevious, type PreviousRow, type PreviousSort } from "@/lib/previous-values";
import { getCurrentUser } from "@/lib/session";
import { SearchBanner } from "@/components/search-banner";
import type { HsAlarm } from "@/lib/hs-suggest";
import { alarmForPrevious, loadHsIndex } from "@/server/hs-suggest";
import { searchInModule } from "@/server/module-search";
import { summariseComparisons, type AcdComparison } from "@/lib/acd-compare";
import { relatedSearchNote, searchComparisons, searchPastAcd, searchPreviousRows } from "@/lib/acd-search";
import { loadComparisons } from "@/server/acd-compare";
import { loadPrevious } from "@/server/previous-values";
import { PriceCheckButton } from "@/components/price-check-button";

const money = (value: number | null, digits = 2) => (value == null ? "—" : value.toLocaleString("en-KE", { minimumFractionDigits: digits, maximumFractionDigits: digits }));

export default async function PreviousValuesPage({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string; sort?: string; dir?: string; ok?: string; error?: string; find?: string; hs?: string; flag?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canSeePreviousValues(user)) redirect("/");
  const query = await searchParams;
  const notice = query.find ? await searchInModule(user, "customs", query.find) : null;
  if (query.tab === "compare") return <ComparePage query={query} notice={notice} canImport={canImportPreviousValues(user)} />;
  const idf = query.tab === "idf";
  const alerts = query.hs === "1";
  const q = (query.q || "").trim();
  const sort = parsePreviousSort(query.sort);
  const dir = query.dir === "asc" ? "asc" : "desc";
  const corpus = await loadHsIndex();
  const loaded = idf ? corpus.idf : corpus.acd;
  const found = searchPreviousRows(loaded, q);
  const matched = sortPrevious(found.rows, sort, dir);
  const alarmOf = new Map<string, HsAlarm>();
  for (const row of alerts ? matched : matched.slice(0, 200)) {
    const alarm = alarmForPrevious(corpus.index, row);
    if (alarm) alarmOf.set(row.rowId, alarm);
  }
  const listed = alerts ? matched.filter((row) => alarmOf.has(row.rowId)) : matched;
  const summary = summarisePrevious(listed);
  const shown = listed.slice(0, 200);
  const canImport = canImportPreviousValues(user);
  const href = (next: Partial<{ sort: PreviousSort; dir: "asc" | "desc"; tab: string }>) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (query.hs === "1") params.set("hs", "1");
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
  const tabHref = (nextIdf: boolean) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (alerts) params.set("hs", "1");
    if (nextIdf) params.set("tab", "idf");
    const text = params.toString();
    return text ? `/customs/previous-values?${text}` : "/customs/previous-values";
  };
  const alertParams = new URLSearchParams();
  if (q) alertParams.set("q", q);
  if (idf) alertParams.set("tab", "idf");
  if (!alerts) alertParams.set("hs", "1");
  const alertHref = `/customs/previous-values${alertParams.toString() ? `?${alertParams.toString()}` : ""}`;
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
        <Link className={idf ? "tab" : "tab on"} href={tabHref(false)}>Duty templates</Link>
        <Link className={idf ? "tab on" : "tab"} href={tabHref(true)}>IDF records</Link>
        <Link className="tab" href={q ? `/customs/previous-values?tab=compare&q=${encodeURIComponent(q)}` : "/customs/previous-values?tab=compare"}>ACD vs Original</Link>
      </div>
      <form className="search-line" action="/customs/previous-values" method="get">
        {idf ? <input type="hidden" name="tab" value="idf" /> : null}
        {alerts ? <input type="hidden" name="hs" value="1" /> : null}
        <label className="field" style={{ flex: 1 }}>Search
          <input name="q" defaultValue={q} placeholder="steel roll, 7323.10, KAISH" />
        </label>
        <button className="btn" type="submit">Search</button>
        <Link className={alerts ? "btn" : "btn secondary"} href={alertHref}>{alerts ? "All results" : "HS alerts"}</Link>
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
      {found.related ? <p className="flash">{relatedSearchNote(q, false, true, found.keywords)}</p> : null}
      {q && !listed.length ? <p className="muted">No Previous Values rows match {q}.</p> : null}
      <p className="muted">{summary.priced} rows with a usable FOB per kg. Rows tagged values not reliable are left out of that range. {listed.length > shown.length ? `Showing ${shown.length} of ${listed.length}. Export includes every match.` : ""}</p>
      {alerts ? <p className="muted">{listed.length} rows have an HS code that may not match the description. The flag is only a warning. Saved codes are not changed.</p> : <p className="muted">An amber note marks a past HS code that does not match similar descriptions, or sits in the wrong chapter. It does not change the saved row.</p>}
      <div className="table-scroll">
        {idf ? <IdfTable rows={shown} head={head} alarms={alarmOf} /> : <AcdTable rows={shown} head={head} alarms={alarmOf} />}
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

async function ComparePage({ query, notice, canImport }: { query: { q?: string; flag?: string; scan?: string; ok?: string; error?: string }; notice: Awaited<ReturnType<typeof searchInModule>> | null; canImport: boolean }) {
  const q = (query.q || "").trim();
  const flagged = query.flag === "1";
  const scanOnly = query.scan === "1";
  const loaded = await loadComparisons();
  const found = searchComparisons(loaded, q);
  const matched = found.rows;
  const listed = matched.filter((row) => (!flagged || row.steep || Boolean(row.advisory) || row.estimated) && (!scanOnly || row.scannerRisk));
  const summary = summariseComparisons(listed);
  const shown = listed.slice(0, 200);
  const past = q ? searchPastAcd(await loadPrevious("ACD"), q) : { rows: [] as PreviousRow[], related: false, keywords: [] as string[] };
  const pastShown = past.rows.slice(0, 200);
  const relatedNote = relatedSearchNote(q, found.related, past.related, found.related ? found.keywords : past.keywords);
  const flagHref = flagged
    ? `/customs/previous-values?tab=compare${q ? `&q=${encodeURIComponent(q)}` : ""}`
    : `/customs/previous-values?tab=compare&flag=1${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  const exportBase = new URLSearchParams({ q, ...(flagged ? { flag: "1" } : {}) });
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <SearchBanner notice={notice} />
      <div className="page-head">
        <div>
          <p className="label">Customs Desk</p>
          <h1>Previous Values</h1>
          <p>Compare the original invoice value and full duty with the ACD value and duty payable. Search a consignee, client, reference, HS code, description or comment.</p>
        </div>
      </div>
      <div className="tabs">
        <Link className="tab" href="/customs/previous-values">Duty templates</Link>
        <Link className="tab" href="/customs/previous-values?tab=idf">IDF records</Link>
        <Link className="tab on" href="/customs/previous-values?tab=compare">ACD vs Original</Link>
      </div>
      <form className="search-line" action="/customs/previous-values" method="get">
        <input type="hidden" name="tab" value="compare" />
        {flagged ? <input type="hidden" name="flag" value="1" /> : null}
        <label className="field" style={{ flex: 1 }}>Search
          <input name="q" defaultValue={q} placeholder="APO 10X20FT, consignee, rail steel, 7216" />
        </label>
        <button className="btn" type="submit">Search</button>
        <Link className={flagged ? "btn" : "btn secondary"} href={flagHref}>{flagged ? "All comparisons" : "Steep cuts"}</Link>
        <Link className={scanOnly ? "btn" : "btn secondary"} href={`/customs/previous-values?tab=compare&scan=1${q ? `&q=${encodeURIComponent(q)}` : ""}`}>{scanOnly ? "All comparisons" : "Scanner risk"}</Link>
        <a className="btn secondary" href={`/api/customs/previous-values/comparisons/export?${exportBase}&format=xlsx`}>Excel</a>
        <a className="btn secondary" href={`/api/customs/previous-values/comparisons/export?${exportBase}&format=csv`}>CSV</a>
      </form>
      <section className="grid stats">
        <div className="stat"><span>Comparisons recorded</span><b>{summary.count}</b></div>
        <div className="stat"><span>Average FOB reduction</span><b>{summary.avgCutPct == null ? "—" : `${money(summary.avgCutPct)}%`}</b></div>
        <div className="stat"><span>Original duty vs ACD duty</span><b>{money(summary.originalDutyKes)} / {money(summary.acdDutyKes)}</b></div>
        <div className="stat"><span>Duty difference KES</span><b>{money(summary.dutyDiffKes)}</b></div>
        <div className="stat"><span>Flagged steep cuts</span><b>{summary.flagged}</b></div>
      </section>
      <p className="muted">Open a shipment to see which items were reduced. A steep cut is an FOB reduction of 30% or more, or an unusually low ACD FOB per kg. {listed.length > shown.length ? `Showing ${shown.length} of ${listed.length}. Export includes every match.` : ""}</p>
      {relatedNote ? <p className="flash">{relatedNote}</p> : null}
      <div className="table-scroll">
        <CompareTable rows={shown} />
      </div>
      {q ? (
        <section className="section">
          <h2>Related past ACD records (from Duty templates)</h2>
          <p className="muted">{past.rows.length ? `${past.rows.length} past ACD line${past.rows.length === 1 ? "" : "s"} match this search.` : "No past ACD duty lines match this search."}{past.rows.length > pastShown.length ? ` Showing ${pastShown.length}.` : ""}</p>
          <div className="table-scroll">
            <PastAcdTable rows={pastShown} />
          </div>
        </section>
      ) : null}
      {canImport ? (
        <form className="section" action="/api/customs/previous-values/comparisons/import" method="post" encType="multipart/form-data">
          <h2>Import comparisons</h2>
          <p className="muted">CSV or JSON of paired original invoice and ACD lines. A shipment already stored is left unchanged.</p>
          <label className="field">File<input type="file" name="file" accept=".csv,.json,text/csv,application/json" required /></label>
          <button className="btn" type="submit">Import</button>
        </form>
      ) : null}
    </>
  );
}

function CompareTable({ rows }: { rows: AcdComparison[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Consignee</th>
          <th>Client</th>
          <th>Reference</th>
          <th>Original FOB USD</th>
          <th>Original full duty KES</th>
          <th>ACD FOB USD</th>
          <th>ACD duty payable KES</th>
          <th>FOB cut USD</th>
          <th>FOB cut %</th>
          <th>Duty difference KES</th>
          <th>Flag</th>
          <th>Comment</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <Fragment key={row.id}>
            <tr>
              <td>{row.recordDate ? formatDisplayDate(row.recordDate) : "—"}</td>
              <td>{row.consignee || "—"}</td>
              <td>{row.clientGroup || "—"}</td>
              <td>{row.reference || "—"}</td>
              <td className="num">{row.estimated ? "No invoice" : money(row.originalFobUsd)}</td>
              <td className="num">{row.estimated ? "—" : money(row.originalDutyKes)}</td>
              <td className="num">{money(row.acdFobUsd)}</td>
              <td className="num">{money(row.acdDutyKes)}</td>
              <td className="num">{money(row.fobCutUsd)}</td>
              <td className="num">{row.fobCutPct == null ? "—" : `${money(row.fobCutPct)}%`}</td>
              <td className="num">{money(row.dutyDiffKes)}</td>
              <td>{row.steep || row.advisory || row.estimated ? <span className="pill amber" title={row.flagReason || "Steep cut"} style={{ whiteSpace: "nowrap" }}>{row.estimated ? "Estimated" : "Steep cut"}</span> : "—"}</td>
              <td className="comment-cell">{row.comment || "—"}</td>
            </tr>
            {row.advisory ? <tr><td colSpan={13}><span className="pill amber note">{row.advisory}</span></td></tr> : null}
            {row.missingDocsReason ? <tr><td colSpan={13}>Original documents not available. Reason: {row.missingDocsReason}. Proceeded by {row.missingDocsBy || "—"}.</td></tr> : null}
            {row.scannerRisk ? <tr><td colSpan={13}><span className="pill red">SCANNER RISK</span> {row.scannerRiskNote}</td></tr> : null}
            {row.checkNotes ? <tr><td colSpan={13}>{row.checkNotes}</td></tr> : null}
            <tr>
              <td colSpan={13}>
                <details>
                  <summary>Line breakdown for {row.reference || row.consignee || "this shipment"}</summary>
                  {row.comment ? <p className="comment-full">{row.comment}</p> : null}
                  <p><PriceCheckButton comparisonId={row.id} /></p>
                  <table>
                    <thead>
                      <tr>
                        <th>Description</th>
                        <th>HS code</th>
                        <th>Gross kg</th>
                        <th>Original FOB</th>
                        <th>Original FOB/kg</th>
                        <th>Original duty KES</th>
                        <th>ACD FOB</th>
                        <th>ACD FOB/kg</th>
                        <th>ACD duty KES</th>
                        <th>Reduction %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {row.lines.map((line) => (
                        <Fragment key={line.id}>
                        <tr>
                          <td>{line.description || "—"}</td>
                          <td>{line.hsCode || "—"}</td>
                          <td className="num">{money(line.grossKg, 3)}</td>
                          <td className="num">{money(line.originalFobUsd)}</td>
                          <td className="num">{money(line.originalFobPerKg, 4)}</td>
                          <td className="num">{money(line.originalDutyKes)}</td>
                          <td className="num">{money(line.acdFobUsd)}</td>
                          <td className="num">{money(line.acdFobPerKg, 4)}</td>
                          <td className="num">{money(line.acdDutyKes)}</td>
                        <td className="num">{line.reductionPct == null ? "—" : `${money(line.reductionPct)}%`}</td>
                      </tr>
                      {line.advisory || line.benchmarkLow != null ? (
                        <tr>
                          <td colSpan={10}>
                            {line.advisory ? <span className="pill amber note">{line.advisory}</span> : null}
                            {line.benchmarkLow != null ? <div className="muted">Comparable price ${line.benchmarkLow.toFixed(2)}–${(line.benchmarkHigh ?? line.benchmarkLow).toFixed(2)}/kg ({line.benchmarkSource || "benchmark"}). Declared {line.acdFobPerKg == null ? "—" : `$${line.acdFobPerKg.toFixed(2)}/kg`}.</div> : null}
                            {line.priceLinks ? <div className="muted">{line.priceLinks}</div> : null}
                          </td>
                        </tr>
                      ) : null}
                        </Fragment>
                    ))}
                    </tbody>
                  </table>
                </details>
              </td>
            </tr>
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

function PastAcdTable({ rows }: { rows: PreviousRow[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Reference / source</th>
          <th>Description</th>
          <th>HS code</th>
          <th>Gross kg</th>
          <th>ACD FOB USD</th>
          <th>FOB/kg</th>
          <th>Import duty %</th>
          <th>Line taxes KES</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.rowId}>
            <td>{row.recordDate ? formatDisplayDate(row.recordDate) : "—"}</td>
            <td>{row.reference || row.sourceLabel || "—"}<div className="muted">{row.clientGroup || row.consignee || ""}</div></td>
            <td>{row.description || "—"}</td>
            <td>{row.hsCode || "—"}</td>
            <td className="num">{money(row.grossKg, 3)}</td>
            <td className="num">{money(row.fobUsd)}</td>
            <td className="num">{money(row.fobPerKgUsd, 4)}</td>
            <td className="num">{money(row.correctedDutyPct ?? row.importDutyPct, 3)}</td>
            <td className="num">{money(row.lineTaxesKes)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HsFlag({ alarm }: { alarm: HsAlarm | undefined }) {
  if (!alarm) return null;
  return <div><span className="pill amber note">{alarm.text}</span></div>;
}

function AcdTable({ rows, head, alarms }: { rows: PreviousRow[]; head: (key: PreviousSort, label: string) => ReactNode; alarms: Map<string, HsAlarm> }) {
  return (
    <table>
      <thead>
        <tr>
          <th>{head("date", "Date")}</th>
          <th>{head("client", "Client")}</th>
          <th>Consignee</th>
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
            <td>{displayConsignee(row) || "—"}</td>
            <td>
              {row.description || "—"}
              {row.correctedHs ? <div><span className="pill green" title={row.note || "Customs Desk correction"}>Corrected: {row.correctedHs} {row.correctedDutyPct ?? "—"}%</span>{row.note ? <details><summary className="muted">Note</summary><p>{row.note}</p></details> : null}</div> : null}
              <HsFlag alarm={alarms.get(row.rowId)} />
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

function IdfTable({ rows, head, alarms }: { rows: PreviousRow[]; head: (key: PreviousSort, label: string) => ReactNode; alarms: Map<string, HsAlarm> }) {
  return (
    <table>
      <thead>
        <tr>
          <th>{head("date", "Date")}</th>
          <th>{head("client", "Client")}</th>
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
            <td>{row.clientGroup || "—"}</td>
            <td>{displayConsignee(row) || "—"}</td>
            <td>{row.supplier || "—"}</td>
            <td>{row.description || "—"}<HsFlag alarm={alarms.get(row.rowId)} /></td>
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
