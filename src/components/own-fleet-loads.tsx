import { formatNairobiStamp } from "@/lib/dates";
import { fieldYardMatches } from "@/lib/field-loading";
import { ownFleetStationChips } from "@/lib/own-fleet-loads";
import { canReleaseOwnFleetReservation, type Principal } from "@/lib/permissions";
import type { OwnFleetBoard } from "@/server/own-fleet-loads";
import { Tabs } from "@/components/tabs";

function kgText(weightKg: number | null): string {
  if (weightKg == null) return "—";
  return Math.round(weightKg).toLocaleString("en-KE");
}

function stationHref(station: string): string {
  if (!station || station === "all") return "/";
  return `/?station=${encodeURIComponent(station)}`;
}

export function OwnFleetLoadsPanel({ user, board, station, ok, error }: { user: Principal; board: OwnFleetBoard; station?: string; ok?: string; error?: string }) {
  const { rows, unknownWeight, settings } = board;
  const chips = ownFleetStationChips(rows);
  const activeStation = chips.some((item) => item.key === station) ? (station || "") : "";
  const visible = rows.filter((row) => fieldYardMatches({ locationKey: row.stationKey }, activeStation));
  const rules = settings.destinations.map((rule) => `${rule.name}: ${rule.anyWeight ? "any weight" : `under ${rule.weightThresholdKg?.toLocaleString("en-KE")} kg`}`).join(" · ");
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
      {visible.length === 0 ? <p className="muted">{rows.length ? "No matching inland loads at this station." : "No matching inland loads right now."}</p> : null}
      <div className="own-fleet-cards">
        {visible.map((row) => (
          <article key={row.containerId} className={`own-fleet-card ${row.stage === "pending" ? "ready" : row.missing === "do" ? "pending-do" : ""}`}>
            <div className="own-fleet-card-head">
              <b>{row.containerNumber}</b>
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
            </dl>
            {row.reservedByName ? (
              <p className="own-fleet-reserved">Reserved by {row.reservedByName} · {formatNairobiStamp(row.reservedAt)}</p>
            ) : null}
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
                <td>{row.containerNumber}</td>
                <td>{row.blNumber}</td>
                <td>{row.partyLabel}</td>
                <td>{row.entryLabel}</td>
                <td className="num">{kgText(row.weightKg)}</td>
                <td>{row.destination}</td>
                <td>{row.stageLabel}</td>
                <td><span className="pill ink own-fleet-station">{row.stationBadge}</span></td>
                <td className="num">{row.daysSinceDo == null ? "—" : row.daysSinceDo}</td>
                <td>
                  {row.reservedByName ? <span>Reserved by {row.reservedByName}</span> : null}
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
