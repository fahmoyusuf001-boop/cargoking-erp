import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { canHandOverSpareJobPart, canSeeSpares } from "@/lib/permissions";
import { OfficeError } from "@/server/office-store";
import {
  findOpenJobCardForTruck,
  addSpareJobAfterPhotos,
  approveSpareJobParts,
  approveSpareNoOldPart,
  closeSpareJobCard,
  finishSpareJobCard,
  openSpareOilChangeJob,
  confirmSpareJobPaper,
  decideSpareJobChange,
  confirmSpareJobParts,
  markSpareJobNoParts,
  markSpareJobPartHandedOver,
  openSpareJobCard,
  readJobPhoto,
  recordSpareOldPart,
  requestSpareJobChange,
  requestSpareJobPart,
  saveSpareJobPaperAll,
  saveSpareJobSignature,
  saveSpareJobWork,
} from "@/server/spares-jobs";
import { guardFormPost } from "@/server/form-submit-guard";

function back(form: FormData, fallback: string) {
  const next = String(form.get("back") || "").trim();
  return next.startsWith("/spares") || next.startsWith("/admin") ? next : fallback;
}

function dataUrlPhoto(value: string): { bytes: Buffer; mime: string; name: string } | null {
  const match = value.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { bytes: Buffer.from(match[2], "base64"), mime: match[1], name: "signature.png" };
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!canSeeSpares(user) && !canHandOverSpareJobPart(user)) return respond(req, 403, "AYG AUTO SPARES is not on your account", "/");
  const form = await req.formData();
  const action = String(form.get("action") || "");
  const jobCardId = String(form.get("jobCardId") || "");
  const dest = back(form, jobCardId ? `/spares/jobs/${jobCardId}` : "/spares/jobs");
  try {
    if (action === "open") {
      const photos = [];
      for (const file of form.getAll("photos")) {
        const photo = await readJobPhoto(file);
        if (photo) photos.push(photo);
      }
      const card = await openSpareJobCard(user, {
        truckId: String(form.get("truckId") || ""),
        trailerNo: String(form.get("trailerNo") || ""),
        driverName: String(form.get("driverName") || ""),
        driverPhone: String(form.get("driverPhone") || ""),
        odometerKm: String(form.get("odometerKm") || ""),
        complaint: String(form.get("complaint") || ""),
        photos,
      });
      const warn = card.odometerWarn ? " Warning: odometer jumped more than 5,000 km since the last job card." : "";
      return respond(req, 200, `${card.number} opened.${warn}`, `/spares/jobs/${card.id}`);
    }
    if (action === "work") {
      await saveSpareJobWork(user, {
        id: jobCardId,
        mechanicName: String(form.get("mechanicName") || ""),
        mechanicPhone: String(form.get("mechanicPhone") || ""),
        findings: String(form.get("findings") || ""),
        workDone: String(form.get("workDone") || ""),
      });
      return respond(req, 200, "Findings and work saved", dest);
    }
    if (action === "no-parts") {
      await markSpareJobNoParts(user, jobCardId, form);
      return respond(req, 200, "No parts needed on this job card", dest);
    }
    if (action === "parts-done") {
      await confirmSpareJobParts(user, jobCardId, form);
      return respond(req, 200, "Parts step saved", dest);
    }
    if (action === "request-part") {
      await requestSpareJobPart(user, {
        jobCardId,
        partId: String(form.get("partId") || ""),
        qty: String(form.get("qty") || ""),
        newTyresFitted: String(form.get("newTyresFitted") || ""),
        tyres: form.getAll("tyreSerial").map((serial, tyreIndex) => ({
          serial: String(serial),
          position: String(form.getAll("tyrePosition")[tyreIndex] || ""),
          condition: String(form.getAll("tyreCondition")[tyreIndex] || ""),
          oldSerial: String(form.getAll("tyreOldSerial")[tyreIndex] || ""),
        })),
      });
      return respond(req, 200, "Part requested. Record the old part before approval.", dest);
    }
    if (action === "old-part") {
      await recordSpareOldPart(user, {
        lineId: String(form.get("lineId") || ""),
        qty: String(form.get("qty") || ""),
        noOldPart: String(form.get("noOldPart") || "") === "1",
        reason: String(form.get("reason") || ""),
        photo: await readJobPhoto(form.get("photo")),
        oldTyreSerial: String(form.get("oldTyreSerial") || ""),
      });
      return respond(req, 200, "Old part step saved", dest);
    }
    if (action === "approve-no-old") {
      await approveSpareNoOldPart(user, String(form.get("lineId") || ""));
      return respond(req, 200, "No old part approved", dest);
    }
    if (action === "sign") {
      const drawn = dataUrlPhoto(String(form.get("signatureData") || ""));
      const uploaded = await readJobPhoto(form.get("paper"));
      if (String(form.get("role") || "") === "SPARES_MANAGER") {
        const { spareJobCardDetail } = await import("@/server/spares-jobs");
        const detail = await spareJobCardDetail(user, jobCardId);
        if (detail.lines.some((line) => line.status === "PENDING" || (line.noOldPart && !line.noOldPartApproved))) {
          await approveSpareJobParts(user, jobCardId);
        }
      }
      await saveSpareJobSignature(user, {
        jobCardId,
        role: String(form.get("role") || ""),
        signerName: String(form.get("signerName") || ""),
        signerPhone: String(form.get("signerPhone") || ""),
        image: uploaded || drawn,
        paper: Boolean(uploaded),
      });
      return respond(req, 200, uploaded ? "Signed on paper" : "Signature saved", dest);
    }
    if (action === "paper-all") {
      const uploaded = await readJobPhoto(form.get("paper"));
      if (!uploaded) throw new OfficeError("Upload a photo of the signed paper");
      await saveSpareJobPaperAll(user, jobCardId, uploaded);
      return respond(req, 200, "Signed on paper. Spares manager must confirm the upload.", dest);
    }
    if (action === "confirm-paper") {
      await confirmSpareJobPaper(user, jobCardId);
      return respond(req, 200, "Paper upload confirmed", dest);
    }
    if (action === "after-photos") {
      const photos = [];
      for (const file of form.getAll("photos")) {
        const photo = await readJobPhoto(file);
        if (photo) photos.push(photo);
      }
      await addSpareJobAfterPhotos(user, jobCardId, photos);
      return respond(req, 200, "After photos saved", dest);
    }
    if (action === "approve-parts") {
      await approveSpareJobParts(user, jobCardId);
      return respond(req, 200, "Parts approved", dest);
    }
    if (action === "hand-over") {
      await markSpareJobPartHandedOver(user, String(form.get("lineId") || ""));
      return respond(req, 200, "Handed over", dest.startsWith("/spares") ? dest : "/spares/issue");
    }
    if (action === "inspection-report") {
      const { saveSpareJobInspectionReport } = await import("@/server/spares-jobs");
      await saveSpareJobInspectionReport(user, jobCardId, String(form.get("inspectionReport") || ""), form);
      return respond(req, 200, "Inspection report saved", dest);
    }
    if (action === "open-oil-change") {
      const raised = await openSpareOilChangeJob(user, {
        jobCardId,
        report: String(form.get("inspectionReport") || ""),
        odometerKm: String(form.get("odometerKm") || ""),
        engineHours: String(form.get("engineHours") || ""),
        lastServiceDate: String(form.get("lastServiceDate") || ""),
        lastServiceOdometerKm: String(form.get("lastServiceOdometerKm") || ""),
        serviceNote: String(form.get("serviceNote") || ""),
        dashboardPhoto: await readJobPhoto(form.get("dashboardPhoto")),
      });
      const message = raised.linkedExisting
        ? `Oil Change already open: ${raised.oilChange.number}`
        : `Service raised: ${raised.oilChange.number}`;
      return respond(req, 200, message, dest);
    }
    if (action === "finish") {
      await finishSpareJobCard(user, jobCardId, String(form.get("inspectionReport") || ""), form);
      return respond(req, 200, "Job card closed", dest);
    }
    if (action === "close") {
      await closeSpareJobCard(user, jobCardId, form);
      return respond(req, 200, "Job card closed", dest);
    }
    if (action === "change-request") {
      await requestSpareJobChange(user, jobCardId, String(form.get("reason") || ""));
      return respond(req, 200, "Change requested, waiting for Super Admin", dest);
    }
    if (action === "decide-change") {
      await decideSpareJobChange(user, String(form.get("requestId") || ""), String(form.get("decision") || "") === "reject" ? "reject" : "approve");
      return respond(req, 200, "Job card change decided", "/admin/approvals");
    }
    return respond(req, 400, "Unknown action", dest);
  } catch (error) {
    if (error instanceof OfficeError) {
      if (action === "open" && error.message.includes("already has open job card")) {
        const existing = await findOpenJobCardForTruck(String(form.get("truckId") || ""));
        const open = existing ? `&open=${encodeURIComponent(existing.id)}` : "";
        return respond(req, error.status, error.message, `/spares/jobs/new?truck=${encodeURIComponent(String(form.get("truckId") || ""))}${open}`);
      }
      return respond(req, error.status, error.message, dest);
    }
    console.error("job card action failed", error instanceof Error ? error.message : error);
    return respond(req, 500, "Could not save that job card change", dest);
  }
}
