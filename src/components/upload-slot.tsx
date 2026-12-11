"use client";

import { useState } from "react";

function looksLikeImage(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
}

async function compress(file: File): Promise<File> {
  if (!looksLikeImage(file)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72));
    bitmap.close();
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export function UploadSlot({ blId, slot, label, back }: { blId: string; slot: string; label: string; back?: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  return (
    <form
      className="slot"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const input = form.elements.namedItem("file");
        if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return;
        setPending(true);
        setError("");
        try {
          const file = await compress(input.files[0]);
          if (file.size > 15 * 1024 * 1024) {
            throw new Error("This file is larger than 15 MB. Choose a smaller PDF or photo.");
          }
          const body = new FormData();
          body.set("file", file);
          body.set("blId", blId);
          body.set("slot", slot);
          const next = back || `/bls/${blId}`;
          body.set("_back", next);
          const response = await fetch("/api/upload", {
            method: "POST",
            body,
            credentials: "include",
            headers: { accept: "application/json" },
            redirect: "manual",
          });
          if (!response.ok) {
            let message = "Upload failed";
            if (response.headers.get("content-type")?.includes("application/json")) {
              const payload = (await response.json()) as { error?: string };
              message = payload.error || message;
            }
            throw new Error(message);
          }
          const done = slot.startsWith("do:") ? "Proof of payment attached" : back ? "Invoice attached" : "Document attached";
          window.location.href = `${next}${next.includes("?") ? "&" : "?"}ok=${encodeURIComponent(done)}`;
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : "Upload failed");
          setPending(false);
        }
      }}
    >
      <div className="row">
        <label className="field" style={{ flex: 1 }}>
          {label}
          <input name="file" type="file" accept="image/*,application/pdf" capture="environment" />
        </label>
        <button className="btn tiny" type="submit" disabled={pending}>
          {pending ? "Uploading" : "Attach"}
        </button>
      </div>
      {error ? <p className="flash bad">{error}</p> : null}
    </form>
  );
}
