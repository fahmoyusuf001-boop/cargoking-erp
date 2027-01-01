import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { guaranteeShareFileName } from "../src/lib/guarantee-share";

describe("guarantee share file name", () => {
  it("builds the owner example from consignee, BL digits, guarantee number and plate", () => {
    expect(guaranteeShareFileName({
      consignee: "ECOMETAL 766",
      blNumber: "140602900766",
      guaranteeNumber: "140602900766",
      truckPlate: "KAB123A",
    })).toBe("ECOMETAL 766 GUARANTEE 140602900766 - KAB123A.pdf");
  });

  it("uses the first consignee word, strips unsafe characters, and omits an empty plate", () => {
    expect(guaranteeShareFileName({
      consignee: "Ecometal Trading",
      blNumber: "140602900766",
      guaranteeNumber: "G/1406",
      truckPlate: "kab 123a",
    })).toBe("ECOMETAL 766 GUARANTEE G1406 - KAB123A.pdf");
    expect(guaranteeShareFileName({
      consignee: "ECOMETAL",
      blNumber: "140602900766",
      guaranteeNumber: "140602900766",
      truckPlate: "",
    })).toBe("ECOMETAL 766 GUARANTEE 140602900766.pdf");
  });

  it("falls back to the BL number when the guarantee number is blank", () => {
    expect(guaranteeShareFileName({
      consignee: "ECOMETAL",
      blNumber: "140602900766",
      guaranteeNumber: "",
      truckPlate: "KAB123A",
    })).toBe("ECOMETAL 766 GUARANTEE 140602900766 - KAB123A.pdf");
  });

  it("puts Share PDF next to Download / print guarantee and logs a shared download", () => {
    const page = readFileSync("src/app/(app)/empty/[id]/page.tsx", "utf8");
    const actions = readFileSync("src/components/guarantee-copy-actions.tsx", "utf8");
    const route = readFileSync("src/app/api/empty/guarantee/route.ts", "utf8");
    expect(page).toContain("GuaranteeCopyActions");
    expect(page).toContain('item.action === "shared"');
    expect(actions).toContain("Download / print guarantee");
    expect(actions).toContain("Share PDF");
    expect(actions).toContain("navigator.canShare");
    expect(actions).toContain("Truck collecting the copy");
    expect(route).toContain('share") === "1" ? "shared"');
  });
});
