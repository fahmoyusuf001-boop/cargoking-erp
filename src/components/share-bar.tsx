"use client";

import { useEffect, useState } from "react";
import { filenameFromDisposition, viewerBackTarget, withDownload } from "@/lib/file-download";

export function DocumentViewer({ src, fallbackName }: { src: string; fallbackName: string }) {
  const [name, setName] = useState(fallbackName);
  const [message, setMessage] = useState("");
  const downloadHref = withDownload(src);
  const preview = `${src}${src.includes("#") ? "" : "#zoom=page-width"}`;
  const pdf = name.toLowerCase().endsWith(".pdf") || src.includes("format=pdf") || src.includes("/export/");

  useEffect(() => {
    let cancelled = false;
    fetch(src, { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) {
          if (!cancelled) setMessage("Could not open this document.");
          return;
        }
        const filename = filenameFromDisposition(response.headers.get("content-disposition"), fallbackName);
        if (!cancelled && filename) setName(filename);
      })
      .catch(() => {
        if (!cancelled) setMessage("Could not open this document.");
      });
    return () => {
      cancelled = true;
    };
  }, [src, fallbackName]);

  function goBack() {
    const target = viewerBackTarget({
      openedByApp: Boolean(window.opener),
      historyLength: window.history.length,
      referrer: document.referrer,
      origin: window.location.origin,
    });
    if (target === "close") {
      window.close();
      window.setTimeout(() => {
        if (window.closed) return;
        if (window.history.length > 1) window.history.back();
        else window.location.href = "/";
      }, 150);
      return;
    }
    if (target === "back") {
      window.history.back();
      return;
    }
    window.location.href = target;
  }

  async function share() {
    setMessage("");
    try {
      const response = await fetch(src, { credentials: "same-origin" });
      if (!response.ok) {
        setMessage("Could not prepare the file.");
        return;
      }
      const blob = await response.blob();
      const file = new File([blob], name, { type: blob.type || "application/pdf" });
      const withFile = { files: [file], title: name };
      if (typeof navigator.share === "function" && navigator.canShare?.(withFile)) {
        await navigator.share(withFile);
        return;
      }
      const link = await fetch("/api/share/link", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ src, name }),
      });
      const body = await link.json().catch(() => ({})) as { path?: string };
      if (link.ok && body.path && typeof navigator.share === "function") {
        await navigator.share({ title: name, url: `${window.location.origin}${body.path}` });
        return;
      }
      window.location.href = downloadHref;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      window.location.href = downloadHref;
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Document</p>
          <h1>{name}</h1>
        </div>
      </div>
      <div className="share-bar">
        <button className="btn secondary" type="button" onClick={goBack}>Back</button>
        <a className="btn" href={downloadHref} download={name}>{pdf ? "Download PDF" : "Download"}</a>
        <button className="btn secondary" type="button" onClick={share}>Share</button>
        {message ? <span className="muted">{message}</span> : null}
      </div>
      <div className="doc-scroll">
        <iframe className="doc-frame" title={name} src={preview} />
      </div>
    </>
  );
}
