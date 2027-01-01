"use client";

export function SparePrintButton({ href }: { href: string }) {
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
        /* The PDF is open and can still be printed from the browser. */
      }
    };
    win.addEventListener("load", attempt);
    window.setTimeout(attempt, 900);
  }
  return <button className="btn secondary" type="button" onClick={printPdf}>Print</button>;
}
