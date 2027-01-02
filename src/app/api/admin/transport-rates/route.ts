import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { decideTransportRateOverride, saveContainerTransportType, saveTransportRateCard } from "@/server/transport-rates";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  const action = fields.action || "save-rate";
  const back = fields.back || "/admin/transport-rates";
  try {
    if (action === "container-type") {
      await saveContainerTransportType(user, fields.containerId, fields.transportType);
      return respond(req, 200, "Container type saved.", back);
    }
    if (action === "decide") {
      await decideTransportRateOverride(user, fields.id, fields.decision === "REJECT" ? "REJECT" : "APPROVE", fields.decisionNote || "");
      return respond(req, 200, fields.decision === "REJECT" ? "Under-rate request rejected." : "Under-rate request approved.", "/admin/approvals");
    }
    await saveTransportRateCard(user, {
      containerType: fields.containerType || "",
      destination: fields.destination || "",
      amountKes: fields.amountKes || "",
      permitKes: fields.permitKes || "0",
    });
    return respond(req, 200, "Transport rate saved.", "/admin/transport-rates");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
}
