"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { DocLink } from "@/components/file-link";
import { ChargeCorrectionForm } from "@/components/charge-correction-form";
import { dueTotals, selectionLabel } from "@/lib/shipping-due";

export type ShippingDueRow = {
  id: string;
  consignee: string;
  client: string;
  blNumber: string;
  containerBadge?: string;
  entry: string;
  shippingLine: string;
  containersLabel: string;
  charge: string;
  flag: string;
  approvedBy: string;
  approvedAt: string;
  usd: number;
  ksh: number;
  entryAlert: boolean;
  correction?: {
    paymentId: string;
    back: string;
    canApply: boolean;
    pending: boolean;
    currency: string;
    chargeType: string;
    kind: string;
  };
};

const money = (value: number) => value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Tick the charges to pay today. The choice stays in this browser tab. */
export function ShippingDueSelect({
  rows,
  printHref,
  on,
  note,
  backHref,
  children,
}: {
  rows: ShippingDueRow[];
  printHref: string;
  on: string | null;
  note: string;
  backHref: string;
  children?: ReactNode;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const allRef = useRef<HTMLInputElement>(null);
  const chosen = rows.filter((row) => selected.includes(row.id));
  const allOn = rows.length > 0 && chosen.length === rows.length;
  const totals = dueTotals(chosen);
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = chosen.length > 0 && !allOn;
  }, [chosen.length, allOn]);

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function toggleAll() {
    setSelected(allOn ? [] : rows.map((row) => row.id));
  }

  function printSelected() {
    const ids = rows.filter((row) => selected.includes(row.id)).map((row) => row.id);
    if (!ids.length) return;
    const params = new URLSearchParams();
    if (on) params.set("on", on);
    params.set("ids", ids.join(","));
    const src = `/api/export/shipping-due?${params.toString()}`;
    window.open(`/view?${new URLSearchParams({ src }).toString()}`, "_blank");
  }

  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Accounts</p>
          <h1>Approved for Payment</h1>
          <p>{note} {selectionLabel(chosen.length, totals.usd, totals.ksh)}</p>
        </div>
        <div className="row">
          <DocLink className="btn" href={printHref}>Print PDF</DocLink>
          <button className="btn" type="button" disabled={chosen.length === 0} onClick={printSelected}>Print selected</button>
          <Link className="btn secondary" href={backHref}>Back</Link>
        </div>
      </div>
      {children}
      <section className="section">
        <table>
          <thead>
            <tr>
              <th className="pick">
                <label className="tick">
                  <input ref={allRef} type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Select all" />
                </label>
              </th>
              <th>#</th><th>Consignee</th><th>Client</th><th>BL No.</th><th>Entry Registered</th><th>Shipping line</th><th>Containers</th><th>Charge</th><th>Approved by</th><th>Approved at</th><th>USD</th><th>KSh</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.id} className={row.entryAlert ? "entry-alert" : row.flag ? "priority" : undefined}>
                <td className="pick">
                  <label className="tick">
                    <input type="checkbox" checked={selected.includes(row.id)} onChange={() => toggle(row.id)} aria-label={`Select ${row.blNumber}`} />
                  </label>
                </td>
                <td>{index + 1}</td>
                <td>{row.consignee}</td>
                <td>{row.client}</td>
                <td>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</td>
                <td>{row.entry}</td>
                <td>{row.shippingLine}</td>
                <td>{row.containersLabel}</td>
                <td>
                  {row.charge}{row.flag ? <small style={{ display: "block" }}>{row.flag}</small> : null}
                  {row.correction ? <ChargeCorrectionForm {...row.correction} /> : null}
                </td>
                <td>{row.approvedBy}</td>
                <td>{row.approvedAt}</td>
                <td className="num">{money(row.usd)}</td>
                <td className="num">{money(row.ksh)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={11}>Total</th>
              <th className="num">{money(dueTotals(rows).usd)}</th>
              <th className="num">{money(dueTotals(rows).ksh)}</th>
            </tr>
          </tfoot>
        </table>
        {rows.length === 0 ? <p className="muted">Nothing is waiting to be paid.</p> : null}
      </section>
    </>
  );
}
