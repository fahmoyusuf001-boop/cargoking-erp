"use client";

import { forwardRef, useImperativeHandle, useRef, useState, type Ref } from "react";
import { DocLink } from "@/components/file-link";
import { confirmedUpload } from "@/lib/slots";

export type StoredUpload = { id: string; fileName: string };

export type UploadHandle = {
  /** Wait for an upload already in progress and return the file the server stored. */
  ready: () => Promise<StoredUpload | null>;
  error: () => string;
};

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

export const UploadSlot = forwardRef(function UploadSlot(
  {
    blId,
    slot,
    label,
    back,
    initial,
    onStored,
  }: {
    blId: string;
    slot: string;
    label: string;
    back?: string;
    initial?: StoredUpload | null;
    onStored?: (file: StoredUpload) => void;
  },
  ref: Ref<UploadHandle>,
) {
  void back;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stored, setStored] = useState<StoredUpload | null>(initial ?? null);
  const storedRef = useRef<StoredUpload | null>(initial ?? null);
  const errorRef = useRef("");
  const inflight = useRef<Promise<StoredUpload | null> | null>(null);

  async function upload(file: File): Promise<StoredUpload | null> {
    setPending(true);
    setError("");
    errorRef.current = "";
    try {
      const prepared = await compress(file);
      if (prepared.size > 15 * 1024 * 1024) {
        throw new Error("This file is larger than 15 MB. Choose a smaller PDF or photo.");
      }
      const body = new FormData();
      body.set("file", prepared);
      body.set("blId", blId);
      body.set("slot", slot);
      const response = await fetch("/api/upload", {
        method: "POST",
        body,
        credentials: "include",
        headers: { accept: "application/json" },
      });
      const payload = (await response.json().catch(() => null)) as unknown;
      const saved = response.ok ? confirmedUpload(payload) : null;
      if (!saved) {
        const message = payload && typeof payload === "object" && "error" in payload && typeof (payload as { error?: unknown }).error === "string"
          ? (payload as { error: string }).error
          : "The file was not stored";
        throw new Error(message);
      }
      storedRef.current = saved;
      setStored(saved);
      onStored?.(saved);
      return saved;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Upload failed";
      errorRef.current = message;
      setError(message);
      return null;
    } finally {
      setPending(false);
    }
  }

  useImperativeHandle(ref, () => ({
    ready: async () => {
      if (inflight.current) await inflight.current;
      return storedRef.current;
    },
    error: () => errorRef.current,
  }));

  const heading = slot.startsWith("do:") ? "Proof of payment attached" : "Attached";

  return (
    <div className="slot">
      <label className="field">
        {label}
        <input
          type="file"
          accept="image/*,application/pdf,.heic,.heif"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const job = upload(file);
            inflight.current = job;
            void job.finally(() => {
              if (inflight.current === job) inflight.current = null;
            });
          }}
        />
      </label>
      {pending ? <p className="muted" role="status">Uploading...</p> : null}
      {stored ? (
        <p className="flash good" role="status">
          {heading}: {stored.fileName} <DocLink href={`/api/attachments/${stored.id}`}>View</DocLink>
        </p>
      ) : null}
      {error ? <p className="flash bad" role="alert">{error}</p> : null}
    </div>
  );
});
