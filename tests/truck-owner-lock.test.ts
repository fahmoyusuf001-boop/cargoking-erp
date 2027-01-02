import { describe, expect, it } from "vitest";
import { truckChoiceIssue } from "../src/lib/field-loading";
import { detectTruckCleanup } from "../src/lib/truck-registry";
import {
  companyVisibleInDropdown,
  recordDisagreesWithTruck,
  registeredTruckIdentity,
  submittedOwnerConflict,
} from "../src/lib/truck-owner-lock";
import { linkedNameDecision, renamePreviewText } from "../src/lib/owner-rename";

const truck = {
  id: "t1",
  registration: "KAM001A",
  ownerName: "Amey Ahmed",
  truckCompany: "Amey Logistics",
  transporterName: "Amey Logistics",
  ownerOther: "Amey Logistics",
  ownerCompany: "OTHER",
};

describe("one owner per registered truck", () => {
  it("keeps owner and company as separate registered fields", () => {
    expect(registeredTruckIdentity(truck)).toEqual({ owner: "AMEY AHMED", company: "AMEY LOGISTICS" });
  });

  it("refuses a different owner for a registered truck and blocks Other truck for that plate", () => {
    expect(submittedOwnerConflict("Other Hauliers", "Amey Ahmed")).toMatch(/one owner/);
    expect(submittedOwnerConflict("Amey Ahmed", "Amey Ahmed")).toBeNull();
    expect(truckChoiceIssue(
      { mode: "other", plate: "KAM001A", truckId: "", owner: "Other Hauliers" },
      [{ id: "t1", plate: "KAM001A" }],
    )).toMatch(/already a registered truck/);
  });

  it("surfaces linked records that disagree with the registered owner", () => {
    expect(recordDisagreesWithTruck(truck, { owner: "Other Hauliers", company: "Amey Logistics" })).toEqual([
      'Record owner "Other Hauliers" does not match registered owner "AMEY AHMED"',
    ]);
    expect(recordDisagreesWithTruck(truck, { owner: "Amey Logistics", company: "Amey Logistics" })).toEqual([]);
    expect(recordDisagreesWithTruck(
      { ownerCompany: "CARGOKING", transporterName: "Cargoking Express Ltd", truckCompany: "Cargoking Express Limited" },
      { owner: "Cargoking Express Limited", company: "Cargoking" },
    )).toEqual([]);
    const items = detectTruckCleanup([truck], [], [
      { id: "f1", truckId: "t1", plate: "KAM001A", owner: "Other Hauliers", company: "Amey Logistics", source: "Fuel record" },
    ]);
    expect(items.some((item) => item.kind === "record-mismatch" && item.registration === "KAM001A")).toBe(true);
  });

  it("hides an unused one-word company from the dropdown without treating a used name as gone", () => {
    expect(companyVisibleInDropdown("AMEY", ["Amey Ahmed"])).toBe(false);
    expect(companyVisibleInDropdown("AMEY", ["AMEY"])).toBe(true);
    expect(companyVisibleInDropdown("Amey Ahmed", [])).toBe(true);
  });

  it("renames the old name, fills blanks, and treats a different owner as a conflict", () => {
    expect(linkedNameDecision("AMEY", "AMEY", "Amey Ahmed")).toBe("rename");
    expect(linkedNameDecision("", "AMEY", "Amey Ahmed")).toBe("fill");
    expect(linkedNameDecision("Other Hauliers", "AMEY", "Amey Ahmed")).toBe("conflict");
    expect(renamePreviewText("AMEY", { ownerName: "Amey Ahmed", companyName: "BSH Logistics" })).toMatch(/Owner fields named AMEY will become Amey Ahmed/);
  });
});
