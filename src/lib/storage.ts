import { createReadStream } from "fs";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { Readable } from "stream";

function rootDir() {
  return path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), "storage"));
}

export function storageMode(): "s3" | "local" {
  return process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY ? "s3" : "local";
}

function s3Enabled() {
  return storageMode() === "s3";
}

async function s3Client() {
  const specifier = "@aws-sdk/client-s3";
  const load = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<{
    S3Client: new (config: object) => { send: (command: unknown) => Promise<{ Body?: Readable }> };
    PutObjectCommand: new (input: object) => unknown;
    GetObjectCommand: new (input: object) => unknown;
  }>;
  try {
    return await load(specifier);
  } catch {
    throw new Error("S3 storage is configured but @aws-sdk/client-s3 is not installed");
  }
}

function s3Config() {
  return {
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID || "",
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "",
    },
  };
}

export async function saveBytes(bytes: Buffer, originalName: string, mimeType = "application/octet-stream"): Promise<string> {
  const safe = originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "file";
  const key = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${safe}`;
  if (s3Enabled()) {
    const { S3Client, PutObjectCommand } = await s3Client();
    const client = new S3Client(s3Config());
    await client.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: bytes, ContentType: mimeType }));
    return `s3:${key}`;
  }
  const full = path.join(rootDir(), key);
  if (!full.startsWith(rootDir())) throw new Error("Invalid storage path");
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return key;
}

export async function openStored(storagePath: string): Promise<Readable> {
  if (storagePath.startsWith("s3:")) {
    const { S3Client, GetObjectCommand } = await s3Client();
    const client = new S3Client(s3Config());
    const result = await client.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: storagePath.slice(3) }));
    if (!result.Body) throw new Error("Empty S3 object");
    return result.Body;
  }
  const full = path.join(rootDir(), storagePath);
  if (!full.startsWith(rootDir())) throw new Error("Invalid storage path");
  return createReadStream(full);
}
