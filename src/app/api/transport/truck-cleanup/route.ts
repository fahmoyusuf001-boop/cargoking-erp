import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { alignCleanupRecord, applyOwnerNameCleanup, applySimilarNameGroups, deleteCleanupTruck, dismissSimilarNameGroup, editCleanupTruck, renameOwnerCompany, undoOwnerCompanyRename, undoOwnerNameCleanup } from "@/server/truck-cleanup";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const fields = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  const back = "/transport/cleanup";
  try {
    if (fields.action === "rename") {
      const result = await renameOwnerCompany(user, fields);
      const renamed = result.ownerName === result.companyName ? result.ownerName : `${result.ownerName} / ${result.companyName}`;
      return respond(req, 200, `Renamed ${fields.fromName} to ${renamed} on ${result.trucks} truck${result.trucks === 1 ? "" : "s"}`, back);
    }
    if (fields.action === "undo-rename") {
      const result = await undoOwnerCompanyRename(user, fields);
      return respond(req, 200, `Undid the rename on ${result.undone} truck${result.undone === 1 ? "" : "s"}`, back);
    }
    if (fields.action === "normalize-names") {
      const result = await applyOwnerNameCleanup(user, fields);
      return respond(req, 200, result.changed ? `Converted ${result.changed} owner and company records to capitals` : "Owner and company names are already capitals with no exact duplicates", back);
    }
    if (fields.action === "undo-normalize") {
      await undoOwnerNameCleanup(user, fields);
      return respond(req, 200, "Undid the owner and company name change", back);
    }
    if (fields.action === "align-similar") {
      const result = await applySimilarNameGroups(user, fields);
      return respond(req, 200, `Aligned ${result.groups} similar-name group${result.groups === 1 ? "" : "s"}`, back);
    }
    if (fields.action === "dismiss-similar") {
      await dismissSimilarNameGroup(user, fields);
      return respond(req, 200, "Left that group unchanged", back);
    }
    if (fields.action === "align-record") {
      await alignCleanupRecord(user, fields);
      return respond(req, 200, "Record aligned to the registered truck owner", `${back}?view=trucks`);
    }
    if (fields.action === "delete" || fields.action === "archive" || fields.action === "merge") {
      if (fields.action === "archive") fields.mode = "archive";
      if (fields.action === "merge") fields.mode = "merge";
      await deleteCleanupTruck(user, fields);
    } else {
      await editCleanupTruck(user, fields);
    }
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  const ok = fields.action === "delete" ? "Truck deleted" : fields.action === "archive" ? "Truck archived" : fields.action === "merge" ? "Truck merged" : "Truck updated";
  return respond(req, 200, ok, fields.action === "edit" ? `${back}?view=trucks` : back);
}
