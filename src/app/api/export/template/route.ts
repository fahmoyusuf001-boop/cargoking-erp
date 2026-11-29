import { NextResponse } from "next/server";
import { templateWorkbook } from "@/lib/exporters";
import { getCurrentUser } from "@/lib/session";
import { can } from "@/lib/permissions";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const kind = new URL(req.url).searchParams.get("kind") === "statement" ? "statement" : "bl";
  if (kind === "statement" && !can(user, "ACCOUNTS", "view")) {
    return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  }
  if (kind === "bl" && !can(user, "CLEARING", "view")) {
    return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  }
  const buffer = await templateWorkbook(kind);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cargoking-${kind}-template.xlsx"`,
    },
  });
}
