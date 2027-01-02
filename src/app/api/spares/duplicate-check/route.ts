import { NextResponse } from "next/server";
import { canProposeSparePrice } from "@/lib/permissions";
import { spareDisplayName, splitSpareList } from "@/lib/spares-catalog";
import { getCurrentUser } from "@/lib/session";
import { findSparePartDuplicates } from "@/server/spares-catalog";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canProposeSparePrice(user)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const url = new URL(req.url);
  const name = spareDisplayName({
    partType: url.searchParams.get("partType") || "",
    position: url.searchParams.get("position") || "",
    makeModel: url.searchParams.get("makeModel") || "",
    sizeSpec: url.searchParams.get("sizeSpec") || "",
  });
  const duplicates = await findSparePartDuplicates({
    name,
    oemNumbers: splitSpareList(url.searchParams.get("oemNumbers") || ""),
  });
  return NextResponse.json({ name, duplicates });
}
