import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export type ExtractedInvoiceText = {
  text: string;
  method: "pdf-text" | "ocr" | "none";
  readable: boolean;
};

const MIN_TEXT = 24;

function useful(text: string): boolean {
  return text.replace(/\s+/g, "").length >= MIN_TEXT;
}

async function extractPdfText(bytes: Buffer): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    try {
      const result = await extractText(pdf, { mergePages: true });
      return Array.isArray(result.text) ? result.text.join("\n") : String(result.text || "");
    } finally {
      await pdf.loadingTask.destroy().catch(() => undefined);
    }
  } catch (error) {
    console.info("shipping invoice pdf text failed", error instanceof Error ? error.message : error);
    return "";
  }
}

async function renderPdfPages(bytes: Buffer): Promise<Buffer[]> {
  try {
    const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    try {
      const pages = Math.min(pdf.numPages || 1, 3);
      const images: Buffer[] = [];
      for (let page = 1; page <= pages; page += 1) {
        const rendered = await renderPageAsImage(pdf, page, {
          canvasImport: () => import("@napi-rs/canvas"),
          scale: 2,
          format: "png",
        });
        images.push(Buffer.from(rendered as Uint8Array));
      }
      return images;
    } finally {
      await pdf.loadingTask.destroy().catch(() => undefined);
    }
  } catch (error) {
    console.info("shipping invoice pdf render failed", error instanceof Error ? error.message : error);
    return [];
  }
}

function runCommand(command: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve("");
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve("");
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(out);
    });
  });
}

async function ocrWithSystem(image: Buffer, ext: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "ck-ocr-"));
  const file = path.join(dir, `page.${ext}`);
  try {
    await writeFile(file, image);
    const text = await runCommand("tesseract", [file, "stdout", "-l", "eng", "--psm", "6"], 20000);
    return text;
  } catch {
    return "";
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function ocrWithJs(image: Buffer): Promise<string> {
  try {
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng");
    try {
      const result = await worker.recognize(image);
      return result.data.text || "";
    } finally {
      await worker.terminate();
    }
  } catch (error) {
    console.info("shipping invoice tesseract.js failed", error instanceof Error ? error.message : error);
    return "";
  }
}

async function ocrImage(image: Buffer, ext: string): Promise<string> {
  const system = await ocrWithSystem(image, ext);
  if (useful(system)) return system;
  return ocrWithJs(image);
}

function imageExt(mimeType: string, fileName: string): string {
  if (mimeType.includes("png") || /\.png$/i.test(fileName)) return "png";
  if (mimeType.includes("webp") || /\.webp$/i.test(fileName)) return "webp";
  return "jpg";
}

export async function extractShippingInvoiceText(input: {
  bytes: Buffer;
  mimeType: string;
  fileName: string;
}): Promise<ExtractedInvoiceText> {
  const mime = (input.mimeType || "").toLowerCase();
  const name = input.fileName || "";
  const isPdf = mime.includes("pdf") || /\.pdf$/i.test(name);
  if (isPdf) {
    const text = await extractPdfText(input.bytes);
    if (useful(text)) return { text, method: "pdf-text", readable: true };
    const pages = await renderPdfPages(input.bytes);
    const ocrBits: string[] = [];
    for (const page of pages) {
      const ocr = await ocrImage(page, "png");
      if (ocr.trim()) ocrBits.push(ocr);
    }
    const ocrText = ocrBits.join("\n");
    if (useful(ocrText)) return { text: ocrText, method: "ocr", readable: true };
    return { text: text || ocrText, method: "none", readable: false };
  }

  if (mime.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(name)) {
    const ocr = await ocrImage(input.bytes, imageExt(mime, name));
    if (useful(ocr)) return { text: ocr, method: "ocr", readable: true };
    return { text: ocr, method: "none", readable: false };
  }

  return { text: "", method: "none", readable: false };
}

