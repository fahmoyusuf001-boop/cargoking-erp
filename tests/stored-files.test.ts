import { mkdtemp, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { LOST_UPLOAD_MESSAGE, importLegacyRows, legacyDiskPath, uploadTooLarge } from "../src/server/stored-files";
import { sha256, zipStore } from "../src/lib/zip-store";
import { readZipText } from "../src/lib/kpa-vessels";

describe("stored uploads", () => {
  it("rejects a file over 15 MB and keeps a smaller one", () => {
    expect(uploadTooLarge(15 * 1024 * 1024 + 1)).toBe("File is larger than 15 MB");
    expect(uploadTooLarge(15 * 1024 * 1024)).toBeNull();
  });

  it("imports a file that is still on disk and marks a missing one", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ck-uploads-"));
    await writeFile(path.join(root, "keep.pdf"), "pdf-bytes");
    const saved: string[] = [];
    const missing: string[] = [];
    const result = await importLegacyRows(
      [
        { id: "keep", storagePath: "keep.pdf", fileName: "keep.pdf", mimeType: "application/pdf", uploadedById: "u", uploadedAt: new Date() },
        { id: "gone", storagePath: "gone.pdf", fileName: "gone.pdf", mimeType: "application/pdf", uploadedById: "u", uploadedAt: new Date() },
        { id: "remote", storagePath: "s3:old", fileName: "remote.pdf", mimeType: "application/pdf", uploadedById: "u", uploadedAt: new Date() },
      ],
      root,
      { exists: (file) => file.endsWith("keep.pdf"), read: async () => Buffer.from("pdf-bytes") },
      async (row, bytes) => {
        saved.push(`${row.id}:${sha256(bytes)}`);
      },
      async (id) => {
        missing.push(id);
      },
    );
    expect(result).toEqual({ imported: 1, missing: 2 });
    expect(saved[0]).toContain("keep");
    expect(missing).toEqual(["gone", "remote"]);
    expect(legacyDiskPath("../secret", root)).toBeNull();
    expect(LOST_UPLOAD_MESSAGE).toBe("File lost in server restart - please re-upload");
  });

  it("puts table json and attachment bytes in the backup zip", () => {
    const zip = zipStore([
      { name: "tables/User.json", data: Buffer.from("[]") },
      { name: "files/abc", data: Buffer.from("pdf") },
    ]);
    expect(readZipText(zip, "tables/User.json")).toBe("[]");
    expect(readZipText(zip, "files/abc")).toBe("pdf");
  });
});
