"use client";

import { useState } from "react";
import { withDownload } from "@/lib/file-download";

function nameFromDisposition(header: string | null, fallback: string): string {
  const match = header?.match(/filename="([^"]+)"/i);
  return match?.[1] || fallback;
}

export function ShareBar({ src, name }: { src: string; name: string }) {
  const [message, setMessage] = useState("");
  const downloadHref = withDownload(src);
  const pdf = name.toLowerCase().endsWith(".pdf") || src.includes("format=pdf") || src.includes("/export/");

  async function share() {
    setMessage("");
    try {
      const response = await fetch(src, { credentials: "same-origin" });
      if (!response.ok) {
        setMessage("Could not prepare the file.");
        return;
      }
      const blob = await response.blob();
      const filename = nameFromDisposition(response.headers.get("content-disposition"), name);
      const file = new File([blob], filename, { type: blob.type || "application/pdf" });
      const withFile = { files: [file], title: filename };
      if (typeof navigator.share === "function" && navigator.canShare?.(withFile)) {
        await navigator.share(withFile);
        return;
      }
      const link = await fetch("/api/share/link", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ src, name: filename }),
      });
      const body = await link.json().catch(() => ({})) as { path?: string };
      if (link.ok && body.path && typeof navigator.share === "function") {
        await navigator.share({ title: filename, url: `${window.location.origin}${body.path}` });
        return;
      }
      window.location.href = downloadHref;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      window.location.href = downloadHref;
    }
  }

  return (
    <div className="share-bar">
      <a className="btn" href={downloadHref}>{pdf ? "Download PDF" : "Download"}</a>
      <button className="btn secondary" type="button" onClick={share}>Share</button>
      {message ? <span className="muted">{message}</span> : null}
    </div>
  );
}
