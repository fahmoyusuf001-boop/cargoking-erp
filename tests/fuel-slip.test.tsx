import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FuelSlipModal } from "../src/components/fuel-slip";
import { fuelSlipFileName, fuelSlipFromRecord, resetFuelEntryForm, type FuelEntryForm } from "../src/lib/fuel-slip";
import { shareOrDownloadFuelSlip } from "../src/lib/fuel-slip-image";
import type { FuelRecordView } from "../src/lib/fuel-records";

const containerized: FuelRecordView = {
  id: "fuelcontainer1",
  fuelingDate: "2026-12-25",
  truckNumber: "KCA 904L",
  truckOwner: "Peter Otieno",
  truckCompany: "BSH Logistics",
  containerNumber: "TGHU7654321",
  containerKey: "TGHU7654321",
  cargoType: "CONTAINERIZED",
  loadNote: "",
  blNumber: "DEMOBL-OPEN",
  consignee: "DEMO Coastline Mills",
  litres: 350,
  pricePerLitre: 218.61,
  basePumpPricePerLitre: 221.61,
  discountPerLitre: 3,
  totalCost: 76513.5,
  givenBy: "Pump Attendant",
  approvedBy: "AYG",
  createdAt: "2026-12-25T11:30:00.000Z",
  createdByName: "Pump Attendant",
};

const loose: FuelRecordView = {
  ...containerized,
  id: "fuelloose1",
  cargoType: "LOOSE",
  containerNumber: "",
  containerKey: "",
  blNumber: "DEMOBL-LOOSE",
  loadNote: "HRC coils",
  litres: 180,
  pricePerLitre: 185.5,
  basePumpPricePerLitre: 185.5,
  discountPerLitre: 0,
  totalCost: 33390,
};

const filledForm: FuelEntryForm = {
  fuelingDate: "2026-12-25",
  truckId: "truck-1",
  truckNumber: "KCA 904L",
  truckOwner: "Peter Otieno",
  truckCompany: "BSH Logistics",
  containerNumber: "TGHU7654321",
  cargoType: "LOOSE",
  blNumber: "DEMOBL-LOOSE",
  loadNote: "HRC coils",
  litres: "180",
  approvedBy: "AYG",
  givenBy: "Pump Attendant",
  containerPending: "",
};

describe("AYG Energy Fuel Slip", () => {
  it("builds the containerized slip from the saved record", () => {
    const slip = fuelSlipFromRecord(containerized);
    expect(slip.referenceId).toBe("FUEL-fuelcontainer1");
    expect(slip.recordedAt).toContain("EAT");
    expect(slip.fileName).toBe("AYG-Fuel-Slip-KCA904L-2026-12-25.png");
    expect(slip.rows).toEqual([
      { label: "Fueling Date", value: "25/12/2026" },
      { label: "Truck Number", value: "KCA 904L" },
      { label: "Truck Owner", value: "Peter Otieno" },
      { label: "Truck Company", value: "BSH Logistics" },
      { label: "Cargo Type", value: "Containerized" },
      { label: "Container Number", value: "TGHU7654321" },
      { label: "Litres", value: "350.00 L" },
      { label: "Price / Litre", value: "KES 218.61 (EPRA 221.61 - 3.00 disc)" },
      { label: "Total Amount", value: "KES 76,513.50", bold: true },
      { label: "Recorded By", value: "Pump Attendant" },
    ]);
  });

  it("builds the Loose Cargo slip with BL Number and Load Note", () => {
    const slip = fuelSlipFromRecord(loose);
    expect(slip.rows.map((row) => row.label)).toEqual([
      "Fueling Date",
      "Truck Number",
      "Truck Owner",
      "Truck Company",
      "Cargo Type",
      "BL Number",
      "Load Note",
      "Litres",
      "Price / Litre",
      "Total Amount",
      "Recorded By",
    ]);
    expect(slip.rows.find((row) => row.label === "Cargo Type")?.value).toBe("Loose Cargo");
    expect(slip.rows.find((row) => row.label === "BL Number")?.value).toBe("DEMOBL-LOOSE");
    expect(slip.rows.find((row) => row.label === "Load Note")?.value).toBe("HRC coils");
    expect(slip.rows.find((row) => row.label === "Price / Litre")?.value).toBe("KES 185.50");
    expect(slip.rows.some((row) => row.label === "Container Number")).toBe(false);
  });

  it("renders the slip table and both action buttons", () => {
    const html = renderToStaticMarkup(<FuelSlipModal slip={fuelSlipFromRecord(loose)} onConfirm={() => undefined} />);
    expect(html).toContain("AYG Energy · Fuel Slip");
    expect(html).toContain("SAVED");
    expect(html).toContain("FUEL-fuelloose1");
    expect(html).toContain("DEMOBL-LOOSE");
    expect(html).toContain("HRC coils");
    expect(html).toContain("Share / Save Slip Image");
    expect(html).toContain("Screenshot &amp; Confirm");
    expect(html).not.toContain("onClick");
  });

  it("resets the Record Fuel form when Screenshot and Confirm runs", () => {
    expect(resetFuelEntryForm(filledForm, "2026-12-25")).toEqual({
      fuelingDate: "2026-12-25",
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
      givenBy: "Pump Attendant",
      containerPending: "",
    });
  });

  it("downloads the slip image when the phone cannot share files", async () => {
    const click = vi.fn();
    const link = { href: "", download: "", click, remove: vi.fn() };
    const doc = {
      createElement: vi.fn(() => link),
      body: { appendChild: vi.fn() },
    } as unknown as Document;
    const blob = new Blob(["slip"], { type: "image/png" });
    vi.stubGlobal("URL", { createObjectURL: () => "blob:slip", revokeObjectURL: vi.fn() });
    const result = await shareOrDownloadFuelSlip(blob, fuelSlipFileName("KCA 904L", "2026-12-25"), { share: undefined, canShare: undefined }, doc);
    expect(result).toBe("downloaded");
    expect(link.download).toBe("AYG-Fuel-Slip-KCA904L-2026-12-25.png");
    expect(click).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
