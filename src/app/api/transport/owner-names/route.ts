import { getCurrentUser } from "@/lib/session";
import { isSuperAdmin } from "@/lib/account-guards";
import { isAdmin } from "@/lib/permissions";
import { existingOwnerCompanyNames } from "@/server/similar-owner-name";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in required" }, { status: 401 });
  const names = await existingOwnerCompanyNames();
  return Response.json({ names, canConfirmSimilar: isAdmin(user) || isSuperAdmin(user) });
}
