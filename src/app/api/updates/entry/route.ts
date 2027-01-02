import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError, saveEntry } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "CLEARING", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  const gates = Object.entries(fields)
    .filter(([key]) => key.startsWith("gate:"))
    .map(([key, value]) => ({ id: key.slice(5), gatedInDate: value }));
  const back = `/updates/${fields.blId}`;
  try {
    await saveEntry(user!.id, fields.blId, {
      status: fields.status || "",
      entryNumber: fields.entryNumber || "",
      station: fields.station || "",
      gates,
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "Entry saved", fields.status === "REGISTERED" ? "/updates?tab=registered" : back);
}
