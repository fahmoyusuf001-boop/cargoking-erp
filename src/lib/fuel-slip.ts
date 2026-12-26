import { formatDisplayDate, formatNairobiDateTime, isoDate } from "@/lib/dates";
import { fuelCargoType, type FuelRecordView } from "@/lib/fuel-records";

export type FuelEntryForm = {
  fuelingDate: string;
  truckId: string;
  truckNumber: string;
  truckOwner: string;
  truckCompany: string;
  containerNumber: string;
  cargoType: string;
  blNumber: string;
  loadNote: string;
  litres: string;
  approvedBy: string;
  givenBy: string;
  containerPending: string;
};

export type FuelSlipRow = { label: string; value: string; bold?: boolean };

export type FuelSlip = {
  referenceId: string;
  recordedAt: string;
  fuelingDate: string;
  truckNumber: string;
  rows: FuelSlipRow[];
  fileName: string;
  pending: boolean;
};

function kes(value: number): string {
  return value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function displayDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  if (!year || !month || !day) return iso;
  return `${day}/${month}/${year}`;
}

export function fuelSlipPriceLabel(record: Pick<FuelRecordView, "pricePerLitre" | "basePumpPricePerLitre" | "discountPerLitre">): string {
  const effective = `KES ${kes(record.pricePerLitre)}`;
  if (!(record.discountPerLitre > 0)) return effective;
  return `${effective} (EPRA ${kes(record.basePumpPricePerLitre)} - ${kes(record.discountPerLitre)} disc)`;
}

export function fuelSlipFileName(truckNumber: string, fuelingDate: string): string {
  const plate = truckNumber.replace(/\s+/g, "").toUpperCase() || "TRUCK";
  return `AYG-Fuel-Slip-${plate}-${fuelingDate || "date"}.png`;
}

export function fuelSlipFromRecord(record: FuelRecordView, recordedBy = ""): FuelSlip {
  const pending = Boolean(record.containerPending);
  const loose = fuelCargoType(record.cargoType) === "LOOSE";
  const rows: FuelSlipRow[] = [
    { label: "Fueling Date", value: displayDate(record.fuelingDate) },
    { label: "Truck Number", value: record.truckNumber || "—" },
    { label: "Truck Owner", value: record.truckOwner || "—" },
    { label: "Truck Company", value: record.truckCompany || "—" },
  ];
  if (pending) {
    rows.push({ label: "Container / BL", value: "PENDING CONTAINER", bold: true });
  } else {
    rows.push(
      { label: "Cargo Type", value: loose ? "Loose Cargo" : "Containerized" },
      loose
        ? { label: "BL Number", value: record.blNumber || "—" }
        : { label: "Container Number", value: record.containerNumber || "—" },
    );
    if (loose && record.loadNote.trim()) rows.push({ label: "Load Note", value: record.loadNote.trim() });
  }
  const additional = Number(record.additionalLitres || 0);
  if (additional > 0) {
    const initialLitres = record.initialLitres == null ? Math.round((record.litres - additional) * 100) / 100 : record.initialLitres;
    const initialCost = Math.round((record.totalCost - Number(record.additionalTotalCost || 0)) * 100) / 100;
    const additionalDate = isoDate(record.additionalIssuedAt) || record.fuelingDate;
    rows.push(
      { label: "Initial Issue", value: `${initialLitres.toFixed(2)} L · ${displayDate(record.fuelingDate)} · ${fuelSlipPriceLabel(record)} · KES ${kes(initialCost)} · Given By ${record.givenBy || "—"} · Approved By ${record.approvedBy || "—"}` },
      { label: "Balance / Additional Fuel at Confirmation", value: `+${additional.toFixed(2)} L · ${formatDisplayDate(additionalDate)} · KES ${kes(record.additionalPricePerLitre || 0)} · KES ${kes(record.additionalTotalCost || 0)} · Given By ${record.additionalGivenByName || "—"} · Approved By ${record.additionalApprovedBy || "—"}` },
      { label: "Combined Total", value: `${record.litres.toFixed(2)} L`, bold: true },
      { label: "Total Amount", value: `KES ${kes(record.totalCost)}`, bold: true },
    );
  } else {
    rows.push(
      { label: "Litres", value: `${record.litres.toFixed(2)} L` },
      { label: "Price / Litre", value: fuelSlipPriceLabel(record) },
      { label: "Total Amount", value: `KES ${kes(record.totalCost)}`, bold: true },
    );
  }
  rows.push(
    { label: "Recorded By", value: recordedBy || record.createdByName || record.givenBy || "—" },
  );
  const recordedAt = record.createdAt ? formatNairobiDateTime(record.createdAt) : formatNairobiDateTime(new Date());
  return {
    referenceId: `FUEL-${record.id}`,
    recordedAt,
    fuelingDate: record.fuelingDate,
    truckNumber: record.truckNumber,
    rows,
    fileName: fuelSlipFileName(record.truckNumber, record.fuelingDate),
    pending,
  };
}

/** Screenshot & Confirm clears the Record Fuel form so the next truck can be entered. */
export function resetFuelEntryForm(form: FuelEntryForm, today: string): FuelEntryForm {
  return {
    fuelingDate: today,
    truckId: "",
    truckNumber: "",
    truckOwner: "",
    truckCompany: "",
    containerNumber: "",
    cargoType: "CONTAINERIZED",
    blNumber: "",
    loadNote: "",
    litres: "",
    approvedBy: "",
    givenBy: form.givenBy,
    containerPending: "",
  };
}
