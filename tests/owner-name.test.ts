import { describe, expect, it } from "vitest";
import { findNearDuplicatePairs, similarExistingName, uniqueCompanyChoices } from "../src/lib/owner-name";
import { resolveRenameTargets } from "../src/lib/owner-rename";
import { ownerKey, storeOwnerName } from "../src/lib/transport";

describe("uppercase owner and company names", () => {
  it("treats case, spacing, and trivial punctuation as the same name", () => {
    expect(storeOwnerName(" adan  reys ")).toBe("ADAN REYS");
    expect(ownerKey("Adan reys")).toBe(ownerKey("ADAN REYS"));
    expect(ownerKey("Adan-Reys")).toBe(ownerKey("ADAN REYS"));
    expect(ownerKey("Cargoking")).toBe(ownerKey("CARGOKING"));
  });

  it("shows each company once in a dropdown", () => {
    const choices = uniqueCompanyChoices([
      { id: "1", name: "Adan reys" },
      { id: "2", name: "ADAN REYS" },
      { id: "3", name: "BSH Logistics" },
    ]);
    expect(choices.map((row) => row.label)).toEqual(["ADAN REYS", "BSH LOGISTICS"]);
  });

  it("lists near-duplicates without treating exact case variants as near matches", () => {
    const pairs = findNearDuplicatePairs(["Adan reys", "ADAN REYS", "ABDI HAKIM KR", "ABDI HAKIM KRA", "CARGOKING", "CARGOKING EXPRESS LIMITED"]);
    expect(pairs.some((pair) => pair.left.includes("ADAN"))).toBe(false);
    expect(pairs.some((pair) => pair.left === "ABDI HAKIM KR" && pair.right === "ABDI HAKIM KRA")).toBe(true);
    expect(pairs.some((pair) => pair.left === "CARGOKING" && pair.right === "CARGOKING EXPRESS LIMITED")).toBe(true);
  });

  it("accepts either a typed name or an existing company, never both", () => {
    expect(resolveRenameTargets({ fromName: "AMEY", newName: "amey ahmed" })).toEqual({ ownerName: "AMEY AHMED", companyName: "AMEY AHMED" });
    expect(resolveRenameTargets({ fromName: "AMEY", existingCompany: "BSH Logistics", existingNames: ["BSH Logistics"] })).toEqual({ ownerName: "BSH LOGISTICS", companyName: "BSH LOGISTICS" });
    expect(() => resolveRenameTargets({ fromName: "AMEY", newName: "AMEY AHMED", existingCompany: "ZEE LOGISTIC" })).toThrow(/Do not do both/);
  });

  it("warns about truncated or mistyped names and allows an exact existing name", () => {
    const existing = ["ABDI HAKIM KRA", "JOHN KAMAU", "JOHN OTIENO", "MOHAMMED ALI"];
    expect(similarExistingName("ABDI HAKIM KR", existing)).toBe("ABDI HAKIM KRA");
    expect(similarExistingName("ABDI HAKIM KRA", existing)).toBeNull();
    expect(similarExistingName("JOHN OTIENO", existing)).toBeNull();
    expect(similarExistingName("MOHAMED ALI", existing)).toBe("MOHAMMED ALI");
  });
});
