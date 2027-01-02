"use client";

/** Print opens the same report and asks the browser to print it. Download saves a PDF for WhatsApp. */
export function DoStatusPdfActions({ href, fileName }: { href: string; fileName: string }) {
  const downloadHref = `${href}${href.includes("?") ? "&" : "?"}download=1`;

  function printPdf() {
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

  return (
    <div className="row">
      <button className="btn secondary" type="button" onClick={printPdf}>Print PDF</button>
      <a className="btn" href={downloadHref} download={fileName}>Download PDF</a>
    </div>
  );
}
