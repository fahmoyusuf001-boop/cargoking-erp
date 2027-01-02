import { describe, expect, it } from "vitest";
import { canEditTripRates, makePrincipal } from "../src/lib/permissions";
import { cityKey, rateOverridden, seedRateAmount } from "../src/lib/transport";

describe("trip destination rates", () => {
  it("treats spaced and mixed-case city names as one city", () => {
    expect(cityKey(" nairobi ")).toBe(cityKey("Nairobi"));
    expect(cityKey("ELDORET")).toBe("eldoret");
    expect(cityKey("Mombasa  ")).toBe("mombasa");
  });

  it("seeds only the two named rates and leaves every other city blank", () => {
    expect(seedRateAmount("nairobi")).toBe(145000);
    expect(seedRateAmount("eldoret")).toBe(280000);
    expect(seedRateAmount("mombasa")).toBeNull();
    expect(seedRateAmount("kisumu")).toBeNull();
  });

  it("marks a trip overridden only when the saved base differs from a published rate", () => {
    expect(rateOverridden(145000, 145000)).toBe(false);
    expect(rateOverridden(145000, 150000)).toBe(true);
    expect(rateOverridden(null, 145000)).toBe(false);
    expect(rateOverridden(0, 90000)).toBe(false);
  });

  it("lets transport pay, admin and super admin edit rates, and transport view only look", () => {
    expect(canEditTripRates(makePrincipal(["TRANSPORT_CLERK"]))).toBe(false);
    expect(canEditTripRates(makePrincipal(["ACCOUNTANT"]))).toBe(false);
    expect(canEditTripRates(makePrincipal(["ACCOUNTANT"], { grants: ["transport.pay"] }))).toBe(true);
    expect(canEditTripRates(makePrincipal(["OWNER"]))).toBe(true);
    expect(canEditTripRates(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
  });
});
