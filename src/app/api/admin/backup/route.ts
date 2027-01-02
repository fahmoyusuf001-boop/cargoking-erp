import { NextResponse } from "next/server";
import { nairobiToday } from "@/lib/dates";
import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { buildBackupZip } from "@/server/stored-files";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!isSuperAdmin(user)) return NextResponse.json({ error: "Only a Super Admin can download a backup" }, { status: 403 });
  const zip = await buildBackupZip();
  const stamp = nairobiToday();
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(zip.length),
      "Content-Disposition": `attachment; filename="cargoking-backup-${stamp}.zip"`,
    },
  });
}
