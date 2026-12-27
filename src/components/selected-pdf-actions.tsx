"use client";

import { DocLink } from "@/components/file-link";

/** Print or download only the selected Field Loading rows. This does not change status. */
export function SelectedPdfActions({ href, fileName, count }: { href: string; fileName: string; count: number }) {
  if (!count) return <p className="muted">Select rows to print or download. Printing does not change status.</p>;
  const join = href.includes("?") ? "&" : "?";
  return (
    <p className="row">
      <DocLink className="btn secondary" href={href} name={fileName}>Print selected ({count})</DocLink>
      <a className="btn" href={`${href}${join}download=1`} download={fileName}>Download PDF</a>
    </p>
  );
}
