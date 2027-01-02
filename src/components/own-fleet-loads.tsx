"use client";

import { useMemo, useState } from "react";
import { formatNairobiStamp, nairobiToday } from "@/lib/dates";
import { fieldYardMatches } from "@/lib/field-loading";
import { ownFleetStationChips, type OwnFleetMatchRow, type OwnFleetSettings } from "@/lib/own-fleet-loads";
import { canReleaseOwnFleetReservation, type Principal } from "@/lib/permissions";
import { OwnFleetPrintActions } from "@/components/own-fleet-print";
import { Tabs } from "@/components/tabs";
import { SpecialCargoTag } from "@/components/special-cargo-tag";

function kgText(weightKg: number | null): string {
  if (weightKg == null) return "—";
  return Math.round(weightKg).toLocaleString("en-KE");
}

function stationHref(station: string): string {
  if (!station || station === "all") return "/";
  return `/?station=${encodeURIComponent(station)}`;
}

export function OwnFleetLoadsPanel({
  user,
  board,
  station,
  ok,
  error,
}: {
  user: Principal;
  board: { rows: OwnFleetMatchRow[]; unknownWeight: number; settings: OwnFleetSettings };
  station?: string;
  ok?: string;
  error?: string;
}) {
  const { rows, unknownWeight, settings } = board;
  const chips = ownFleetStationChips(rows);
  const activeStation = chips.some((item) => item.key === station) ? (station || "") : "";
  const visible = rows.filter((row) => fieldYardMatches({ locationKey: row.stationKey }, activeStation));
  const rules = settings.destinations.map((rule) => `${rule.name}: ${rule.anyWeight ? "any weight" : `under ${rule.weightThresholdKg?.toLocaleString("en-KE")} kg`}`).join(" · ");
  const [selected, setSelected] = useState<string[]>([]);
  const visibleIds = useMemo(() => visible.map((row) => row.containerId), [visible]);
  const selectedVisible = selected.filter((id) => visibleIds.includes(id));
  const allSelected = visibleIds.length > 0 && selectedVisible.length === visibleIds.length;

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function toggleAll() {
    setSelected(allSelected ? [] : visibleIds);
  }

  return (
    <section className="section own-fleet-panel">
      {ok ? <p className="flash good">{ok}</p> : null}
      {error ? <p className="flash bad">{error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Own fleet</p>
          <h2>Light loads for CK trucks</h2>
          <p>CARGOKING EXPRESS LTD trucks. {rules}. Ready to load is listed first, then the lightest.</p>
        </div>
        <span className="pill ink">{visible.length}</span>
      </div>
      {unknownWeight > 0 ? <p className="muted">{unknownWeight} container{unknownWeight === 1 ? "" : "s"} with no weight</p> : null}
      <Tabs className="yards" tabs={chips.map((item) => ({
        href: stationHref(item.key),
        label: item.label,
        count: item.count,
        active: item.key === "all" ? !activeStation : item.key === activeStation,
      }))} />
      {visible.length ? (
        <label className="own-fleet-select-all">
          <input type="checkbox" checked={allSelected} onChange={toggleAll} />
          Select all
        </label>
      ) : null}
      <OwnFleetPrintActions selectedIds={selectedVisible} station={activeStation} today={nairobiToday()} />
      {visible.length === 0 ? <p className="muted">{rows.length ? "No matching inland loads at this station." : "No matching inland loads right now."}</p> : null}
      <div className="own-fleet-cards">
        {visible.map((row) => (
          <article key={row.containerId} className={`own-fleet-card ${row.stage === "pending" ? "ready" : row.missing === "do" ? "pending-do" : ""}`}>
            <div className="own-fleet-card-head">
              <label className="own-fleet-check">
                <input type="checkbox" checked={selectedVisible.includes(row.containerId)} onChange={() => toggle(row.containerId)} />
                <b>{row.containerNumber}</b>
                <SpecialCargoTag label={row.specialTag} />
              </label>
              <div className="own-fleet-card-badges">
                <span className="pill ink own-fleet-station">{row.stationBadge}</span>
                <span className={`pill ${row.stage === "pending" ? "green" : row.missing === "do" ? "amber" : "ink"}`}>{row.stageLabel}</span>
              </div>
            </div>
            <dl>
              <div><dt>BL</dt><dd>{row.blNumber}</dd></div>
              <div><dt>Consignee</dt><dd>{row.partyLabel}</dd></div>
              <div><dt>Entry</dt><dd>{row.entryLabel}</dd></div>
              <div><dt>Weight (kg)</dt><dd>{kgText(row.weightKg)}</dd></div>
              <div><dt>Destination</dt><dd>{row.destination}</dd></div>
              <div><dt>Station</dt><dd>{row.stationBadge}</dd></div>
              <div><dt>Days since D.O.</dt><dd>{row.daysSinceDo == null ? "—" : row.daysSinceDo}</dd></div>
              <div><dt>Reservation</dt><dd>{row.reservedByName ? `Reserved by ${row.reservedByName} · ${formatNairobiStamp(row.reservedAt)}` : "Not reserved"}</dd></div>
            </dl>
            <div className="row">
              {!row.reservedById ? (
                <form action="/api/own-fleet" method="post">
                  <input type="hidden" name="action" value="reserve" />
                  <input type="hidden" name="containerId" value={row.containerId} />
                  {activeStation ? <input type="hidden" name="station" value={activeStation} /> : null}
                  <button className="btn" type="submit">Reserve for CK truck</button>
                </form>
              ) : canReleaseOwnFleetReservation(user, row.reservedById) ? (
                <form action="/api/own-fleet" method="post">
                  <input type="hidden" name="action" value="release" />
                  <input type="hidden" name="containerId" value={row.containerId} />
                  {activeStation ? <input type="hidden" name="station" value={activeStation} /> : null}
                  <button className="btn secondary" type="submit">Release reservation</button>
                </form>
              ) : (
                <span className="pill amber">Taken</span>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="table-scroll own-fleet-table">
        <table>
          <thead>
            <tr>
              <th>
                <label className="own-fleet-check">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" />
                </label>
              </th>
              <th>Container</th>
              <th>BL</th>
              <th>Consignee</th>
              <th>Entry</th>
              <th>Weight (kg)</th>
              <th>Destination</th>
              <th>Stage</th>
              <th>Station</th>
              <th>Days since D.O.</th>
              <th>Reservation</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={`t-${row.containerId}`}>
                <td>
                  <label className="own-fleet-check">
                    <input type="checkbox" checked={selectedVisible.includes(row.containerId)} onChange={() => toggle(row.containerId)} aria-label={`Select ${row.containerNumber}`} />
                  </label>
                </td>
                <td>{row.containerNumber} <SpecialCargoTag label={row.specialTag} /></td>
                <td>{row.blNumber}</td>
                <td>{row.partyLabel}</td>
                <td>{row.entryLabel}</td>
                <td className="num">{kgText(row.weightKg)}</td>
                <td>{row.destination}</td>
                <td>{row.stageLabel}</td>
                <td><span className="pill ink own-fleet-station">{row.stationBadge}</span></td>
                <td className="num">{row.daysSinceDo == null ? "—" : row.daysSinceDo}</td>
                <td>
                  {row.reservedByName ? <span>Reserved by {row.reservedByName}</span> : <span className="muted">Not reserved</span>}
                  {!row.reservedById ? (
                    <form action="/api/own-fleet" method="post">
                      <input type="hidden" name="action" value="reserve" />
                      <input type="hidden" name="containerId" value={row.containerId} />
                      {activeStation ? <input type="hidden" name="station" value={activeStation} /> : null}
                      <button className="btn tiny" type="submit">Reserve for CK truck</button>
                    </form>
                  ) : canReleaseOwnFleetReservation(user, row.reservedById) ? (
                    <form action="/api/own-fleet" method="post">
                      <input type="hidden" name="action" value="release" />
                      <input type="hidden" name="containerId" value={row.containerId} />
                      {activeStation ? <input type="hidden" name="station" value={activeStation} /> : null}
                      <button className="btn secondary tiny" type="submit">Release</button>
                    </form>
                  ) : (
                    <span className="pill amber">Taken</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
