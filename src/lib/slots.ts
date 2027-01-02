import { can, canRefundDeposits, type ModuleKey, type Principal } from "./permissions";

export type SlotMeta = {
  module: ModuleKey;
  financial: boolean;
  label: string;
};

export const SLOT_META: Record<string, SlotMeta> = {
  bl_copy: { module: "DOCUMENTS", financial: false, label: "Original BL / telex release" },
  commercial_invoice: { module: "DOCUMENTS", financial: false, label: "Commercial invoice" },
  packing_list: { module: "DOCUMENTS", financial: false, label: "Packing list" },
  certificate_of_origin: { module: "DOCUMENTS", financial: false, label: "Certificate of origin" },
  client_instruction: { module: "DOCUMENTS", financial: false, label: "Client instruction" },
  idf: { module: "CLEARING", financial: false, label: "IDF / iCMS" },
  coc: { module: "CLEARING", financial: false, label: "KEBS / PVoC certificate" },
  permit: { module: "CLEARING", financial: false, label: "Permit" },
  entry: { module: "CLEARING", financial: false, label: "Customs entry" },
  release_order: { module: "CLEARING", financial: false, label: "Release order" },
  delivery_order: { module: "CLEARING", financial: false, label: "Delivery order" },
  pickup_order: { module: "PORT", financial: false, label: "Pickup order" },
  gate_pass: { module: "PORT", financial: false, label: "Gate pass" },
  pod: { module: "TRANSPORT", financial: false, label: "Proof of delivery" },
  eir_full: { module: "TRANSPORT", financial: false, label: "Gate-out EIR" },
  eir_empty: { module: "GUARANTEES", financial: false, label: "Empty-return EIR" },
  guarantee_letter: { module: "GUARANTEES", financial: false, label: "Guarantee letter" },
  charge: { module: "ACCOUNTS", financial: true, label: "Invoice / charge document" },
  payment: { module: "ACCOUNTS", financial: true, label: "Payment proof" },
  deposit: { module: "ACCOUNTS", financial: true, label: "Deposit receipt" },
  client_invoice: { module: "ACCOUNTS", financial: true, label: "Client invoice" },
  refund: { module: "ACCOUNTS", financial: true, label: "Guarantee refund proof" },
  duty_assessment: { module: "ACCOUNTS", financial: true, label: "Duty assessment" },
  facilitation: { module: "ACCOUNTS", financial: true, label: "Facilitation note" },
  note: { module: "DOCUMENTS", financial: false, label: "Note photo" },
  invoice: { module: "ACCOUNTS", financial: true, label: "Charge invoice" },
  doinvoice: { module: "DELIVERY", financial: true, label: "DO or extra-charge invoice" },
  doguarantee: { module: "DELIVERY", financial: false, label: "Guarantee document" },
  returneir: { module: "EMPTY", financial: false, label: "Interchange (EIR)" },
  do: { module: "DELIVERY", financial: true, label: "Proof of payment" },
  depositproof: { module: "DELIVERY", financial: true, label: "Container deposit proof" },
  depositrefund: { module: "DELIVERY", financial: true, label: "Container deposit refund proof" },
};

export function slotMeta(slotKey: string): SlotMeta {
  const prefix = slotKey.split(":")[0] || slotKey;
  return SLOT_META[prefix] ?? { module: "DOCUMENTS", financial: false, label: slotKey };
}

export const ALLOWED_MIME = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

/** The type we will store, or null when the file is not a PDF, JPG, PNG, WEBP or phone photo. */
export function uploadMime(type: string, fileName: string): string | null {
  const raw = (type || "").split(";")[0].trim().toLowerCase();
  const named = raw === "image/jpg" ? "image/jpeg" : raw;
  if (ALLOWED_MIME.has(named)) return named;
  if (named && named !== "application/octet-stream") return null;
  const ext = (fileName.split(".").pop() || "").toLowerCase();
  return MIME_BY_EXT[ext] ?? null;
}

/** A stored file the server has confirmed. A response without an id is not a success. */
export function confirmedUpload(payload: unknown): { id: string; fileName: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as { id?: unknown; fileName?: unknown };
  if (typeof record.id !== "string" || !record.id) return null;
  return { id: record.id, fileName: typeof record.fileName === "string" && record.fileName ? record.fileName : "File" };
}

/** Delivery Order can attach proof of payment. Accounts can attach it too. A missing slot is not treated as a documents upload. */
export function canUploadSlot(user: Principal | null | undefined, slotKey: string): boolean {
  if (!user) return false;
  const meta = slotMeta(slotKey);
  const ownsSlot = can(user, meta.module, "edit");
  const accounts = can(user, "ACCOUNTS", "edit");
  const guarantee = (slotKey === "doguarantee" || slotKey.startsWith("doguarantee")) && (can(user, "DELIVERY", "edit") || can(user, "CLEARING", "edit"));
  const deposit = (slotKey === "depositproof" || slotKey === "depositrefund") && (can(user, "DELIVERY", "edit") || accounts || canRefundDeposits(user));
  return meta.module === "ACCOUNTS" && meta.financial ? accounts : ownsSlot || (meta.financial && accounts) || guarantee || deposit;
}
