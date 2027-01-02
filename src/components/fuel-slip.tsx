"use client";

import React, { useState } from "react";
import type { FuelSlip } from "@/lib/fuel-slip";
import { renderFuelSlipPng, shareOrDownloadFuelSlip } from "@/lib/fuel-slip-image";

export function FuelSlipModal({ slip, onConfirm }: { slip: FuelSlip; onConfirm: () => void }) {
  const [shareError, setShareError] = useState("");
  const [sharing, setSharing] = useState(false);

  async function share() {
    setShareError("");
    setSharing(true);
    try {
      const blob = await renderFuelSlipPng(slip);
      await shareOrDownloadFuelSlip(blob, slip.fileName);
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setShareError(error instanceof Error ? error.message : "Could not share the fuel slip.");
      }
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="fuel-slip-back" role="presentation">
      <div className="fuel-slip-wrap" role="dialog" aria-modal="true" aria-labelledby="fuel-slip-title">
        <article className="fuel-slip-card">
          <header className="fuel-slip-head">
            <img src="/ayg-energy-logo.png" alt="AYG Energy" />
            <div>
              <h2 id="fuel-slip-title">AYG Energy · Fuel Slip</h2>
              <span className="pill green">SAVED</span>
              {slip.pending ? <span className="pill ink">PENDING CONTAINER</span> : null}
            </div>
          </header>
          <p className="fuel-slip-meta">{slip.referenceId}</p>
          <p className="fuel-slip-meta">{slip.recordedAt}</p>
          <table>
            <tbody>
              {slip.rows.map((row) => (
                <tr key={row.label}>
                  <th>{row.label}</th>
                  <td className={row.bold ? "fuel-slip-total" : undefined}>{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
        <div className="fuel-slip-actions">
          <button className="btn secondary" type="button" onClick={share} disabled={sharing}>Share / Save Slip Image</button>
          <button className="btn" type="button" onClick={onConfirm}>Screenshot & Confirm</button>
          {shareError ? <p className="flash bad">{shareError}</p> : null}
        </div>
      </div>
    </div>
  );
}
