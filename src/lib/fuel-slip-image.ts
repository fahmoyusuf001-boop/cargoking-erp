import type { FuelSlip } from "@/lib/fuel-slip";

const WIDTH = 390;
const SCALE = 3;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the AYG Energy logo."));
    image.src = src;
  });
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) current = next;
    else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

/** Draw the Fuel Slip card to a high-DPI PNG. Buttons stay off the image. */
export async function renderFuelSlipPng(slip: FuelSlip, logoUrl = "/ayg-energy-logo.png"): Promise<Blob> {
  const logo = await loadImage(logoUrl).catch(() => null);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the fuel slip.");
  ctx.font = "600 13px sans-serif";
  const valueWidth = 210;
  const rowHeights = slip.rows.map((row) => Math.max(28, wrapText(ctx, row.value, valueWidth).length * 16 + 12));
  const height = 148 + rowHeights.reduce((sum, row) => sum + row, 0) + 18;
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.strokeStyle = "#d5deea";
  ctx.strokeRect(0.5, 0.5, WIDTH - 1, height - 1);

  if (logo) ctx.drawImage(logo, 16, 14, 48, 48);
  ctx.fillStyle = "#0b1f3a";
  ctx.font = "700 16px sans-serif";
  ctx.fillText("AYG Energy · Fuel Slip", 74, 34);
  ctx.fillStyle = "#1f7a3a";
  ctx.font = "700 11px sans-serif";
  ctx.fillText("SAVED", 74, 52);
  ctx.fillStyle = "#334155";
  ctx.font = "600 11px sans-serif";
  ctx.fillText(slip.referenceId, 16, 82);
  ctx.fillText(slip.recordedAt, 16, 98);

  let y = 116;
  slip.rows.forEach((row, index) => {
    const rowHeight = rowHeights[index];
    ctx.fillStyle = index % 2 ? "#f7fafc" : "#ffffff";
    ctx.fillRect(12, y, WIDTH - 24, rowHeight);
    ctx.fillStyle = "#475569";
    ctx.font = "600 12px sans-serif";
    ctx.fillText(row.label, 20, y + 18);
    ctx.fillStyle = "#0b1f3a";
    ctx.font = row.bold ? "700 13px sans-serif" : "600 13px sans-serif";
    wrapText(ctx, row.value, valueWidth).forEach((line, lineIndex) => {
      ctx.fillText(line, 150, y + 18 + lineIndex * 16);
    });
    y += rowHeight;
  });

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not save the fuel slip image.");
  return blob;
}

export async function shareOrDownloadFuelSlip(
  blob: Blob,
  fileName: string,
  nav: Pick<Navigator, "share" | "canShare"> = navigator,
  doc: Document = document,
): Promise<"shared" | "downloaded"> {
  const file = new File([blob], fileName, { type: "image/png" });
  const canShareFiles = typeof nav.canShare === "function" ? nav.canShare({ files: [file] }) : typeof nav.share === "function";
  if (typeof nav.share === "function" && canShareFiles) {
    try {
      await nav.share({ files: [file], title: "AYG Energy Fuel Slip" });
      return "shared";
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = doc.createElement("a");
  link.href = url;
  link.download = fileName;
  doc.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return "downloaded";
}
