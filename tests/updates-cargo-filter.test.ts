import { describe, expect, it } from "vitest";
import { matchesUpdatesCargo } from "../src/lib/office";

const rows = [
  { tab: "gate", clientLabel: "KAISH", cargoType: "CONTAINERIZED", blNumber: "DEMOBL-WAIT" },
  { tab: "gate", clientLabel: "SUMMER", cargoType: "LOOSE", blNumber: "DEMOBL-REVIEW" },
  { tab: "gate", clientLabel: "OTHER", cargoType: "LOOSE", blNumber: "DEMOBL-LOOSE" },
  { tab: "registered", clientLabel: "KAISH", cargoType: "CONTAINERIZED", blNumber: "DEMOBL-OPEN" },
  { tab: "discharge", clientLabel: "KAISH", cargoType: "LOOSE", blNumber: "DEMOBL-KAISH-LOOSE" },
];

function shown(tab: string, client: string, cargoType: string, q = "") {
  return rows.filter((row) => row.tab === tab
    && (!q || row.blNumber.toLowerCase().includes(q.toLowerCase()))
    && matchesUpdatesCargo(row.cargoType, cargoType)
    && (client === "all" || row.clientLabel === client));
}

describe("Updates Type of Cargo filter", () => {
  it("keeps containerized and loose cargo apart on each tab", () => {
    expect(matchesUpdatesCargo("CONTAINERIZED", "")).toBe(true);
    expect(matchesUpdatesCargo("LOOSE", "LOOSE")).toBe(true);
    expect(matchesUpdatesCargo("CONTAINERIZED", "LOOSE")).toBe(false);
    expect(shown("gate", "all", "CONTAINERIZED").map((row) => row.blNumber)).toEqual(["DEMOBL-WAIT"]);
    expect(shown("gate", "all", "LOOSE").map((row) => row.blNumber)).toEqual(["DEMOBL-REVIEW", "DEMOBL-LOOSE"]);
    expect(shown("registered", "all", "CONTAINERIZED").map((row) => row.blNumber)).toEqual(["DEMOBL-OPEN"]);
    expect(shown("discharge", "all", "LOOSE").map((row) => row.blNumber)).toEqual(["DEMOBL-KAISH-LOOSE"]);
  });

  it("stacks Type of Cargo with the Client tab and search", () => {
    expect(shown("gate", "SUMMER", "LOOSE").map((row) => row.blNumber)).toEqual(["DEMOBL-REVIEW"]);
    expect(shown("gate", "KAISH", "LOOSE")).toEqual([]);
    expect(shown("gate", "KAISH", "CONTAINERIZED").map((row) => row.blNumber)).toEqual(["DEMOBL-WAIT"]);
    expect(shown("gate", "all", "LOOSE", "review").map((row) => row.blNumber)).toEqual(["DEMOBL-REVIEW"]);
  });
});
