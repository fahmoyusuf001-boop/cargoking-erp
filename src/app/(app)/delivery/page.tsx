import Link from "next/link";
import { redirect } from "next/navigation";
import { BlMark } from "@/components/bl-mark";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";
import { ClearDoEntryAlert } from "@/components/clear-do-alert";
import { ShippingLineEdit } from "@/components/shipping-line-edit";
import { Tabs } from "@/components/tabs";
import { seesDoEntryAlert, can, isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { EstDate } from "@/components/est-date";
import { formatDisplayDate, formatNairobiDateTime, nairobiToday } from "@/lib/dates";
import { daysWaited, daysWaitedTone, delayedOverFiveDays, depositPending, doCurrentStatus, doShippingLineName, entryRegisteredAwaitingDo, lodgedOverTwoDays, matchesDoSearch, matchesDoShippingLine, paidNotLodged } from "@/lib/office";
import { doStatusPdfFileName, doStatusPdfHref, doStatusViewNote, parseDoStatusFilters } from "@/lib/do-status-report";
import { DoStatusPdfActions } from "@/components/do-status-pdf-actions";
import { fieldConsigneeName } from "@/lib/field-loading";
import { statementClientTabs } from "@/lib/office";
import { DoLiveMark, DoPerformancePanel } from "@/components/do-performance-mark";
import { IssuedDoRecord } from "@/components/issued-do-record";
import { parsePeriod, parseSort, scoreListed, slowestTen } from "@/lib/do-performance";
import { ContainerDeposits } from "@/components/container-deposits";
import { SearchBanner } from "@/components/search-banner";
import { countDeposits } from "@/server/deposits";
import { countUnseenDoEntryAlerts, listDelivery, listTelexPending } from "@/server/flow-store";
import { searchInModule } from "@/server/module-search";
import { getDoPerformanceRules, loadDoPerformance, stepActorsByBl } from "@/server/do-performance";

export const dynamic = "force-dynamic";

const FILE_TABS = [
  ["fresh", "Fresh Files"],
  ["approval", "Pending Approval"],
  ["approved", "Approved Payments"],
  ["status", "D.O Status"],
  ["telex", "Telex pending"],
  ["issued", "D.O Issued"],
  ["rejected", "Rejected"],
] as const;

const TABS = [...FILE_TABS, ["deposits", "Container deposits paid"], ["performance", "D.O Performance"]] as const;

export default async function DeliveryPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string; q?: string; find?: string; client?: string; from?: string; to?: string; sort?: string; dir?: string; deposit?: string; line?: string; view?: string; delayed5d?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "DELIVERY", "view")) redirect("/");
  const query = await searchParams;
  const asked = query.tab === "pending" ? "fresh" : query.tab;
  const tab = TABS.some((item) => item[0] === asked) ? (asked as (typeof TABS)[number][0]) : "fresh";
  const [fresh, approval, approved, status, issued, rejected, open] = await Promise.all([
    listDelivery(user, "fresh"),
    listDelivery(user, "approval"),
    listDelivery(user, "approved"),
    listDelivery(user, "status"),
    listDelivery(user, "issued"),
    listDelivery(user, "rejected"),
    tab === "status" ? listDelivery(user, "open") : Promise.resolve({ today: "", rows: [] as Awaited<ReturnType<typeof listDelivery>>["rows"] }),
  ]);
  const editable = can(user, "DELIVERY", "edit");
  const lists = { fresh, approval, approved, status, issued, rejected };
  const fileTab = tab === "performance" || tab === "telex" || tab === "deposits" ? null : tab;
  const filters = parseDoStatusFilters(query);
  const view = filters.view;
  const statusRows = tab === "status" && view === "entry-registered" ? open.rows.filter((row) => entryRegisteredAwaitingDo(row)) : fileTab ? lists[fileTab].rows : [];
  const rows = tab === "status" ? statusRows : fileTab ? lists[fileTab].rows : [];
  const period = parsePeriod(query.from, query.to);
  const sort = parseSort(query.sort);
  const dir = query.dir === "asc" ? "asc" : "desc";
  const find = (query.find || "").trim();
  const [performance, clockRules, entryAlerts, telex, depositCounts, notice] = await Promise.all([
    tab === "performance" ? loadDoPerformance(user, { from: period.from, to: period.to, client: query.client || "all", label: period.label }) : Promise.resolve(null),
    fileTab === "issued" || fileTab === "status" ? getDoPerformanceRules() : Promise.resolve(null),
    seesDoEntryAlert(user) ? countUnseenDoEntryAlerts(user) : Promise.resolve(0),
    listTelexPending(user),
    countDeposits(user),
    find ? searchInModule(user, tab === "deposits" ? "deposits" : "delivery", find) : Promise.resolve(null),
  ]);
  const actors = clockRules ? await stepActorsByBl(rows.map((row) => row.id)) : new Map();
  const scoreOf = (row: (typeof rows)[number]) => clockRules ? scoreListed(row, clockRules, actors.get(row.id)) : null;
  if (tab !== "deposits" && notice?.tab && notice.tab !== tab && notice.tab !== "deposits") redirect(`/delivery?tab=${notice.tab}&find=${encodeURIComponent(find)}`);
  const q = filters.q;
  const visible = q ? rows.filter((row) => matchesDoSearch(q, row)) : rows;
  const client = filters.client;
  const line = filters.line;
  const delayed5d = filters.delayed5d;
  const statusToday = lists.status.today;
  const lineSource = tab === "status" && view === "entry-registered" ? rows : lists.status.rows;
  const lineChoices = [...new Set(lineSource.map((row) => doShippingLineName(row)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const matchesView = (row: (typeof rows)[number]) => view === "not-lodged" ? paidNotLodged(row) : view === "lodged-2d" ? lodgedOverTwoDays(row) : view === "entry-registered" ? entryRegisteredAwaitingDo(row) : true;
  const matchesLine = (row: (typeof rows)[number]) => tab !== "status" || matchesDoShippingLine(row, line);
  const matchesDelay = (row: (typeof rows)[number]) => tab !== "status" || !delayed5d || delayedOverFiveDays(row.dischargeDate, statusToday);
  const scoped = visible.filter((row) => matchesLine(row) && matchesDelay(row));
  const clientBase = tab === "status" ? scoped.filter(matchesView) : visible;
  const filtered = client.toLowerCase() === "all" ? clientBase : clientBase.filter((row) => row.clientLabel.toUpperCase() === client.toUpperCase());
  const pin = notice?.pinId;
  const shown = pin ? [...filtered].sort((a, b) => Number(b.id === pin) - Number(a.id === pin)) : filtered;
  const telexRows = pin ? [...telex].sort((a, b) => Number(b.id === pin) - Number(a.id === pin)) : telex;
  const statusParams = (next: { client?: string; view?: string }) => {
    const params = new URLSearchParams();
    params.set("tab", tab);
    if (q) params.set("q", q);
    const nextClient = next.client ?? client;
    if (nextClient.toLowerCase() !== "all") params.set("client", nextClient);
    if (tab === "status" && line.toLowerCase() !== "all") params.set("line", line);
    if (tab === "status" && delayed5d) params.set("delayed5d", "1");
    const nextView = next.view ?? view;
    if (tab === "status" && nextView !== "all") params.set("view", nextView);
    return `/delivery?${params.toString()}`;
  };
  const clientHref = (next: string) => statusParams({ client: next });
  const viewPool = (source: typeof lists.status.rows) => {
    const searched = q ? source.filter((row) => matchesDoSearch(q, row)) : source;
    const lined = searched.filter((row) => matchesDoShippingLine(row, line) && (!delayed5d || delayedOverFiveDays(row.dischargeDate, statusToday)));
    return client.toLowerCase() === "all" ? lined : lined.filter((row) => row.clientLabel.toUpperCase() === client.toUpperCase());
  };
  const viewCount = (next: "all" | "not-lodged" | "lodged-2d" | "entry-registered") => {
    if (next === "entry-registered") return viewPool(open.rows).filter((row) => entryRegisteredAwaitingDo(row)).length;
    const pool = viewPool(lists.status.rows);
    if (next === "not-lodged") return pool.filter((row) => paidNotLodged(row)).length;
    if (next === "lodged-2d") return pool.filter((row) => lodgedOverTwoDays(row)).length;
    return pool.length;
  };
  const pdfHref = doStatusPdfHref(filters);
  const pdfName = doStatusPdfFileName(view, nairobiToday());
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <SearchBanner notice={notice} />
      {entryAlerts > 0 ? <p className="warn">{entryAlerts} file{entryAlerts === 1 ? "" : "s"} entry registered - D.O pending</p> : null}
      <ClearDoEntryAlert show={entryAlerts > 0} />
      <SpecialCargoBanner />
      <div className="page-head">
        <div>
          <p className="label">Delivery Order</p>
          <h1>{TABS.find((item) => item[0] === tab)?.[1]}</h1>
          <p>Fresh files are discharged or gated in. Request payment, then Accounts approves it before it can be paid.</p>
        </div>
        {tab === "status" ? <DoStatusPdfActions href={pdfHref} fileName={pdfName} /> : null}
      </div>
      <Tabs tabs={TABS.map(([key, label]) => ({ href: `/delivery?tab=${key}`, label, count: key === "performance" ? performance?.files.length : key === "telex" ? telex.length : key === "deposits" ? depositCounts.pending : lists[key].rows.length, active: tab === key }))} />
      {performance ? (
        <DoPerformancePanel
          summary={performance.summary}
          rows={slowestTen(performance.files, sort, dir)}
          rules={performance.rules}
          clients={performance.clients}
          client={query.client || "all"}
          from={period.from}
          to={period.to}
          sort={sort}
          dir={dir}
          canEdit={isAdmin(user)}
          basePath="/delivery"
        />
      ) : null}
      {tab === "performance" || tab === "telex" || tab === "deposits" ? null : tab === "issued" ? (
        <form className="row" method="get">
          <input type="hidden" name="tab" value="issued" />
          {client.toLowerCase() !== "all" ? <input type="hidden" name="client" value={client} /> : null}
          <label className="field">Search client, BL, container or destination<input name="q" defaultValue={query.q || ""} /></label>
          <button className="btn" type="submit">Search</button>
        </form>
      ) : null}
      {fileTab && tab !== "issued" ? (
        <form className="row" method="get">
          <input type="hidden" name="tab" value={tab} />
          {client.toLowerCase() !== "all" ? <input type="hidden" name="client" value={client} /> : null}
          {tab === "status" && view !== "all" ? <input type="hidden" name="view" value={view} /> : null}
          <label className="field">Search client, BL, container or destination<input name="q" defaultValue={query.q || ""} /></label>
          {tab === "status" ? (
            <>
              <label className="field">Shipping Line
                <select name="line" defaultValue={line.toLowerCase() === "all" ? "all" : line}>
                  <option value="all">All shipping lines</option>
                  {lineChoices.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              <label><input type="checkbox" name="delayed5d" value="1" defaultChecked={delayed5d} /> Delayed &gt; 5 days</label>
            </>
          ) : null}
          <button className="btn" type="submit">Search</button>
        </form>
      ) : null}
      {tab === "status" ? <Tabs tabs={[
        { href: statusParams({ view: "all" }), label: "All", count: viewCount("all"), active: view === "all" },
        { href: statusParams({ view: "not-lodged" }), label: "Paid & Not Lodged", count: viewCount("not-lodged"), active: view === "not-lodged" },
        { href: statusParams({ view: "lodged-2d" }), label: "Lodged > 2 days", count: viewCount("lodged-2d"), active: view === "lodged-2d" },
        { href: statusParams({ view: "entry-registered" }), label: "Entry Registered", count: viewCount("entry-registered"), active: view === "entry-registered" },
      ]} /> : null}
      {tab === "status" && view === "entry-registered" ? <p className="muted">{doStatusViewNote("entry-registered")}</p> : null}
      {tab === "performance" || tab === "telex" || tab === "deposits" ? null : <Tabs tabs={[
        { href: clientHref("all"), label: "All my clients", count: (tab === "status" ? clientBase : visible).length, active: client.toLowerCase() === "all" },
        ...statementClientTabs((tab === "status" ? clientBase : visible).map((row) => row.clientLabel)).map((label) => ({
          href: clientHref(label),
          label,
          count: (tab === "status" ? clientBase : visible).filter((row) => row.clientLabel.toUpperCase() === label.toUpperCase()).length,
          active: client.toUpperCase() === label.toUpperCase(),
        })),
      ]} />}
      {tab === "deposits" ? <ContainerDeposits user={user} base="/delivery" query={query} notice={notice} /> : tab === "telex" ? (
        <section className="section">
          <p className="muted">These files are marked telex No. The reminder stops when telex is Yes.</p>
          <table>
            <thead><tr><th>BL</th><th>Consignee</th><th>Destination</th><th>Shipping line</th><th>Asked who</th><th>Follow-up</th><th>Days pending</th><th>Last note</th></tr></thead>
            <tbody>
              {telexRows.map((row) => (
                <tr key={row.id} className={row.id === pin ? "pin" : undefined}>
                  <td><Link href={`/delivery/${row.id}?tab=status`}><BlMark blNumber={row.blNumber} badge={row.containerBadge} /></Link></td>
                  <td>{fieldConsigneeName(row.consignee)}</td>
                  <td className="destination-cell">{row.destination}</td>
                  <td>{row.shippingLine}</td>
                  <td>{row.askedWho}</td>
                  <td>{row.followUp}</td>
                  <td>{row.days}</td>
                  <td>{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {telex.length === 0 ? <p className="muted">No telex is waiting.</p> : null}
        </section>
      ) : tab === "performance" ? null : tab === "issued" ? (
        <section className="section">
          <p className="muted">Issued delivery orders are kept here as a record. There is nothing left to do on them.</p>
          {shown.map((row) => (
            <div key={row.id} className={row.id === pin ? "card pin" : undefined}>
            <IssuedDoRecord mark={scoreOf(row)} record={{
              id: row.id,
              blNumber: row.blNumber,
              client: row.clientLabel,
              consignee: row.consigneeName,
              destination: row.destination,
              station: row.clearanceLabel,
              containers: row.containers,
              shippingLine: row.shippingLine,
              gateIn: row.gateInDate,
              discharge: row.dischargeDate,
              received: row.dateReceived,
              eta: row.eta,
              paidAt: row.paidAt,
              paidBy: row.paidByName,
              lodgedAt: row.lodgedAt,
              lodgedBy: row.lodgedByName,
              telexAt: row.telexAt,
              telexBy: row.telexBy,
              issuedAt: row.issuedAt,
              issuedBy: row.issuedByName,
              doExpiry: row.doExpiry,
              guaranteeExpiry: row.guaranteeExpiry,
              guaranteeNumber: row.guaranteeNumber,
              guaranteeDepot: row.guaranteeDepot,
              currency: row.currency,
              amount: row.amount,
              approvedAmount: row.approvedAmount,
              status: row.status,
              reviewedBy: row.reviewedBy,
              reviewedAt: row.reviewedAt,
              shippingFiles: row.shippingFiles,
              pops: row.pops,
              guaranteeFiles: row.guaranteeFiles,
              extras: row.extras,
            }} />
            </div>
          ))}
          {shown.length === 0 ? <p className="muted">No issued delivery orders.</p> : null}
        </section>
      ) : (
      <section className="section">
        <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Gate in</th><th>Storage</th><th>Consignee</th><th>Destination</th><th>Station</th><th>BL</th>{tab === "status" ? <th>D.O Current Status</th> : null}<th>Entry Registered</th><th>Cargo</th><th>Shipping</th><th>Days since discharge</th><th></th></tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id} className={[row.entryAlert ? "entry-alert" : row.urgent ? "priority" : "", row.id === pin ? "pin" : ""].filter(Boolean).join(" ") || undefined}>
                <td><EstDate value={row.gateInDate} estimated={row.gateEstimated} /></td>
                <td>{row.hold || (row.storage ? <span className={`pill ${row.storage.tone === "green" ? "green" : row.storage.tone === "amber" ? "amber" : "red"}`}>{row.storage.daysLeft < 0 ? `${Math.abs(row.storage.daysLeft)} overdue` : `${row.storage.daysLeft}d left`}</span> : "—")}{row.gateEstimated ? <> <span className="pill amber">Est.</span></> : null}</td>
                <td>{fieldConsigneeName(row.consigneeName)}</td>
                <td className="destination-cell">{row.destination}</td>
                <td>{row.clearanceLabel}</td>
                <td>
                  <Link href={`/delivery/${row.id}${tab === "status" ? "?tab=status" : ""}`}><BlMark blNumber={row.blNumber} badge={row.containerBadge} /></Link>
                  {row.additional ? <div className="pill amber">ADDITIONAL</div> : null}
                  {row.unpaidExtras.map((extra) => (
                    <div key={extra.id} className="pill amber">ADDITIONAL · {extra.label} · {extra.currency} {extra.amount.toLocaleString("en-KE")}</div>
                  ))}
                </td>
                {tab === "status" ? (
                  <td className="do-current-status">
                    {(() => {
                      const current = doCurrentStatus({ lodged: row.lodged, telexConfirmed: row.telexConfirmed });
                      const missingTelex = current.endsWith("No Telex");
                      return (
                        <>
                          {missingTelex ? <span className="do-status-missing">{current}</span> : current}
                          {depositPending({ depositNeeded: row.depositNeeded, hasDepositProof: row.hasDepositProof }) ? <div className="pill amber">Deposit Pending</div> : null}
                        </>
                      );
                    })()}
                  </td>
                ) : null}
                <td>{row.entryNumber ? <>{row.entryNumber}{row.entryRegisteredAt ? <small style={{ display: "block" }}>{formatNairobiDateTime(row.entryRegisteredAt)}</small> : null}</> : "—"}</td>
                <td>
                  {row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · {row.summary}
                  {row.tag ? <div className={`pill ${row.tag.startsWith("DANGEROUS") ? "red" : "amber"}`}>{row.tag}</div> : null}
                  {row.openTop ? <div className="pill red">OPEN TOP</div> : null}
                  {row.reefer ? <div className="pill red">REEFER</div> : null}
                </td>
                <td>
                  <ShippingLineEdit
                    blId={row.id}
                    blNumber={row.blNumber}
                    name={row.shippingLine}
                    derived={row.shippingDerived}
                    editable={editable}
                    amount={row.amount ? `${row.currency} ${row.amount.toLocaleString("en-KE")}` : ""}
                  />
                </td>
                <td>{(() => {
                  if (!row.dischargeDate) return "—";
                  const end = row.doPaid && row.doPaidAt ? row.doPaidAt : (fileTab ? lists[fileTab].today : "");
                  const days = daysWaited(row.dischargeDate, end);
                  if (days == null) return "—";
                  const tone = daysWaitedTone(days);
                  return <>{tone ? <span className={`pill ${tone}`}>{days}</span> : days}{row.dischargeEstimated ? <> <span className="pill amber">Est.</span></> : null}{row.doPaid ? <small style={{ display: "block" }}>to D.O paid</small> : null}</>;
                })()}</td>
                <td>
                  {row.urgent ? <span className="pill red">Urgent</span> : null}
                  {row.status === "PENDING" ? <span className="pill amber">With Accounts</span> : null}
                  {row.status === "REJECTED" ? <span className="pill red">Rejected</span> : null}
                  {row.approved && !row.doPaid ? <span className="pill green">Approved</span> : null}
                  {tab === "status" && scoreOf(row) ? <DoLiveMark score={scoreOf(row)!} /> : null}
                  {tab === "rejected" ? (
                    <div>
                      <div>{row.rejectReason || "—"}</div>
                      <div>{row.rejectedBy || "—"}{row.rejectedAt ? ` · ${formatNairobiDateTime(row.rejectedAt)}` : ""}</div>
                      <Link className="btn secondary tiny" href={`/delivery/${row.id}#payment`}>Re-do</Link>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {visible.length === 0 ? <p className="muted">Nothing in this list.</p> : null}
        {tab === "rejected" ? visible.filter((row) => row.rejectReason).map((row) => (
          <p key={`${row.id}-reason`}><b><BlMark blNumber={row.blNumber} badge={row.containerBadge} />:</b> {row.rejectReason}</p>
        )) : null}
      </section>
      )}
    </>
  );
}
