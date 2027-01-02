"use client";

import { ownFleetPdfFileName } from "@/lib/own-fleet-loads";

export function OwnFleetPrintActions({
  selectedIds,
  station,
  today,
}: {
  selectedIds: string[];
  station: string;
  today: string;
}) {
  const count = selectedIds.length;
  const fileName = ownFleetPdfFileName(today, count || 0);
  const params = new URLSearchParams();
  if (selectedIds.length) params.set("selected", selectedIds.join(","));
  if (station) params.set("station", station);
  const href = `/api/own-fleet/pdf?${params.toString()}`;
  const downloadHref = `${href}&download=1`;

  function printSelected() {
    if (!count) return;
    const win = window.open(href, "_blank");
    if (!win) {
      window.location.href = href;
      return;
    }
    const attempt = () => {
      try {
        win.focus();
        win.print();
      } catch {
        /* The PDF is already open, so it can still be printed from the browser. */
      }
    };
    win.addEventListener("load", attempt);
    window.setTimeout(attempt, 900);
  }

  async function sharePdf() {
    if (!count) return;
    try {
      const response = await fetch(href, { credentials: "same-origin" });
      if (!response.ok) {
        window.location.href = downloadHref;
        return;
      }
      const blob = await response.blob();
      const file = new File([blob], fileName, { type: "application/pdf" });
      const withFile = { files: [file], title: fileName };
      if (typeof navigator.share === "function" && navigator.canShare?.(withFile)) {
        await navigator.share(withFile);
        return;
      }
      const link = document.createElement("a");
      link.href = downloadHref;
      link.download = fileName;
      link.click();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      window.location.href = downloadHref;
    }
  }

  return (
    <div className="own-fleet-print">
      <p className="muted">Select rows to print or share. Printing does not change status.</p>
      <div className="row">
        <button className="btn secondary" type="button" disabled={!count} onClick={printSelected}>Print Selected</button>
        <button className="btn" type="button" disabled={!count} onClick={sharePdf}>Share PDF</button>
      </div>
    </div>
  );
}
