import { execFile } from "node:child_process";
import { writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { parseIdfText } from "@/lib/duty/idf";
import { guardFormPost } from "@/server/form-submit-guard";

const run = promisify(execFile);

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose an IDF PDF" }, { status: 400 });
  const target = path.join(tmpdir(), `idf-${Date.now()}.pdf`);
  await writeFile(target, Buffer.from(await file.arrayBuffer()));
  try {
    const { stdout } = await run("pdftotext", ["-layout", target, "-"], { timeout: 20000, maxBuffer: 8_000_000 });
    const parsed = parseIdfText(stdout);
    if (!parsed) return NextResponse.json({ error: "This PDF is not a KRA Import Declaration Form" }, { status: 400 });
    try {
      const { rowsFromIdf } = await import("@/lib/previous-capture");
      const { rememberPreviousRows } = await import("@/server/previous-values");
      await rememberPreviousRows(rowsFromIdf({ idfNo: parsed.idfNo, lines: parsed.lines }));
    } catch (error) {
      console.warn("Previous values auto-save failed.", error instanceof Error ? error.message : error);
    }
    return NextResponse.json({ fx: parsed.fx, lines: parsed.lines, note: `IDF ${parsed.idfNo || "read"}. Type the freight. The form does not set it.` });
  } finally {
    await unlink(target).catch(() => undefined);
  }
}
