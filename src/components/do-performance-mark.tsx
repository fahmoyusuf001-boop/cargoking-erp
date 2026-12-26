import Link from "next/link";
import { formatDisplayDate, formatNairobiStamp, isoDate } from "@/lib/dates";
import {
  durationPhrase,
  formatDuration,
  formatTarget,
  toneLabel,
  weeklyTrend,
  type DoScore,
  type PerformanceSort,
  type PerformanceSummary,
  type StepRule,
  type WeekPoint,
} from "@/lib/do-performance";

function when(step: { at: Date | null; dateOnly: boolean; by: string }): string {
  if (!step.at || Number.isNaN(step.at.getTime())) return "No timestamp";
  try {
    const stamp = step.dateOnly ? formatDisplayDate(isoDate(step.at)) : formatNairobiStamp(step.at);
    if (!stamp || stamp === "—") return "No timestamp";
    return step.by ? `${step.by} · ${stamp}` : stamp;
  } catch {
    return "No timestamp";
  }
}

export function DoPerformanceMark({ score }: { score: DoScore }) {
  return (
    <div className="do-perf" id={`perf-${score.blNumber}`}>
      <p>
        <b>{formatDuration(score.totalCalendarMs)}</b> on the clock
        {score.totalWorkingMs != null ? <> · <b>{formatDuration(score.totalWorkingMs)}</b> in office hours</> : null}
        {score.score != null ? <> · <b>{score.score}%</b> of steps on target ({score.onTimeCount} of {score.measuredCount})</> : null}
        {score.tone ? <span className={`pill ${score.tone}`}>{toneLabel(score.tone)}</span> : null}
      </p>
      {score.stuck ? (
        <p>Currently on <b>{score.stuck.label}</b> for {formatDuration(score.stuck.calendarMs)} on the clock ({formatDuration(score.stuck.workingMs)} in office hours). Owner: {score.stuck.ownerLabel}.</p>
      ) : null}
      <ol className="do-steps">
        {score.steps.map((step) => (
          <li key={step.key} className={step.slowest ? "slow" : undefined}>
            <b>{step.label}{step.slowest ? " · slowest" : ""}</b>
            <span>
              {step.missing ? "No timestamp" : step.outOfOrder ? `Recorded before ${score.steps.find((item) => item.key === step.fromKey)?.label || "the previous step"} (${formatDuration(step.calendarMs)})` : step.calendarMs == null ? "Start of the clock" : durationPhrase(step.workingMs, step.calendarMs)}
              {step.targetMinutes != null && step.scored ? ` · target ${formatTarget(step.targetMinutes)}` : ""}
              {step.tone ? <span className={`pill ${step.tone}`}>{toneLabel(step.tone)}</span> : null}
              {" · "}{when(step)}
              {" · Owner "}{step.ownerLabel}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function DoLiveMark({ score }: { score: DoScore }) {
  if (!score.stuck && score.totalCalendarMs == null) return null;
  return (
    <div className="do-perf">
      <p>
        {formatDuration(score.totalCalendarMs)} so far
        {score.score != null ? ` · ${score.score}% of steps on target` : ""}
        {score.tone ? <span className={`pill ${score.tone}`}>{toneLabel(score.tone)}</span> : null}
      </p>
      {score.stuck ? <p>Stuck on <b>{score.stuck.label}</b> for {formatDuration(score.stuck.calendarMs)}. Owner: {score.stuck.ownerLabel}.</p> : null}
    </div>
  );
}

function BarChart({ steps }: { steps: PerformanceSummary["steps"] }) {
  const rows = steps.filter((step) => step.measured > 0 && step.averageComparedMs != null);
  if (!rows.length) return <p className="muted">No measured steps in this period.</p>;
  const max = Math.max(...rows.map((step) => Math.max(step.averageComparedMs || 0, (step.targetMinutes || 0) * 60 * 1000)), 1);
  const width = 720;
  const height = rows.length * 32 + 8;
  return (
    <svg className="do-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Average time per step">
      {rows.map((step, index) => {
        const y = 6 + index * 32;
        const bar = ((step.averageComparedMs || 0) / max) * 420;
        const target = step.targetMinutes == null ? null : (step.targetMinutes * 60 * 1000 / max) * 420;
        return (
          <g key={step.key}>
            <text x="0" y={y + 14} fontSize="12">{step.label}</text>
            <rect x="168" y={y} width={Math.max(bar, 1)} height="18" rx="3" fill={step.tone === "red" ? "#9b2c2c" : step.tone === "amber" ? "#b7791f" : "#1f4e79"} />
            {target != null ? <line x1={168 + target} x2={168 + target} y1={y - 2} y2={y + 22} stroke="#1a202c" strokeWidth="1.5" /> : null}
            <text x={176 + bar} y={y + 14} fontSize="11">{formatDuration(step.averageComparedMs)}</text>
          </g>
        );
      })}
    </svg>
  );
}

function TrendChart({ points }: { points: WeekPoint[] }) {
  if (!points.length) return <p className="muted">No issued delivery orders in this period.</p>;
  const width = 720;
  const height = 180;
  const max = Math.max(...points.map((point) => point.hours), 1);
  const step = points.length === 1 ? 0 : (width - 80) / (points.length - 1);
  const coords = points.map((point, index) => {
    const x = 48 + index * step;
    const y = 20 + (1 - point.hours / max) * 120;
    return { ...point, x, y };
  });
  const line = coords.map((point) => `${point.x},${point.y}`).join(" ");
  return (
    <svg className="do-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Processing time by week">
      <polyline fill="none" stroke="#1f4e79" strokeWidth="2" points={line} />
      {coords.map((point) => (
        <g key={point.week}>
          <circle cx={point.x} cy={point.y} r="4" fill="#1f4e79" />
          <text x={point.x} y={point.y - 8} fontSize="11" textAnchor="middle">{point.hours.toFixed(1)} h</text>
          <text x={point.x} y="168" fontSize="11" textAnchor="middle">{point.label}</text>
        </g>
      ))}
    </svg>
  );
}

function sortHref(base: string, sort: PerformanceSort, current: PerformanceSort, dir: "asc" | "desc"): string {
  const next = current === sort && dir === "desc" ? "asc" : "desc";
  const url = new URL(base, "http://redirect.invalid");
  url.searchParams.set("sort", sort);
  url.searchParams.set("dir", next);
  return `${url.pathname}${url.search}`;
}

export function DoPerformancePanel({
  summary,
  rows,
  rules,
  clients,
  client,
  from,
  to,
  sort,
  dir,
  canEdit,
  basePath,
}: {
  summary: PerformanceSummary;
  rows: DoScore[];
  rules: StepRule[];
  clients: string[];
  client: string;
  from: string;
  to: string;
  sort: PerformanceSort;
  dir: "asc" | "desc";
  canEdit: boolean;
  basePath: string;
}) {
  const query = new URLSearchParams({ tab: "performance", from, to, sort, dir });
  if (client && client.toLowerCase() !== "all") query.set("client", client);
  const here = `${basePath}?${query.toString()}`;
  const clientHref = (next: string) => {
    const params = new URLSearchParams({ tab: "performance", from, to, sort, dir });
    if (next !== "all") params.set("client", next);
    return `${basePath}?${params.toString()}`;
  };
  return (
    <>
      <form className="row" method="get">
        <input type="hidden" name="tab" value="performance" />
        {client && client.toLowerCase() !== "all" ? <input type="hidden" name="client" value={client} /> : null}
        <label className="field">From<input type="date" name="from" defaultValue={from} /></label>
        <label className="field">To<input type="date" name="to" defaultValue={to} /></label>
        <button className="btn" type="submit">Apply</button>
      </form>
      <div className="tabs">
        <Link href={clientHref("all")} className={!client || client.toLowerCase() === "all" ? "tab on" : "tab"}>All clients</Link>
        {clients.map((name) => (
          <Link key={name} href={clientHref(name)} className={client.toUpperCase() === name.toUpperCase() ? "tab on" : "tab"}>{name}</Link>
        ))}
      </div>
      <section className="section" id="do-performance">
        <h2>What this means</h2>
        <p>{summary.coaching}</p>
        <p className="muted">Office hours are Monday to Friday, 08:00 to 17:00, Africa/Nairobi. A step is on time when that office time is within the target. If the wait falls entirely outside those hours, a target shorter than one working day is judged on the clock, and a longer target stays on time until office time starts. Received, ETA, discharge and gate in are calendar dates with no clock time. The black mark on each bar is the target.</p>
      </section>
      <div className="stats">
        <div className="stat"><span>DOs issued</span><b>{summary.issuedCount}</b></div>
        <div className="stat"><span>Average processing</span><b>{formatDuration(summary.averageCalendarMs)}</b><small>{formatDuration(summary.averageWorkingMs)} in office hours</small></div>
        <div className="stat"><span>Median processing</span><b>{formatDuration(summary.medianCalendarMs)}</b><small>{formatDuration(summary.medianWorkingMs)} in office hours</small></div>
        <div className="stat"><span>Slowest step</span><b>{summary.slowestStep?.label || "—"}</b></div>
        <div className="stat"><span>On time</span><b>{summary.percent == null ? "—" : `${summary.percent}%`}</b><small>{summary.measured ? `${summary.onTime} of ${summary.measured}` : "No measured steps"}</small></div>
      </div>
      <section className="section">
        <h2>Average time per step</h2>
        <BarChart steps={summary.steps} />
      </section>
      <section className="section">
        <h2>Processing time by week</h2>
        <TrendChart points={weeklyTrend(rows)} />
      </section>
      <section className="section">
        <h2>People and their steps</h2>
        <table>
          <thead>
            <tr><th>Step</th><th>Owner</th><th>Average</th><th>Target</th><th>On time</th><th>Status</th></tr>
          </thead>
          <tbody>
            {summary.steps.map((step) => (
              <tr key={step.key}>
                <td>{step.label}</td>
                <td>{step.ownerLabel}{step.role ? <small style={{ display: "block" }}>{step.role}</small> : null}</td>
                <td>{step.measured ? formatDuration(step.averageComparedMs) : "—"}</td>
                <td>{formatTarget(step.targetMinutes)}</td>
                <td>{step.measured ? `${step.onTime} of ${step.measured} (${step.percent}%)` : "—"}</td>
                <td>{step.tone ? <span className={`pill ${step.tone}`}>{toneLabel(step.tone)}</span> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="section">
        <h2>Slowest delivery orders</h2>
        <p className="muted">The ten longest in this period. Choose a column to reorder them.</p>
        <table>
          <thead>
            <tr>
              <th><Link href={sortHref(here, "bl", sort, dir)}>BL</Link></th>
              <th><Link href={sortHref(here, "client", sort, dir)}>Consignee</Link></th>
              <th><Link href={sortHref(here, "time", sort, dir)}>Total time</Link></th>
              <th><Link href={sortHref(here, "working", sort, dir)}>Office hours</Link></th>
              <th><Link href={sortHref(here, "score", sort, dir)}>Score</Link></th>
              <th><Link href={sortHref(here, "step", sort, dir)}>Slowest step</Link></th>
              <th>Owner</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td><Link href={`/delivery/${row.id}`}>{row.blNumber}</Link></td>
                <td>{row.consignee || "—"}</td>
                <td>{formatDuration(row.totalCalendarMs)}</td>
                <td>{formatDuration(row.totalWorkingMs)}</td>
                <td>{row.score == null ? "—" : `${row.score}%`}{row.tone ? <span className={`pill ${row.tone}`}>{toneLabel(row.tone)}</span> : null}</td>
                <td>{row.slowest ? `${row.slowest.label} · ${formatDuration(row.slowest.comparedMs)}` : "—"}</td>
                <td>{row.slowest?.ownerLabel || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="muted">No issued delivery orders in this period.</p> : null}
        {rows.map((row) => (
          <article key={`${row.id}-mark`} className="section">
            <h3><Link href={`/delivery/${row.id}`}>{row.blNumber}</Link> · {row.client}</h3>
            <DoPerformanceMark score={row} />
          </article>
        ))}
      </section>
      {canEdit ? (
        <section className="section">
          <h2>Targets and owners</h2>
          <p className="muted">An admin can change these. Zayyana owns the issued file and the guarantee oversight. Halima runs the desk, with Anzal as her backup.</p>
          <form action="/api/delivery/performance" method="post">
            <input type="hidden" name="from" value={from} />
            <input type="hidden" name="to" value={to} />
            <input type="hidden" name="client" value={client} />
            {rules.map((rule) => {
              const hours = rule.targetMinutes == null ? 0 : Math.floor(rule.targetMinutes / 60);
              const minutes = rule.targetMinutes == null ? 0 : rule.targetMinutes % 60;
              return (
                <div key={rule.key} className="field-card">
                  <b>{rule.label}</b>
                  {rule.targetMinutes == null ? <p className="muted">Starts the clock. No target.</p> : (
                    <div className="row">
                      <label className="field">Hours<input name={`hours_${rule.key}`} type="number" min="0" defaultValue={hours} /></label>
                      <label className="field">Minutes<input name={`minutes_${rule.key}`} type="number" min="0" max="59" defaultValue={minutes} /></label>
                    </div>
                  )}
                  <label className="field">Role<input name={`role_${rule.key}`} defaultValue={rule.role} required /></label>
                  <label className="field">Owner<input name={`owners_${rule.key}`} defaultValue={rule.owners.join(", ")} required /></label>
                  <label className="field">Backup<input name={`backup_${rule.key}`} defaultValue={rule.backup} /></label>
                </div>
              );
            })}
            <button className="btn" type="submit">Save targets and owners</button>
          </form>
        </section>
      ) : <p className="muted">This is the team view. An admin can change the targets and the owners.</p>}
    </>
  );
}
