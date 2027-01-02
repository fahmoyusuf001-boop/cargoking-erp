import { describe, expect, it } from "vitest";
import { GET } from "../src/app/healthz/route";
import { bootstrapAction, demoAccountEmails, demoSeedRefusal } from "../src/lib/bootstrap";

describe("first owner bootstrap", () => {
  it("does nothing on startup once any user exists", () => {
    expect(
      bootstrapAction({
        requireEnv: false,
        userCount: 2,
        email: "owner@example.com",
        name: "Amina",
        password: "long-password",
        emailExists: false,
      }),
    ).toBe("skip-existing-users");
  });

  it("creates the owner only when the table is empty and the env is complete", () => {
    expect(
      bootstrapAction({
        requireEnv: false,
        userCount: 0,
        email: "owner@example.com",
        name: "Amina Yusuf",
        password: "long-password",
        emailExists: false,
      }),
    ).toBe("create");
  });

  it("re-asserts the owner on startup when that email already exists", () => {
    expect(
      bootstrapAction({
        requireEnv: false,
        userCount: 4,
        email: "fahmoyusuf001@gmail.com",
        name: "",
        password: "",
        emailExists: true,
      }),
    ).toBe("already-exists");
  });

  it("is idempotent when that email already exists", () => {
    expect(
      bootstrapAction({
        requireEnv: true,
        userCount: 3,
        email: "owner@example.com",
        name: "Amina Yusuf",
        password: "long-password",
        emailExists: true,
      }),
    ).toBe("already-exists");
  });

  it("refuses a short password and a missing env var", () => {
    expect(
      bootstrapAction({
        requireEnv: true,
        userCount: 0,
        email: "owner@example.com",
        name: "Amina",
        password: "short",
        emailExists: false,
      }),
    ).toBe("weak-password");
    expect(
      bootstrapAction({
        requireEnv: true,
        userCount: 0,
        email: "",
        name: "Amina",
        password: "long-password",
        emailExists: false,
      }),
    ).toBe("missing-env");
  });
});

describe("demo accounts", () => {
  it("selects only seed emails and never the owner or a real address", () => {
    const selected = demoAccountEmails(
      [
        "amina.owner@demo.cargoking.test",
        "updates.team@demo.cargoking.test",
        "Owner@cargoking.co.ke",
        "accounts@cargokingexp.co.ke",
      ],
      "Owner@cargoking.co.ke",
    );
    expect(selected).toEqual(["amina.owner@demo.cargoking.test", "updates.team@demo.cargoking.test"]);
    expect(demoAccountEmails(["owner@demo.cargoking.test"], "owner@demo.cargoking.test")).toEqual([]);
    expect(demoAccountEmails([], "owner@cargoking.co.ke")).toEqual([]);
  });
});

describe("demo seed guard", () => {
  it("refuses unless ALLOW_DEMO_SEED=1 and refuses production even then", () => {
    expect(demoSeedRefusal({})).toMatch(/ALLOW_DEMO_SEED=1/);
    expect(demoSeedRefusal({ ALLOW_DEMO_SEED: "1" })).toBeNull();
    expect(demoSeedRefusal({ ALLOW_DEMO_SEED: "1", NODE_ENV: "production" })).toMatch(/production/);
    expect(demoSeedRefusal({ NODE_ENV: "production" })).toMatch(/production/);
  });
});

describe("health", () => {
  it("returns 200 with no auth", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });
});
