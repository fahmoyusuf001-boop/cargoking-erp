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
  const encoded = encodeURIComponent(safe).replace(/['()]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${download || !inlineOk ? "attachment" : "inline"}; filename="${safe}"; filename*=UTF-8''${encoded}`;
}

/** The name the server put on the file, used for the title, the download and the share. */
export function filenameFromDisposition(header: string | null | undefined, fallback = ""): string {
  if (!header) return fallback;
  const encoded = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1]).replace(/["\r\n]/g, "");
    } catch {
      return fallback;
    }
  }
  const plain = header.match(/filename="([^"]+)"/i) || header.match(/filename=([^;]+)/i);
  return plain ? plain[1].trim().replace(/["\r\n]/g, "") : fallback;
}

/**
 * Documents open in a new tab. Close that tab when the app opened it.
 * Otherwise step back through history, then to the page it came from, then the dashboard.
 */
export function viewerBackTarget(input: { openedByApp: boolean; historyLength: number; referrer: string; origin: string }): "close" | "back" | string {
  if (input.openedByApp) return "close";
  if (input.historyLength > 1) return "back";
  try {
    const url = new URL(input.referrer);
    if (url.origin === input.origin && url.pathname && url.pathname !== "/view") return `${url.pathname}${url.search}`;
  } catch {
    /* no usable referrer */
  }
  return "/";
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
