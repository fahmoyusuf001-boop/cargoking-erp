"use client";

import { useMemo, useState } from "react";

export type PayableTrip = {
  id: string;
  date: string;
  container: string;
  blNumber: string;
  client: string;
  destination: string;
  truckLabel: string;
  base: number;
  extra: number;
  fuel: number;
  fuelPending: boolean;
  net: number;
  due: string;
  paid: boolean;
  open: boolean;
  alert: boolean;
};

function ksh(value: number) {
  return `KSh ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function TripPayTable({ rows, canPay, canClose, back, today }: { rows: PayableTrip[]; canPay: boolean; canClose: boolean; back: string; today: string }) {
  const payable = rows.filter((row) => !row.paid && row.net > 0);
  const [picked, setPicked] = useState<string[]>([]);
  const [ask, setAsk] = useState(false);
  const selected = useMemo(() => payable.filter((row) => picked.includes(row.id)), [payable, picked]);
  const total = selected.reduce((sum, row) => sum + row.net, 0);
  const allOn = payable.length > 0 && payable.every((row) => picked.includes(row.id));
  const toggle = (id: string) => setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const netTotal = rows.reduce((sum, row) => sum + row.net, 0);
  return (
    <>
      {canPay && selected.length ? (
        <div className="pay-bar">
          <span>{selected.length} trip{selected.length === 1 ? "" : "s"} selected · Total {ksh(total)}</span>
          <button className="btn" type="button" onClick={() => setAsk(true)}>Pay</button>
        </div>
      ) : null}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{canPay ? <input type="checkbox" aria-label="Select all unpaid" checked={allOn} onChange={() => setPicked(allOn ? [] : payable.map((row) => row.id))} /> : null}</th>
              <th></th>
              <th>Loaded</th>
              <th>Truck</th>
              <th>Container</th>
              <th>BL</th>
              <th>Client</th>
              <th>Destination</th>
              <th>Base</th>
              <th>Extra</th>
              <th>Fuel</th>
              <th>Net owed</th>
              <th>Due</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.paid ? <span className="pill green">Paid</span> : canPay && row.net > 0 ? <input type="checkbox" aria-label={`Select ${row.truckLabel}`} checked={picked.includes(row.id)} onChange={() => toggle(row.id)} /> : null}
                </td>
                <td>{row.alert ? <span title={`${row.blNumber} still has a container not loaded`}>⚠️</span> : null}</td>
                <td>{row.date}</td>
                <td>{row.truckLabel}</td>
                <td>{row.container}</td>
                <td>{row.blNumber}</td>
                <td>{row.client}</td>
                <td>{row.destination}</td>
                <td>{ksh(row.base)}</td>
                <td>{ksh(row.extra)}</td>
                <td>{ksh(row.fuel)}{row.fuelPending ? " · waiting for a manager" : ""}</td>
                <td>{ksh(row.net)}</td>
                <td>{row.due}</td>
                <td>
                  {row.open && canClose ? (
                    <form action="/api/transport/close" method="post">
                      <input type="hidden" name="tripId" value={row.id} />
                      <input type="hidden" name="back" value={back} />
                      <button className="btn secondary tiny" type="submit">Close trip</button>
                    </form>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={11}>Total</td>
              <td>{ksh(netTotal)}</td>
              <td colSpan={2}></td>
            </tr>
          </tfoot>
        </table>
      </div>
      {ask ? (
        <div className="modal-back" role="presentation">
          <form className="modal" action="/api/transport/pay" method="post" role="dialog" aria-modal="true">
            <input type="hidden" name="tripIds" value={selected.map((row) => row.id).join(",")} />
            <input type="hidden" name="back" value={back} />
            <p>{selected.length} trip{selected.length === 1 ? "" : "s"} · {ksh(total)}</p>
            <label className="field">Date<input type="date" name="paidOn" required defaultValue={today} /></label>
            <label className="field">Payment method / reference<input name="method" required placeholder="Bank, M-Pesa, cheque…" /></label>
            <label className="field">Note<textarea name="note" /></label>
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => setAsk(false)}>Cancel</button>
              <button className="btn" type="submit">Confirm payment</button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}