import { describe, expect, it } from "vitest";
import { alertRecipients, canSeeClient, deniedClientKeys, type Assignment } from "../src/lib/client-access";

const assignments: Assignment[] = [
  { userId: "amina", module: "UPDATES", clientKey: "KAISH" },
  { userId: "brian", module: "DELIVERY", clientKey: "ORIENT" },
];

const people = [
  { id: "amina", email: "amina@cargokingexp.co.ke", roleKeys: ["UPDATES"] },
  { id: "jamal", email: "jamal@cargokingexp.co.ke", roleKeys: ["UPDATES", "DELIVERY"] },
  { id: "brian", email: "brian@cargokingexp.co.ke", roleKeys: ["DELIVERY"] },
  { id: "accounts", email: "accounts@cargokingexp.co.ke", roleKeys: ["ACCOUNTANT"] },
];

describe("client visibility", () => {
  it("shows an unassigned client to the whole module and hides a handled client from everyone else", () => {
    expect(canSeeClient({ unrestricted: false, modules: ["UPDATES"], userId: "jamal", clientKey: "SUMMER", assignments })).toBe(true);
    expect(canSeeClient({ unrestricted: false, modules: ["UPDATES"], userId: "jamal", clientKey: "KAISH", assignments })).toBe(false);
    expect(canSeeClient({ unrestricted: false, modules: ["UPDATES"], userId: "amina", clientKey: "KAISH", assignments })).toBe(true);
    expect(canSeeClient({ unrestricted: true, modules: ["UPDATES"], userId: "accounts", clientKey: "KAISH", assignments })).toBe(true);
  });

  it("lets All clients through, and a second module through when that module has no handler", () => {
    const withAll: Assignment[] = [...assignments, { userId: "jamal", module: "UPDATES", clientKey: "ALL" }];
    expect(canSeeClient({ unrestricted: false, modules: ["UPDATES"], userId: "jamal", clientKey: "KAISH", assignments: withAll })).toBe(true);
    expect(canSeeClient({ unrestricted: false, modules: ["UPDATES", "DELIVERY"], userId: "jamal", clientKey: "KAISH", assignments })).toBe(true);
    expect(deniedClientKeys("jamal", ["UPDATES"], assignments)).toEqual(["KAISH"]);
    expect(deniedClientKeys("jamal", ["UPDATES", "DELIVERY"], assignments)).toEqual([]);
  });
});

describe("alert routing", () => {
  it("emails assigned handlers, and the whole module when nobody is assigned", () => {
    expect(alertRecipients({ role: "UPDATES", clientKey: "KAISH", people, assignments })).toEqual(["amina@cargokingexp.co.ke"]);
    expect(alertRecipients({ role: "UPDATES", clientKey: "SUMMER", people, assignments }).sort()).toEqual([
      "amina@cargokingexp.co.ke",
      "jamal@cargokingexp.co.ke",
    ]);
    expect(alertRecipients({ role: "DELIVERY", clientKey: "ORIENT", people, assignments })).toEqual(["brian@cargokingexp.co.ke"]);
    expect(alertRecipients({ role: "ACCOUNTANT", clientKey: "KAISH", people, assignments })).toEqual(["accounts@cargokingexp.co.ke"]);
    const withAll: Assignment[] = [...assignments, { userId: "jamal", module: "UPDATES", clientKey: "ALL" }];
    expect(alertRecipients({ role: "UPDATES", clientKey: "KAISH", people, assignments: withAll }).sort()).toEqual([
      "amina@cargokingexp.co.ke",
      "jamal@cargokingexp.co.ke",
    ]);
  });
});
