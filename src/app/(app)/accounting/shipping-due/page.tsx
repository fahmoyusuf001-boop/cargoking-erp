import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountsNav } from "@/components/accounts-nav";
import { ChargeCorrectionForm } from "@/components/charge-correction-form";
import { CorrectionBanner } from "@/components/correction-banner";
import { DocLink } from "@/components/file-link";
import { formatDisplayDate, formatNairobiDateTime, formatNairobiStamp } from "@/lib/dates";
import { entryNeedsDo } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { SearchBanner } from "@/components/search-banner";
import { ShippingDueSelect } from "@/components/shipping-due-select";
import { searchInModule } from "@/server/module-search";
import { canDecideChargeCorrection, canRequestChargeCorrection } from "@/lib/charge-correction";
import { countPendingChargeCorrections, pendingCorrectionPaymentIds } from "@/server/charge-correction";
import { canSeeShippingDue, canPrintShippingDue, listProcessedPayments, listShippingDue } from "@/server/shipping-due";

export default async function ShippingDuePage({ searchParams }: { searchParams: Promise<{ on?: string; view?: string; ok?: string; error?: string; find?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!canPrintShippingDue(user)) redirect("/");
  const query = await searchParams;
  const notice = query.find ? await searchInModule(user, "accounts", query.find) : null;
  const on = /^\d{4}-\d{2}-\d{2}$/.test(query.on || "") ? query.on! : null;
  const paidView = query.view === "paid";
  const processedView = query.view === "processed" || paidView;
  if (processedView && !canSeeShippingDue(user)) redirect("/accounting/shipping-due");
  const canCorrect = canRequestChargeCorrection(user);
  const canApply = canDecideChargeCorrection(user);
  const [{ lines, cleared, rate, rateOn }, processed, pendingCount, pendingIds] = await Promise.all([
    listShippingDue(on),
    processedView ? listProcessedPayments() : Promise.resolve([]),
    canCorrect ? countPendingChargeCorrections() : Promise.resolve(0),
    canCorrect ? pendingCorrectionPaymentIds() : Promise.resolve(new Set<string>()),
  ]);
  const printHref = on ? `/api/export/shipping-due?on=${on}` : "/api/export/shipping-due";
  const shown = [...lines].sort((a, b) => Number(entryNeedsDo(b)) - Number(entryNeedsDo(a)));
  const note = `${on ? `Approved on ${formatDisplayDate(on)}. ` : "Approved by Accounts and still waiting to be paid. This list prints as Shipping charges due. "}Rate 1 USD = ${rate} KSh (${rateOn}).`;
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <CorrectionBanner />
      <SearchBanner notice={notice} />
      {processedView ? (
      <div className="page-head">
        <div>
          <p className="label">Accounts</p>
          <h1>Processed Payments</h1>
          <p>Paid with proof of payment. Cleared from the other payment lists. The charge is kept.</p>
        </div>
        <div className="row">
          <Link className="btn secondary" href="/accounting">Back</Link>
        </div>
      </div>
      ) : null}
      {processedView ? null : (
        <ShippingDueSelect
          rows={shown.map((line) => ({
            id: line.id,
            consignee: line.consignee,
            client: line.client,
            blNumber: line.blNumber,
            entry: line.entryNumber ? `${line.entryNumber}${line.entryRegisteredAt ? ` ${formatNairobiDateTime(line.entryRegisteredAt)}` : ""}` : "—",
            shippingLine: line.shippingLine,
            containersLabel: line.containersLabel,
            charge: line.charge,
            flag: line.flag,
            approvedBy: line.approvedBy,
            approvedAt: formatNairobiStamp(line.approvedAt),
            usd: line.usd,
            ksh: line.ksh,
            entryAlert: entryNeedsDo(line),
            correction: canCorrect && line.kind ? {
              paymentId: line.id,
              back: on ? `/accounting/shipping-due?on=${on}` : "/accounting/shipping-due",
              canApply,
              pending: pendingIds.has(line.id),
              currency: line.currency,
              chargeType: line.chargeType || "",
              kind: line.kind,
            } : undefined,
          }))}
          printHref={printHref}
          on={on}
          note={note}
          backHref={canSeeShippingDue(user) ? "/accounting" : "/"}
        >
          {canSeeShippingDue(user) ? <AccountsNav active="approved" counts={{ approved: lines.length, processed: processed.length || cleared.length, corrections: pendingCount }} /> : null}
          <form action="/accounting/shipping-due" method="get" className="row">
            <label className="field">Approved on
              <input type="date" name="on" defaultValue={on || ""} />
            </label>
            <button className="btn secondary" type="submit">Filter</button>
            {on ? <Link href="/accounting/shipping-due">Clear</Link> : null}
          </form>
        </ShippingDueSelect>
      )}
      {processedView ? (
        <section className="section">
          {canSeeShippingDue(user) ? <AccountsNav active="processed" counts={{ approved: lines.length, processed: processed.length, corrections: pendingCount }} /> : null}
          <table>
            <thead><tr><th>BL</th><th>Client</th><th>Charge</th><th>Requested</th><th>Approved</th><th>Paid</th><th>Proof</th><th>Paid at</th><th>By</th>{canCorrect ? <th></th> : null}</tr></thead>
            <tbody>
              {processed.map((row) => (
                <tr key={row.id} className={row.mismatch ? "priority" : undefined}>
                  <td>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}{row.additional ? <div className="pill amber">ADDITIONAL</div> : null}</td>
                  <td>{row.client}</td>
                  <td>{row.label}{row.mismatch ? <div className="pill red">Mismatch {row.currency} {row.paid.toLocaleString("en-KE")} paid vs {row.approved.toLocaleString("en-KE")} approved ({row.difference > 0 ? "+" : ""}{row.difference.toLocaleString("en-KE")})</div> : null}</td>
                  <td>{row.currency} {row.requested.toLocaleString("en-KE")}</td>
                  <td>{row.currency} {row.approved.toLocaleString("en-KE")}</td>
                  <td>{row.currency} {row.paid.toLocaleString("en-KE")}</td>
                  <td><DocLink href={`/api/attachments/${row.popId}`}>{row.popName}</DocLink></td>
                  <td>{row.paidAt ? formatNairobiDateTime(row.paidAt) : "—"}</td>
                  <td>{row.paidBy || "—"}</td>
                  {canCorrect ? (
                    <td>
                      <ChargeCorrectionForm
                        paymentId={row.id}
                        back="/accounting/shipping-due?view=processed"
                        canApply={canApply}
                        pending={pendingIds.has(row.id)}
                        currency={row.currency === "USD" ? "USD" : "KSH"}
                        chargeType={row.chargeType}
                        kind={row.kind}
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          {processed.length === 0 ? <p className="muted">Nothing has been paid with proof of payment.</p> : null}
        </section>
      ) : null}
    </>
  );
}
