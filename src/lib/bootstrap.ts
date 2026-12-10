/** Decisions for the first-owner command and the demo seed. Neither path deletes rows. */

export type BootstrapAction = "skip-existing-users" | "missing-env" | "weak-password" | "already-exists" | "create";

export function bootstrapAction(input: {
  requireEnv: boolean;
  userCount: number;
  email?: string | null;
  name?: string | null;
  password?: string | null;
  emailExists: boolean;
}): BootstrapAction {
  if (!input.requireEnv && input.userCount > 0) return "skip-existing-users";
  const email = input.email?.trim();
  const name = input.name?.trim();
  const password = input.password ?? "";
  if (!email || !name || !password) return "missing-env";
  if (password.length < 8) return "weak-password";
  if (input.emailExists) return "already-exists";
  return "create";
}

export function demoSeedRefusal(env: { ALLOW_DEMO_SEED?: string; NODE_ENV?: string }): string | null {
  if (env.NODE_ENV === "production") {
    return "Refusing to seed: NODE_ENV is production. The demo seed deletes rows and must not run on Render.";
  }
  if (env.ALLOW_DEMO_SEED !== "1") {
    return "Refusing to seed. It deletes existing rows. Set ALLOW_DEMO_SEED=1 to load DEMO data on a development database.";
  }
  return null;
}
