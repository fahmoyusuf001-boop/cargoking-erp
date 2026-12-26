import { existsSync } from "fs";
import { readFile } from "fs/promises";
import path from "path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sha256, zipStore } from "@/lib/zip-store";
import { dueForSweep } from "@/lib/reminder-schedule";

export const LOST_UPLOAD_MESSAGE = "File lost in server restart - please re-upload";
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const DB_SIZE_KEY = "db:sizeCheck";
const DAY_MS = 24 * 60 * 60 * 1000;

export function uploadTooLarge(size: number): string | null {
  if (size > MAX_UPLOAD_BYTES) return "File is larger than 15 MB";
  return null;
}

export function legacyDiskPath(storagePath: string | null | undefined, root: string): string | null {
  if (!storagePath || storagePath.startsWith("s3:") || storagePath.startsWith("db:")) return null;
  const base = path.resolve(root);
  const full = path.resolve(base, storagePath);
  if (full !== base && !full.startsWith(`${base}${path.sep}`)) return null;
  return full;
}

export function legacyRoot(): string {
  return path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), "storage"));
}

type LegacyRow = { id: string; storagePath: string | null; fileName: string; mimeType: string; uploadedById: string; uploadedAt: Date };

export async function importLegacyRows(
  rows: LegacyRow[],
  root: string,
  io: { exists: (file: string) => boolean; read: (file: string) => Promise<Buffer> },
  save: (row: LegacyRow, bytes: Buffer) => Promise<void>,
  markMissing: (id: string) => Promise<void>,
): Promise<{ imported: number; missing: number }> {
  let imported = 0;
  let missing = 0;
  for (const row of rows) {
    const full = legacyDiskPath(row.storagePath, root);
    if (!full || !io.exists(full)) {
      await markMissing(row.id);
      missing += 1;
      continue;
    }
    await save(row, await io.read(full));
    imported += 1;
  }
  return { imported, missing };
}

export async function importDiskUploads(): Promise<{ imported: number; missing: number }> {
  const rows = await prisma.attachment.findMany({
    where: { storedFileId: null, missingNote: null },
    select: { id: true, storagePath: true, fileName: true, mimeType: true, uploadedById: true, uploadedAt: true },
  });
  const result = await importLegacyRows(
    rows,
    legacyRoot(),
    { exists: existsSync, read: (file) => readFile(file) },
    async (row, bytes) => {
      const stored = await prisma.storedFile.create({
        data: {
          bytes: new Uint8Array(bytes),
          mimeType: row.mimeType || "application/octet-stream",
          sizeBytes: bytes.length,
          sha256: sha256(bytes),
          fileName: row.fileName,
          uploadedById: row.uploadedById,
          uploadedAt: row.uploadedAt,
        },
      });
      await prisma.attachment.update({
        where: { id: row.id },
        data: { storedFileId: stored.id, sizeBytes: bytes.length, storagePath: null },
      });
    },
    async (id) => {
      await prisma.attachment.update({ where: { id }, data: { missingNote: LOST_UPLOAD_MESSAGE, storagePath: null } });
    },
  );
  console.info(`upload import imported=${result.imported} missing=${result.missing}`);
  return result;
}

export async function saveUpload(input: { bytes: Buffer; mimeType: string; fileName: string; uploadedById: string }) {
  const tooBig = uploadTooLarge(input.bytes.length);
  if (tooBig) throw new Error(tooBig);
  return prisma.storedFile.create({
    data: {
      bytes: new Uint8Array(input.bytes),
      mimeType: input.mimeType || "application/octet-stream",
      sizeBytes: input.bytes.length,
      sha256: sha256(input.bytes),
      fileName: input.fileName,
      uploadedById: input.uploadedById,
    },
  });
}

export async function buildBackupZip(): Promise<Buffer> {
  const entries: { name: string; data: Buffer }[] = [];
  const names = Prisma.dmmf.datamodel.models.map((model) => model.name);
  for (const name of names) {
    const delegate = name.charAt(0).toLowerCase() + name.slice(1);
    const finder = (prisma as unknown as Record<string, { findMany: (args?: object) => Promise<unknown[]> }>)[delegate];
    if (!finder?.findMany) continue;
    const select = name === "StoredFile" ? { id: true, mimeType: true, sizeBytes: true, sha256: true, fileName: true, uploadedById: true, uploadedAt: true } : undefined;
    const rows = await finder.findMany(select ? { select } : undefined);
    entries.push({
      name: `tables/${name}.json`,
      data: Buffer.from(JSON.stringify(rows, (_key, value) => {
        if (value instanceof Date) return value.toISOString();
        if (typeof value === "bigint") return value.toString();
        if (Buffer.isBuffer(value) || value instanceof Uint8Array) return undefined;
        if (value && typeof value === "object" && !Array.isArray(value) && typeof (value as { toFixed?: unknown }).toFixed === "function") return String(value);
        return value;
      })),
    });
  }
  const files = await prisma.storedFile.findMany({ select: { id: true, bytes: true, fileName: true, mimeType: true } });
  entries.push({
    name: "files/index.json",
    data: Buffer.from(JSON.stringify(files.map((file) => ({ id: file.id, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.bytes.length })))),
  });
  for (const file of files) entries.push({ name: `files/${file.id}`, data: Buffer.from(file.bytes) });
  return zipStore(entries);
}

export async function logDatabaseSize(now = new Date()): Promise<{ logged: boolean; bytes: number }> {
  const row = await prisma.setting.findUnique({ where: { key: DB_SIZE_KEY } });
  const last = row?.value && typeof row.value === "object" && row.value && "at" in row.value ? String((row.value as { at?: unknown }).at || "") : null;
  if (!dueForSweep(last, now, DAY_MS)) return { logged: false, bytes: 0 };
  const size = await prisma.$queryRaw<{ bytes: bigint }[]>`SELECT pg_database_size(current_database()) AS bytes`;
  const bytes = Number(size[0]?.bytes || 0);
  console.info(`db size ${bytes} bytes`);
  await prisma.setting.upsert({
    where: { key: DB_SIZE_KEY },
    create: { key: DB_SIZE_KEY, value: { at: now.toISOString(), bytes } },
    update: { value: { at: now.toISOString(), bytes } },
  });
  return { logged: true, bytes };
}
