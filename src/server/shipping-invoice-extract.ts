import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { textFromPositionedPages, type PositionedText } from "@/lib/pdf-layout";

export type ExtractedInvoiceText = {
  text: string;
  method: "pdf-text" | "ocr" | "none";
  readable: boolean;
};

const MIN_TEXT = 24;

function useful(text: string): boolean {
  return text.replace(/\s+/g, "").length >= MIN_TEXT;
}

function tessdataDir(): string {
  return path.join(process.cwd(), "tessdata");
}

async function extractPdfText(bytes: Buffer): Promise<string> {
  try {
    const { extractText, extractTextItems, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    try {
      const positioned = await extractTextItems(pdf);
      const laidOut = textFromPositionedPages(positioned.items as PositionedText[][]);
      if (useful(laidOut)) return laidOut;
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
      const pages = Math.min(pdf.numPages || 1, 6);
      const images: Buffer[] = [];
      for (let page = 1; page <= pages; page += 1) {
        const rendered = await renderPageAsImage(pdf, page, {
          canvasImport: () => import("@napi-rs/canvas"),
          scale: 2.5,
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
    const tessdata = existsSync(path.join(tessdataDir(), "eng.traineddata"))
      ? tessdataDir()
      : existsSync("/usr/share/tesseract-ocr/5/tessdata/eng.traineddata")
        ? "/usr/share/tesseract-ocr/5/tessdata"
        : "";
    const args = tessdata
      ? [file, "stdout", "-l", "eng", "--psm", "6", "--tessdata-dir", tessdata]
      : [file, "stdout", "-l", "eng", "--psm", "6"];
    return await runCommand("tesseract", args, 25000);
  } catch {
    return "";
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function ocrWithJs(image: Buffer): Promise<string> {
  const langPath = tessdataDir();
  if (!existsSync(path.join(langPath, "eng.traineddata.gz")) && !existsSync(path.join(langPath, "eng.traineddata"))) {
    console.info("shipping invoice OCR language data is missing");
    return "";
  }
  try {
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng", 1, {
      langPath,
      gzip: existsSync(path.join(langPath, "eng.traineddata.gz")),
      cachePath: tmpdir(),
      logger: () => undefined,
    });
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

function looksLikeInvoiceText(text: string): boolean {
  return /\b(invoice|total|payable|freight|shipping|usd|kes|ksh)\b/i.test(text);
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
    if (useful(text) && looksLikeInvoiceText(text)) return { text, method: "pdf-text", readable: true };
    const pages = await renderPdfPages(input.bytes);
    const ocrBits: string[] = [];
    for (const page of pages) {
      const ocr = await ocrImage(page, "png");
      if (ocr.trim()) ocrBits.push(ocr);
    }
    const ocrText = ocrBits.join("\n");
    if (useful(ocrText) && looksLikeInvoiceText(ocrText)) return { text: ocrText, method: "ocr", readable: true };
    return { text: text || ocrText, method: "none", readable: false };
  }

  if (mime.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(name)) {
    const ocr = await ocrImage(input.bytes, imageExt(mime, name));
    if (useful(ocr) && looksLikeInvoiceText(ocr)) return { text: ocr, method: "ocr", readable: true };
    return { text: ocr, method: "none", readable: false };
  }

  return { text: "", method: "none", readable: false };
}
