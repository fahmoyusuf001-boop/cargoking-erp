import { describe, expect, it } from "vitest";
import { matchFirstName, roleReceivesTransportPay } from "../src/lib/transport-pay-access";

describe("transport.pay access", () => {
  it("grants Accounts and Admin profiles, not other roles", () => {
    expect(roleReceivesTransportPay({ key: "ACCOUNTANT", name: "Accounts Team" })).toBe(true);
    expect(roleReceivesTransportPay({ key: "CUSTOM", name: "Accountant" })).toBe(true);
    expect(roleReceivesTransportPay({ key: "CUSTOM", name: "Accounts" })).toBe(true);
    expect(roleReceivesTransportPay({ key: "OWNER", name: "Admin" })).toBe(true);
    expect(roleReceivesTransportPay({ key: "CUSTOM", name: "Administrator" })).toBe(true);
    expect(roleReceivesTransportPay({ key: "SUPER_ADMIN", name: "Super Admin" })).toBe(true);
    expect(roleReceivesTransportPay({ key: "DELIVERY", name: "Delivery Order" })).toBe(false);
    expect(roleReceivesTransportPay({ key: "TRANSPORT_CLERK", name: "Transport Clerk" })).toBe(false);
    expect(roleReceivesTransportPay({ key: "OTHER", name: "Other" })).toBe(false);
  });

  it("uses one first-name match and skips none or several", () => {
    const people = [{ id: "1", name: "Zayyana Hassan" }, { id: "2", name: "Najma Ali" }, { id: "3", name: "Najma Noor" }];
    expect(matchFirstName(people, "zayyana")).toEqual({ status: "one", person: people[0] });
    expect(matchFirstName(people, "Najma").status).toBe("many");
    expect(matchFirstName(people, "Amina").status).toBe("none");
  });
});