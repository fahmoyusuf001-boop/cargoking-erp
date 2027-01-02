import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { canProposeSparePrice, canSeeSpares } from "@/lib/permissions";
import { spareNeedPriceMessage } from "@/lib/spares";
import { OfficeError } from "@/server/office-store";
import {
  addSpareCustomer,
  chooseSalePayment,
  createSpareOrder,
  editSpareOrder,
  decideSaleCredit,
  decideSpareCount,
  decideSpareIssue,
  decideSparePrice,
  decideSparePrices,
  proposeSparePrice,
  proposeSparePrices,
  receiveSpareOrder,
  recordSparePayment,
  requestSpareIssue,
  saveSpareDuplicateDays,
  countSparePartsNeedingPrice,
  saveSparePart,
  setSparesManager,
  submitSpareCount,
} from "@/server/spares";
import { requestSpareDelete } from "@/server/spares-delete";
import { addSparePartAlias, addSparePartType, saveSpareCategory, updateSparePartMoney } from "@/server/spares-catalog";
import { guardFormPost } from "@/server/form-submit-guard";

function back(form: FormData, fallback: string) {
  const next = String(form.get("back") || "").trim();
  return next.startsWith("/spares") || next === "/admin" ? next : fallback;
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const action = String(form.get("action") || "");
  const dest = back(form, "/spares");
  if (action !== "manager" && action !== "job-clerk" && !canSeeSpares(user)) return respond(req, 403, "AYG AUTO SPARES is not on your account", "/");
  try {
    if (action === "manager") {
      await setSparesManager(user, String(form.get("userId") || ""), String(form.get("enabled") || "") === "1");
      return respond(req, 200, "Spares manager updated", "/admin");
    }
    if (action === "job-clerk") {
      const { setJobCardClerk } = await import("@/server/spares-jobs");
      await setJobCardClerk(user, String(form.get("userId") || ""), String(form.get("enabled") || "") === "1");
      return respond(req, 200, "Job card clerk updated", "/admin");
    }
    if (action === "part") {
      const saved = await saveSparePart(user, {
        category: String(form.get("category") || ""),
        name: String(form.get("name") || ""),
        unit: String(form.get("unit") || ""),
        reorderLevel: String(form.get("reorderLevel") || "0"),
        barcode: String(form.get("barcode") || ""),
        code: String(form.get("code") || ""),
        fits: String(form.get("fits") || ""),
        partType: String(form.get("partType") || ""),
        position: String(form.get("position") || ""),
        makeModel: String(form.get("makeModel") || ""),
        sizeSpec: String(form.get("sizeSpec") || ""),
        oemNumbers: String(form.get("oemNumbers") || ""),
        brand: String(form.get("brand") || ""),
        compatibleModels: String(form.get("compatibleModels") || ""),
        aliases: String(form.get("aliases") || ""),
        shelfLocation: String(form.get("shelfLocation") || ""),
      });
      const proposed = String(form.get("sellPriceKes") || "").trim();
      if (saved?.id && proposed) await proposeSparePrice(user, saved.id, proposed);
      return respond(req, 200, proposed ? "Part saved. Price sent for manager approval" : "Part saved", dest);
    }
    if (action === "part-edit") {
      await updateSparePartMoney(user, {
        partId: String(form.get("partId") || ""),
        costKes: String(form.get("costKes") || ""),
        unit: String(form.get("unit") || ""),
      });
      return respond(req, 200, "Part cost and unit saved", dest);
    }
    if (action === "alias") {
      await addSparePartAlias(user, String(form.get("partId") || ""), String(form.get("alias") || ""));
      return respond(req, 200, "Alias saved", dest);
    }
    if (action === "part-type") {
      await addSparePartType(user, String(form.get("categoryId") || ""), String(form.get("partTypeName") || ""));
      return respond(req, 200, "Part type saved", dest);
    }
    if (action === "category") {
      await saveSpareCategory(user, {
        id: String(form.get("id") || "") || undefined,
        name: String(form.get("name") || ""),
        prefix: String(form.get("prefix") || ""),
        defaultFits: String(form.get("defaultFits") || "BOTH"),
        active: String(form.get("active") || "1"),
      });
      return respond(req, 200, "Category saved", dest);
    }
    if (action === "edit-order") {
      const lineIds = form.getAll("lineId").map((value) => String(value));
      await editSpareOrder(user, {
        orderId: String(form.get("orderId") || ""),
        supplierName: String(form.get("supplierName") || ""),
        lines: lineIds.map((id) => ({
          id,
          qtyOrdered: String(form.get(`qty_${id}`) || ""),
          unitCostKes: String(form.get(`cost_${id}`) || ""),
        })),
      });
      return respond(req, 200, "Purchase order updated", dest);
    }
    if (action === "order") {
      await createSpareOrder(user, {
        supplierName: String(form.get("supplierName") || ""),
        partId: String(form.get("partId") || ""),
        qty: String(form.get("qty") || ""),
        unitCostKes: String(form.get("unitCostKes") || ""),
        notes: String(form.get("notes") || ""),
      });
      return respond(req, 200, "Purchase order saved", dest);
    }
    if (action === "receive") {
      const photo = form.get("photo");
      const file = photo instanceof File && photo.size > 0
        ? { bytes: Buffer.from(await photo.arrayBuffer()), mime: photo.type || "image/jpeg", name: photo.name || "invoice" }
        : null;
      const lineIds = form.getAll("lineId").map((value) => String(value));
      const received = await receiveSpareOrder(user, {
        orderId: String(form.get("orderId") || ""),
        invoiceNumber: String(form.get("invoiceNumber") || ""),
        photo: file,
        lines: lineIds.map((lineId) => ({ lineId, qty: String(form.get(`qty_${lineId}`) || "0") })),
        form,
      });
      if (canProposeSparePrice(user)) {
        for (const line of received.received) {
          const proposed = String(form.get(`sellPrice_${line.lineId}`) || "").trim();
          if (proposed) await proposeSparePrice(user, line.partId, proposed);
        }
      }
      const needPrice = (await countSparePartsNeedingPrice());
      const receiveBack = needPrice > 0 ? `${dest}${dest.includes("?") ? "&" : "?"}needPrice=${needPrice}` : dest;
      const receiveMessage = needPrice > 0
        ? `Stock received. ${spareNeedPriceMessage(needPrice)}`
        : "Stock received";
      return respond(req, 200, receiveMessage, receiveBack);
    }
    if (action === "customer") {
      await addSpareCustomer(user, String(form.get("name") || ""), String(form.get("phone") || ""));
      return respond(req, 200, "Customer saved", dest);
    }
    if (action === "issue") {
      const partIds = form.getAll("partId").map((value) => String(value));
      const result = await requestSpareIssue(user, {
        customerId: String(form.get("customerId") || ""),
        truckId: String(form.get("truckId") || ""),
        plate: String(form.get("plate") || ""),
        jobCardNo: String(form.get("jobCardNo") || ""),
        jobCardId: String(form.get("jobCardId") || ""),
        ownerName: String(form.get("ownerName") || ""),
        contactName: String(form.get("contactName") || ""),
        contactPhone: String(form.get("contactPhone") || ""),
        dueDate: String(form.get("dueDate") || ""),
        kind: String(form.get("kind") || "ISSUE"),
        payMode: String(form.get("payMode") || ""),
        newTyresFitted: String(form.get("newTyresFitted") || ""),
        lines: partIds.map((partId, index) => ({
          partId,
          qty: String(form.getAll("qty")[index] || ""),
          tyres: form.getAll("tyreSerial").map((serial, tyreIndex) => ({
            serial: String(serial),
            position: String(form.getAll("tyrePosition")[tyreIndex] || ""),
            condition: String(form.getAll("tyreCondition")[tyreIndex] || ""),
            oldSerial: String(form.getAll("tyreOldSerial")[tyreIndex] || ""),
          })),
        })),
      });
      const message = result.duplicateHold || result.softWarning || result.tyreSerialHold ? result.warning : "Request sent for approval";
      return respond(req, 200, message, dest);
    }
    if (action === "duplicate-days") {
      const saved = await saveSpareDuplicateDays(user, String(form.get("duplicateDays") || ""), String(form.get("warningDays") || ""));
      return respond(req, 200, `Repeat windows saved: block ${saved.duplicateDays} days, warning ${saved.warningDays} days`, dest);
    }
    if (action === "decide-issue") {
      await decideSpareIssue(user, String(form.get("issueId") || ""), String(form.get("decision") || "") === "reject" ? "reject" : "approve", String(form.get("duplicateOk") || "") === "1", String(form.get("note") || ""), String(form.get("tyreSerialOk") || "") === "1");
      return respond(req, 200, "Request decided", dest);
    }
    if (action === "count") {
      const partIds = form.getAll("partId").map((value) => String(value));
      await submitSpareCount(user, partIds.map((partId) => ({ partId, countedQty: String(form.get(`counted_${partId}`) || "") })));
      return respond(req, 200, "Stock count sent for approval", dest);
    }
    if (action === "decide-count") {
      await decideSpareCount(user, String(form.get("countId") || ""), String(form.get("decision") || "") === "reject" ? "reject" : "approve");
      return respond(req, 200, "Stock count decided", dest);
    }
    if (action === "price") {
      await proposeSparePrice(user, String(form.get("partId") || ""), String(form.get("sellPriceKes") || ""));
      return respond(req, 200, "Price sent for admin approval", dest);
    }
    if (action === "price-all") {
      const partIds = form.getAll("partId").map((value) => String(value));
      const result = await proposeSparePrices(user, partIds.map((partId) => ({
        partId,
        sellPriceKes: String(form.get(`sellPriceKes_${partId}`) || ""),
      })));
      if (result.errors.length) {
        const fail = result.errors.map((row) => `${row.partId}:${row.message}`).join("|");
        const next = `${dest}${dest.includes("?") ? "&" : "?"}priceFail=${encodeURIComponent(fail)}`;
        const message = result.saved
          ? `${result.saved} price${result.saved === 1 ? "" : "s"} sent for admin approval. ${result.errors.length} row${result.errors.length === 1 ? "" : "s"} rejected.`
          : result.errors[0]?.message || "Could not save those prices";
        return respond(req, result.saved ? 200 : 400, message, next);
      }
      return respond(req, 200, `${result.saved} price${result.saved === 1 ? "" : "s"} sent for manager approval`, dest);
    }
    if (action === "decide-price") {
      await decideSparePrice(user, String(form.get("partId") || ""), String(form.get("decision") || "") === "reject" ? "reject" : "approve", String(form.get("approvedPrice") || ""));
      return respond(req, 200, "Price decided", dest);
    }
    if (action === "decide-prices") {
      const partIds = form.getAll("partId").map((value) => String(value));
      const decided = await decideSparePrices(user, partIds, "approve");
      if (decided.errors.length) {
        const message = decided.decided
          ? `${decided.decided} price${decided.decided === 1 ? "" : "s"} approved. ${decided.errors[0]}`
          : decided.errors[0];
        return respond(req, decided.decided ? 200 : 400, message, dest);
      }
      return respond(req, 200, `${decided.decided} price${decided.decided === 1 ? "" : "s"} approved`, dest);
    }
    if (action === "pay") {
      await recordSparePayment(user, {
        customerId: String(form.get("customerId") || "") || undefined,
        supplierId: String(form.get("supplierId") || "") || undefined,
        invoiceId: String(form.get("invoiceId") || "") || undefined,
        amountKes: String(form.get("amountKes") || ""),
        method: String(form.get("method") || "CASH"),
        reference: String(form.get("reference") || ""),
      });
      return respond(req, 200, "Payment recorded", dest);
    }
    if (action === "sale-pay") {
      const result = await chooseSalePayment(user, {
        issueId: String(form.get("issueId") || ""),
        payMode: String(form.get("payMode") || ""),
        mpesaCode: String(form.get("mpesaCode") || ""),
        creditTerm: String(form.get("creditTerm") || ""),
        customDate: String(form.get("customDate") || ""),
        contactName: String(form.get("contactName") || ""),
        contactPhone: String(form.get("contactPhone") || ""),
      });
      const issueId = String(form.get("issueId") || "");
      return respond(req, 200, result.creditPending ? "Credit sent for approval. The clerk cannot approve it." : "Invoice ready", result.creditPending ? "/spares/sales" : `/spares/sales/${issueId}`);
    }
    if (action === "delete-request") {
      await requestSpareDelete(user, {
        entity: String(form.get("entity") || ""),
        entityId: String(form.get("entityId") || ""),
        reason: String(form.get("reason") || ""),
      });
      return respond(req, 200, "Delete requested, waiting for Super Admin", dest);
    }
    if (action === "decide-credit") {
      await decideSaleCredit(user, String(form.get("issueId") || ""), String(form.get("decision") || "") === "reject" ? "reject" : "approve", String(form.get("creditTerm") || ""), String(form.get("customDate") || ""));
      return respond(req, 200, "Credit decided", "/spares/credit");
    }
    return respond(req, 400, "Unknown action", dest);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, dest);
    console.error("spares action failed", error instanceof Error ? error.message : error);
    return respond(req, 500, "Could not save that spares change", dest);
  }
}
