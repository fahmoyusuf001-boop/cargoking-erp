import { execFileSync } from "child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { inflateSync } from "zlib";
import { describe, expect, it } from "vitest";
import { gatePassPdf } from "../src/lib/gate-pass-pdf";
import {
  formatGatePassWeightKg,
  GATE_PASS_WEIGHT_COLOR,
  gatePassContainerLabel,
  lookupGatePassWeightKg,
} from "../src/lib/gate-pass-weight";

describe("gate pass weight format", () => {
  it("prints thousands separators and kg", () => {
    expect(formatGatePassWeightKg(24500)).toBe("24,500 kg");
    expect(formatGatePassWeightKg("26800")).toBe("26,800 kg");
    expect(formatGatePassWeightKg(24500.5)).toBe("24,500.5 kg");
    expect(formatGatePassWeightKg({ toString: () => "18500.25" })).toBe("18,500.25 kg");
  });

  it("shows a dash when weight is missing or not a positive kg value", () => {
    expect(formatGatePassWeightKg(null)).toBe("—");
    expect(formatGatePassWeightKg(undefined)).toBe("—");
    expect(formatGatePassWeightKg("")).toBe("—");
    expect(formatGatePassWeightKg(0)).toBe("—");
    expect(formatGatePassWeightKg(-12)).toBe("—");
    expect(formatGatePassWeightKg("n/a")).toBe("—");
  });

  it("puts the formatted weight next to the container number", () => {
    expect(gatePassContainerLabel("MSKU1234567", 24500)).toBe("MSKU1234567 — 24,500 kg");
    expect(gatePassContainerLabel("MSKU1234567", null)).toBe("MSKU1234567 — —");
    expect(gatePassContainerLabel("", 18500)).toBe("Loose cargo — 18,500 kg");
    expect(gatePassContainerLabel("", null)).toBe("Loose cargo — —");
  });

  it("reuses the Field Loading weight red", () => {
    expect(GATE_PASS_WEIGHT_COLOR).toBe("#dc2626");
    expect(readFileSync("src/app/globals.css", "utf8")).toContain(".container-weight { color: #dc2626;");
    expect(readFileSync("src/app/globals.css", "utf8")).toContain("print-color-adjust: exact");
    expect(readFileSync("src/lib/gate-pass-pdf.ts", "utf8")).toContain("GATE_PASS_WEIGHT_COLOR");
  });
});

describe("gate pass weight lookup", () => {
  const boxes = [
    { number: "MSKU1234567", weightKg: 24500 },
    { number: "MSKU7654321", weightKg: 26800 },
  ];

  it("uses the container's own stored weight", () => {
    expect(lookupGatePassWeightKg({ containerNumber: "MSKU1234567", containers: boxes })).toBe(24500);
    expect(lookupGatePassWeightKg({ containerNumber: "msku 7654321", containers: boxes })).toBe(26800);
  });

  it("does not invent a weight by splitting a multi-container BL total", () => {
    expect(lookupGatePassWeightKg({
      containerNumber: "MSKU1234567",
      containers: [{ number: "MSKU1234567", weightKg: null }, { number: "MSKU7654321", weightKg: null }],
      blWeightKg: 50000,
    })).toBeNull();
    expect(lookupGatePassWeightKg({
      containerNumber: "MSKU1234567",
      containers: [{ number: "MSKU1234567", weightKg: null }, { number: "MSKU7654321", weightKg: 26800 }],
      blWeightKg: 51300,
    })).toBeNull();
  });

  it("falls back to a BL total only when the file has one container and that box has no weight", () => {
    expect(lookupGatePassWeightKg({
      containerNumber: "DMOU4000001",
      containers: [{ number: "DMOU4000001", weightKg: null }],
      blWeightKg: 22100,
    })).toBe(22100);
    expect(lookupGatePassWeightKg({
      containerNumber: "DMOU4000001",
      containers: [{ number: "DMOU4000001", weightKg: 19800 }],
      blWeightKg: 22100,
    })).toBe(19800);
  });

  it("uses loose cargo weight when the trip has no container number", () => {
    expect(lookupGatePassWeightKg({
      containerNumber: "",
      cargoType: "LOOSE",
      containers: [],
      looseWeightKg: 18500,
    })).toBe(18500);
    expect(lookupGatePassWeightKg({
      containerNumber: "",
      cargoType: "LOOSE",
      containers: [],
      looseWeightKg: null,
      looseLines: [{ weightKg: 4000 }, { weightKg: 2500 }],
    })).toBe(6500);
    expect(lookupGatePassWeightKg({
      containerNumber: "",
      cargoType: "LOOSE",
      containers: [],
      looseWeightKg: null,
      looseLines: [{ weightKg: 4000 }, { weightKg: null }],
    })).toBeNull();
  });

  it("does not treat a containerized line with a blank number as loose cargo", () => {
    expect(lookupGatePassWeightKg({
      containerNumber: "",
      cargoType: "CONTAINERISED",
      containers: boxes,
      looseWeightKg: 18500,
    })).toBeNull();
  });
});

describe("printed gate pass weight", () => {
  it("prints each container weight in kg beside the container number", async () => {
    const pdf = await gatePassPdf({
      reference: "CGP-20270101-001",
      location: "FOCUS CFS",
      preparedAt: new Date("2027-01-01T08:00:00.000Z"),
      preparedBy: "Screen Admin",
      notes: "Load in the order listed.",
      lines: [
        { blNumber: "280409351", container: "MSKU1234567", weightKg: 24500, consignee: "RONGTAI 351", destination: "NAIROBI", truck: "KDA 101A", notes: "" },
        { blNumber: "280409351", container: "MSKU7654321", weightKg: 26800, consignee: "RONGTAI 351", destination: "NAIROBI", truck: "KDA 102B", notes: "" },
        { blNumber: "280409862", container: "TGHU1602906", weightKg: null, consignee: "MILKY 862", destination: "ELDORET", truck: "KDB 201C", notes: "" },
        { blNumber: "280409047", container: "", weightKg: 18500, consignee: "FULLZE 047", destination: "NAKURU", truck: "KDC 301E", notes: "" },
      ],
    });
    const file = join(mkdtempSync(join(tmpdir(), "gate-pass-weight-")), "pass.pdf");
    writeFileSync(file, pdf);
    const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    expect(text).toContain("MSKU1234567");
    expect(text).toContain("24,500 kg");
    expect(text).toContain("26,800 kg");
    expect(text).toContain("TGHU1602906");
    expect(text).toContain("Loose cargo");
    expect(text).toContain("18,500 kg");
    const raw = pdf.toString("latin1");
    const painted = [...raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)].flatMap((match) => {
      try {
        return [inflateSync(Buffer.from(match[1], "latin1")).toString("latin1")];
      } catch {
        return [];
      }
    }).join("\n");
    expect(painted).toContain("0.8627450980392157 0.14901960784313725 0.14901960784313725 scn");
  });
});
