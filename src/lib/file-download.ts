/** A downloadable name with no spaces or path characters. */
export function fileSlug(value: string): string {
  return value.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "") || "file";
}

export function pdfFileName(parts: string[]): string {
  return `${parts.map((part) => fileSlug(part)).join("_")}.pdf`;
}

export function statementPdfName(client: string, day: string): string {
  return pdfFileName(["Statement", client || "All", (day || "").slice(0, 10) || "undated"]);
}

export function doPdfName(blNumber: string, client: string): string {
  return pdfFileName(["DO", blNumber, client || "client"]);
}

export function downloadRequested(url: string): boolean {
  try {
    return new URL(url).searchParams.get("download") === "1";
  } catch {
    return false;
  }
}

export function contentDisposition(contentType: string, filename: string, download: boolean): string {
  const safe = filename.replace(/["\r\n]/g, "");
  const inlineOk = contentType === "application/pdf" || contentType.startsWith("image/");
  return `${download || !inlineOk ? "attachment" : "inline"}; filename="${safe}"`;
}

export function withDownload(href: string): string {
  const url = new URL(href, "http://localhost");
  url.searchParams.set("download", "1");
  return `${url.pathname}${url.search}`;
}

/** Only an in-app API path can be opened in the viewer. */
export function safeViewSrc(value: string): string | null {
  if (!value.startsWith("/api/") || value.startsWith("//") || value.includes("://") || value.includes("\\")) return null;
  return value;
}
