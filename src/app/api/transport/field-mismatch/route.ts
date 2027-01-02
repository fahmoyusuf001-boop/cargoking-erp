import { NextResponse } from "next/server";
import { canSeeTransportFieldCheck } from "@/lib/permissions";
import { normaliseContainer } from "@/lib/transport";
import { getCurrentUser } from "@/lib/session";
import { warningForTrip } from "@/server/field-check";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canSeeTransportFieldCheck(user)) return NextResponse.json({ warning: "" });
  const url = new URL(req.url);
  const container = url.searchParams.get("container") || "";
  const number = normaliseContainer(container);
  const rows = number ? await prisma.container.findMany({ select: { blId: true, number: true } }) : [];
  const found = rows.find((row) => normaliseContainer(row.number) === number) || null;
  if (!found) return NextResponse.json({ warning: "" });
  const warning = await warningForTrip({
    blId: found.blId,
    container: found.number,
    plate: url.searchParams.get("truck") || "",
    loadingDate: url.searchParams.get("date") || "",
  });
  return NextResponse.json({ warning: warning || "" });
}
