import { NextResponse } from "next/server";
import { canSeePreviousValues, canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { adviseComparison, checkDeclaredPrice } from "@/server/price-check";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user || !(canSeePreviousValues(user) || canUseCustoms(user))) return NextResponse.json({ error: "Previous Values is not on your account" }, { status: 403 });
  const body = await req.json() as {
    comparisonId?: string;
    description?: string;
    hsCode?: string;
    declaredPerKg?: number | null;
    originalPerKg?: number | null;
    estimated?: boolean;
    lines?: { description?: string; hsCode?: string; declaredPerKg?: number | null; originalPerKg?: number | null }[];
  };
  if (body.comparisonId) {
    await adviseComparison(body.comparisonId, true);
    return NextResponse.json({ ok: true });
  }
  if (body.lines?.length) {
    const results = [];
    for (const line of body.lines.slice(0, 12)) {
      results.push(await checkDeclaredPrice({
        description: line.description || "",
        hsCode: line.hsCode || "",
        declaredPerKg: line.declaredPerKg ?? null,
        originalPerKg: line.originalPerKg ?? null,
        estimated: body.estimated,
        online: true,
      }));
    }
    return NextResponse.json({ results });
  }
  const result = await checkDeclaredPrice({
    description: body.description || "",
    hsCode: body.hsCode || "",
    declaredPerKg: body.declaredPerKg ?? null,
    originalPerKg: body.originalPerKg ?? null,
    estimated: body.estimated,
    online: true,
  });
  return NextResponse.json(result);
}
