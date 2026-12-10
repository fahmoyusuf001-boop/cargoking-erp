import type { ModuleKey } from "./permissions";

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
};

export function slotMeta(slotKey: string): SlotMeta {
  const prefix = slotKey.split(":")[0] || slotKey;
  return SLOT_META[prefix] ?? { module: "DOCUMENTS", financial: false, label: slotKey };
}

export const ALLOWED_MIME = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
