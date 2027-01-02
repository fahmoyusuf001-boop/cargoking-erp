import Link from "next/link";
import { DocLink } from "@/components/file-link";
import { RefundDepositForm } from "@/components/refund-deposit-form";
import { Tabs } from "@/components/tabs";
import { DEPOSIT_CURRENCIES, heldByCurrency, lineSummary } from "@/lib/deposits";
import { formatDisplayDate, formatNairobiDateTime } from "@/lib/dates";
import { statementClientTabs } from "@/lib/office";
import { fieldConsigneeName } from "@/lib/field-loading";
import { can, canRefundDeposits, type Principal } from "@/lib/permissions";
import { listContainerDeposits, type DepositListRow } from "@/server/deposits";
import type { SearchNotice } from "@/lib/module-search";

function moneyText(currency: string, amount: number) {
  return `${currency} ${amount.toLocaleString("en-KE")}`;
}

export async function ContainerDeposits({
  user,
  base,
  query,
  notice,
}: {
  user: Principal;
  base: "/delivery" | "/accounting";
  query: { deposit?: string; client?: string; line?: string };
  notice: SearchNotice | null;
}) {
  const view = notice?.depositView || (query.deposit === "refunded" ? "refunded" : "pending");
  const rows = await listContainerDeposits(user, view === "refunded");
  const client = (query.client || "all").trim();
  const line = (query.line || "").trim();
  const filtered = rows.filter((row) => {
    if (client.toLowerCase() !== "all" && row.client.toUpperCase() !== client.toUpperCase()) return false;
    if (line && row.shippingLine.toUpperCase() !== line.toUpperCase()) return false;
    return true;
  });
  const pin = notice?.pinId;
  const shown = pin ? [...filtered].sort((a, b) => Number(b.blId === pin) - Number(a.blId === pin)) : filtered;
  const held = heldByCurrency(filtered.map((row) => ({ currency: row.currency, amount: view === "refunded" ? row.amountReceived || 0 : row.amount })));
  const lines = view === "pending" ? lineSummary(filtered.map((row) => ({ shippingLine: row.shippingLine, currency: row.currency, amount: row.amount, days: row.days }))) : [];
  const href = (next: { deposit?: string; client?: string; line?: string }) => {
    const params = new URLSearchParams();
    params.set("tab", "deposits");
    params.set("deposit", next.deposit || view);
    if ((next.client || "all") !== "all") params.set("client", next.client || "");
    if (next.line) params.set("line", next.line);
    return `${base}?${params.toString()}`;
  };
  const fileHref = (row: DepositListRow) => (can(user, "DELIVERY", "view") ? `/delivery/${row.blId}` : `${base}?tab=deposits&find=${encodeURIComponent(row.blNumber)}`);
  const refund = canRefundDeposits(user);
  const back = href({ deposit: view, client, line });
  return (
    <section className="section">
      <Tabs tabs={[
        { href: href({ deposit: "pending", client, line }), label: "Pending deposits", active: view === "pending" },
        { href: href({ deposit: "refunded", client, line }), label: "Refunded deposits", active: view === "refunded" },
      ]} />
      <p>{view === "pending" ? "Still held" : "Refunded"}: {held.length ? held.map((item) => moneyText(item.currency, item.total)).join(" · ") : "nothing in this list"}</p>
      {view === "pending" && lines.length ? (
        <table>
          <thead><tr><th>Shipping line</th><th>Files</th><th>Still held</th><th>Oldest days</th></tr></thead>
          <tbody>
            {lines.map((item) => (
              <tr key={item.line}>
                <td><Link href={href({ deposit: "pending", client, line: item.line === line ? "" : item.line })}>{item.line}</Link></td>
                <td>{item.count}</td>
                <td>{item.totals.map((total) => moneyText(total.currency, total.total)).join(" · ")}</td>
                <td>{item.oldest}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <Tabs tabs={[
        { href: href({ deposit: view, client: "all", line }), label: "All my clients", count: rows.filter((row) => !line || row.shippingLine.toUpperCase() === line.toUpperCase()).length, active: client.toLowerCase() === "all" },
        ...statementClientTabs(rows.map((row) => row.client)).map((label) => ({
          href: href({ deposit: view, client: label, line }),
          label,
          count: rows.filter((row) => row.client.toUpperCase() === label.toUpperCase() && (!line || row.shippingLine.toUpperCase() === line.toUpperCase())).length,
          active: client.toUpperCase() === label.toUpperCase(),
        })),
      ]} />
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>BL</th><th>{base === "/delivery" ? "Consignee" : "Client"}</th><th>Shipping line</th><th>Containers</th><th>Amount</th><th>Currency</th><th>Approved by</th><th>Date paid</th><th>Entered by</th><th>Proof</th><th>Days outstanding</th>
              {view === "refunded" ? <><th>Collected by</th><th>Refund date</th><th>Amount received</th><th>Short amount</th><th>Short reason</th><th>Refund proof</th><th>Marked refunded</th></> : null}
              {refund && view === "pending" ? <th></th> : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id} className={row.blId === pin ? "pin" : undefined}>
                <td><Link href={fileHref(row)}>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</Link></td>
                <td>{base === "/delivery" ? fieldConsigneeName(row.consignee) : row.client}</td>
                <td>{row.shippingLine}</td>
                <td>{row.containers || "—"}</td>
                <td>{row.amount.toLocaleString("en-KE")}</td>
                <td>{row.currency}</td>
                <td>{row.approvedBy}</td>
                <td>{formatDisplayDate(row.paidOn)}</td>
                <td>{row.enteredBy}{row.enteredAt ? <small style={{ display: "block" }}>{formatNairobiDateTime(row.enteredAt)}</small> : null}</td>
                <td>{row.proofId ? <DocLink href={`/api/attachments/${row.proofId}`}>{row.proofName}</DocLink> : "—"}</td>
                <td>{row.days}</td>
                {view === "refunded" ? (
                  <>
                    <td>{row.collectedBy || "—"}</td>
                    <td>{formatDisplayDate(row.refundedOn)}</td>
                    <td>{row.amountReceived == null ? "—" : row.amountReceived.toLocaleString("en-KE")}</td>
                    <td>{row.short ? row.short.toLocaleString("en-KE") : "—"}</td>
                    <td>{row.shortReason || row.overNote || "—"}</td>
                    <td>{row.refundProofId ? <DocLink href={`/api/attachments/${row.refundProofId}`}>{row.refundProofName}</DocLink> : "—"}</td>
                    <td>{row.refundedBy || "—"}{row.refundedAt ? <small style={{ display: "block" }}>{formatNairobiDateTime(row.refundedAt)}</small> : null}</td>
                  </>
                ) : null}
                {refund && view === "pending" ? (
                  <td>
                    <RefundDepositForm id={row.id} blId={row.blId} paid={row.amount} currency={row.currency} back={back} />
                    <details>
                    <summary>Edit deposit</summary>
                    <form action="/api/delivery/deposit" method="post" className="grid">
                      <input type="hidden" name="action" value="edit" />
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="returnTo" value={back} />
                      <label className="field">Shipping line<input name="depositShippingLine" defaultValue={row.shippingLine} /></label>
                      <label className="field">Amount<input name="depositAmount" defaultValue={String(row.amount)} /></label>
                      <label className="field">Currency
                        <select name="depositCurrency" defaultValue={row.currency}>
                          {DEPOSIT_CURRENCIES.map((item) => <option key={item}>{item}</option>)}
                        </select>
                      </label>
                      <label className="field">Approved by<input name="depositApprovedBy" defaultValue={row.approvedBy} /></label>
                      <label className="field">Date paid<input type="date" name="depositPaidOn" defaultValue={row.paidOn || ""} /></label>
                      <button className="btn secondary tiny" type="submit">Save deposit</button>
                    </form>
                    </details>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length === 0 ? <p className="muted">Nothing in this list.</p> : null}
    </section>
  );
}
